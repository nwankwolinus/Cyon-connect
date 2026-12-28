import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const envelopeVersion = 1 as const;
const algorithm = "A256GCM" as const;
const aadLabel = "cyon-connect/application-dob/v1";

type Ciphertext = { readonly nonce: string; readonly ciphertext: string; readonly tag: string };
type DobEnvelope = {
  readonly v: typeof envelopeVersion;
  readonly alg: typeof algorithm;
  readonly keyId: string;
  readonly wrappedDek: Ciphertext;
  readonly nonce: string;
  readonly ciphertext: string;
  readonly tag: string;
};

export type DataKeyProvider = {
  readonly activeKeyId: string;
  generateDataKey(): Promise<{ plaintextKey: Buffer; wrappedDek: Ciphertext }>;
  unwrapDataKey(keyId: string, wrappedDek: Ciphertext): Promise<Buffer>;
};

/** Local KEKs are supplied out of band and are permitted only for development/test. */
export class LocalDevelopmentDataKeyProvider implements DataKeyProvider {
  readonly activeKeyId: string;

  constructor(
    private readonly keyring: Readonly<Record<string, Buffer>>,
    activeKeyId: string,
  ) {
    if (!keyring[activeKeyId]) throw new Error("dob_key_unavailable");
    for (const key of Object.values(keyring))
      if (key.length !== 32) throw new Error("dob_key_invalid");
    this.activeKeyId = activeKeyId;
  }

  async generateDataKey() {
    const plaintextKey = randomBytes(32);
    return { plaintextKey, wrappedDek: wrap(plaintextKey, this.keyring[this.activeKeyId]!) };
  }

  async unwrapDataKey(keyId: string, wrappedDek: Ciphertext) {
    const key = this.keyring[keyId];
    if (!key) throw new Error("dob_key_unavailable");
    return unwrap(wrappedDek, key);
  }
}

/** Minimal adapter contract for a managed KMS GenerateDataKey/Decrypt implementation. */
export type ManagedKmsDataKeyClient = {
  generateDataKey(keyId: string): Promise<{ plaintextKey: Buffer; ciphertextBlob: Buffer }>;
  decryptDataKey(keyId: string, ciphertextBlob: Buffer): Promise<Buffer>;
};

export class ManagedKmsDataKeyProvider implements DataKeyProvider {
  constructor(
    readonly activeKeyId: string,
    private readonly kms: ManagedKmsDataKeyClient,
  ) {
    if (!/^[a-zA-Z0-9._:/-]{1,200}$/.test(activeKeyId)) throw new Error("dob_key_id_invalid");
  }

  async generateDataKey() {
    const result = await this.kms.generateDataKey(this.activeKeyId);
    return {
      plaintextKey: result.plaintextKey,
      wrappedDek: {
        nonce: "kms",
        ciphertext: result.ciphertextBlob.toString("base64url"),
        tag: "kms",
      },
    };
  }

  async unwrapDataKey(keyId: string, wrappedDek: Ciphertext) {
    if (wrappedDek.nonce !== "kms" || wrappedDek.tag !== "kms")
      throw new Error("dob_envelope_invalid");
    return this.kms.decryptDataKey(keyId, Buffer.from(wrappedDek.ciphertext, "base64url"));
  }
}

export function parseDobEnvelope(serialized: Uint8Array): DobEnvelope {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(serialized).toString("utf8"));
  } catch {
    throw new Error("dob_envelope_invalid");
  }
  if (!isEnvelope(value)) throw new Error("dob_envelope_invalid");
  return value;
}

export async function encryptDateOfBirth(
  dateOfBirth: string,
  provider: DataKeyProvider,
  context: { readonly applicantAuthId: string; readonly parishId: string },
): Promise<{ envelope: Buffer; keyVersion: string }> {
  if (!isValidDateOnly(dateOfBirth)) throw new Error("dob_invalid");
  const { plaintextKey, wrappedDek } = await provider.generateDataKey();
  if (plaintextKey.length !== 32) throw new Error("dob_key_invalid");
  try {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", plaintextKey, nonce);
    cipher.setAAD(envelopeAad(context));
    const ciphertext = Buffer.concat([cipher.update(dateOfBirth, "utf8"), cipher.final()]);
    const value: DobEnvelope = {
      v: envelopeVersion,
      alg: algorithm,
      keyId: provider.activeKeyId,
      wrappedDek,
      nonce: nonce.toString("base64url"),
      ciphertext: ciphertext.toString("base64url"),
      tag: cipher.getAuthTag().toString("base64url"),
    };
    return {
      envelope: Buffer.from(JSON.stringify(value), "utf8"),
      keyVersion: provider.activeKeyId,
    };
  } finally {
    plaintextKey.fill(0);
  }
}

export async function decryptDateOfBirth(
  serialized: Uint8Array,
  keyVersion: string,
  provider: DataKeyProvider,
  context: { readonly applicantAuthId: string; readonly parishId: string },
): Promise<string> {
  const value = parseDobEnvelope(serialized);
  if (value.keyId !== keyVersion) throw new Error("dob_key_version_mismatch");
  const plaintextKey = await provider.unwrapDataKey(value.keyId, value.wrappedDek);
  if (plaintextKey.length !== 32) throw new Error("dob_key_invalid");
  let date: string;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      plaintextKey,
      Buffer.from(value.nonce, "base64url"),
    );
    decipher.setAAD(envelopeAad(context));
    decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
    date = Buffer.concat([
      decipher.update(Buffer.from(value.ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("dob_decryption_failed");
  } finally {
    plaintextKey.fill(0);
  }
  if (!isValidDateOnly(date)) throw new Error("dob_plaintext_invalid");
  return date;
}

function envelopeAad(context: {
  readonly applicantAuthId: string;
  readonly parishId: string;
}): Buffer {
  if (!context.applicantAuthId || !context.parishId) throw new Error("dob_context_invalid");
  return Buffer.from(`${aadLabel}:${context.applicantAuthId}:${context.parishId}`, "utf8");
}

function wrap(plaintext: Buffer, kek: Buffer): Ciphertext {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", kek, nonce);
  cipher.setAAD(Buffer.from(aadLabel));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    nonce: nonce.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
  };
}

function unwrap(value: Ciphertext, kek: Buffer): Buffer {
  try {
    const decipher = createDecipheriv("aes-256-gcm", kek, Buffer.from(value.nonce, "base64url"));
    decipher.setAAD(Buffer.from(aadLabel));
    decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(value.ciphertext, "base64url")),
      decipher.final(),
    ]);
  } catch {
    throw new Error("dob_key_unwrap_failed");
  }
}

function isEnvelope(value: unknown): value is DobEnvelope {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const validCiphertext = (entry: unknown): entry is Ciphertext => {
    if (!entry || typeof entry !== "object") return false;
    const part = entry as Record<string, unknown>;
    return [part.nonce, part.ciphertext, part.tag].every(
      (v) => typeof v === "string" && v.length > 0,
    );
  };
  return (
    item.v === envelopeVersion &&
    item.alg === algorithm &&
    typeof item.keyId === "string" &&
    item.keyId.length > 0 &&
    validCiphertext(item.wrappedDek) &&
    typeof item.nonce === "string" &&
    typeof item.ciphertext === "string" &&
    typeof item.tag === "string"
  );
}

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day
  );
}
