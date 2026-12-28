import { describe, expect, it } from "vitest";
import { createCipheriv } from "node:crypto";
import {
  decryptDateOfBirth,
  encryptDateOfBirth,
  LocalDevelopmentDataKeyProvider,
  type DataKeyProvider,
} from "@/modules/membership-application/infrastructure/dob-envelope";

const context = {
  applicantAuthId: "11111111-1111-4111-8111-111111111111",
  parishId: "3f1937e0-5f82-44d9-b919-7189649763b2",
};
const oldKey = Buffer.alloc(32, 0x11);
const activeKey = Buffer.alloc(32, 0x22);

describe("protected DOB envelope", () => {
  it("encrypts synthetic DOB without plaintext and decrypts it with matching context", async () => {
    const provider = new LocalDevelopmentDataKeyProvider({ old: oldKey }, "old");
    const result = await encryptDateOfBirth("1990-04-12", provider, context);
    expect(result.envelope.toString("utf8")).not.toContain("1990-04-12");
    await expect(
      decryptDateOfBirth(result.envelope, result.keyVersion, provider, context),
    ).resolves.toBe("1990-04-12");
    await expect(
      decryptDateOfBirth(result.envelope, result.keyVersion, provider, {
        ...context,
        applicantAuthId: "22222222-2222-4222-8222-222222222222",
      }),
    ).rejects.toThrow("dob_decryption_failed");
  });

  it("uses a unique nonce for each encryption", async () => {
    const provider = new LocalDevelopmentDataKeyProvider({ old: oldKey }, "old");
    const first = JSON.parse(
      (await encryptDateOfBirth("1990-04-12", provider, context)).envelope.toString(),
    );
    const second = JSON.parse(
      (await encryptDateOfBirth("1990-04-12", provider, context)).envelope.toString(),
    );
    expect(first.nonce).not.toBe(second.nonce);
    expect(first.wrappedDek.nonce).not.toBe(second.wrappedDek.nonce);
  });

  it("rejects ciphertext, tag, key, key-version and envelope tampering", async () => {
    const provider = new LocalDevelopmentDataKeyProvider({ old: oldKey }, "old");
    const result = await encryptDateOfBirth("1990-04-12", provider, context);
    const value = JSON.parse(result.envelope.toString());
    const changedCiphertext = { ...value, ciphertext: `${value.ciphertext.slice(0, -2)}AA` };
    const changedTag = { ...value, tag: `${value.tag.slice(0, -2)}AA` };
    await expect(
      decryptDateOfBirth(Buffer.from(JSON.stringify(changedCiphertext)), "old", provider, context),
    ).rejects.toThrow();
    await expect(
      decryptDateOfBirth(Buffer.from(JSON.stringify(changedTag)), "old", provider, context),
    ).rejects.toThrow();
    await expect(decryptDateOfBirth(result.envelope, "new", provider, context)).rejects.toThrow(
      "dob_key_version_mismatch",
    );
    await expect(
      decryptDateOfBirth(
        result.envelope,
        "old",
        new LocalDevelopmentDataKeyProvider({ new: activeKey }, "new"),
        context,
      ),
    ).rejects.toThrow("dob_key_unavailable");
    await expect(
      decryptDateOfBirth(Buffer.from("not-json"), "old", provider, context),
    ).rejects.toThrow("dob_envelope_invalid");
  });

  it("distinguishes invalid decrypted date data from an authentication failure", async () => {
    const plaintextKey = Buffer.alloc(32, 0x33);
    const nonce = Buffer.alloc(12, 0x44);
    const cipher = createCipheriv("aes-256-gcm", plaintextKey, nonce);
    cipher.setAAD(
      Buffer.from(`cyon-connect/application-dob/v1:${context.applicantAuthId}:${context.parishId}`),
    );
    const ciphertext = Buffer.concat([
      cipher.update("2001-02-30", "utf8"),
      cipher.final(),
    ]);
    const envelope = Buffer.from(
      JSON.stringify({
        v: 1,
        alg: "A256GCM",
        keyId: "test",
        wrappedDek: { nonce: "wrapped", ciphertext: "wrapped", tag: "wrapped" },
        nonce: nonce.toString("base64url"),
        ciphertext: ciphertext.toString("base64url"),
        tag: cipher.getAuthTag().toString("base64url"),
      }),
    );
    const provider: DataKeyProvider = {
      activeKeyId: "test",
      async generateDataKey() {
        return {
          plaintextKey: Buffer.from(plaintextKey),
          wrappedDek: { nonce: "wrapped", ciphertext: "wrapped", tag: "wrapped" },
        };
      },
      async unwrapDataKey() {
        return Buffer.from(plaintextKey);
      },
    };

    await expect(decryptDateOfBirth(envelope, "test", provider, context)).rejects.toThrow(
      "dob_plaintext_invalid",
    );
  });

  it("decrypts old envelopes after key rotation while encrypting with the new active key", async () => {
    const prior = new LocalDevelopmentDataKeyProvider({ old: oldKey }, "old");
    const oldEnvelope = await encryptDateOfBirth("1990-04-12", prior, context);
    const rotated = new LocalDevelopmentDataKeyProvider(
      { old: oldKey, active: activeKey },
      "active",
    );
    const nextEnvelope = await encryptDateOfBirth("1991-05-13", rotated, context);
    expect(nextEnvelope.keyVersion).toBe("active");
    await expect(
      decryptDateOfBirth(oldEnvelope.envelope, oldEnvelope.keyVersion, rotated, context),
    ).resolves.toBe("1990-04-12");
  });
});
