import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const TD_BOOTSTRAP_PROJECT_REF = "crfcglxcsnmeovnipnko";
export const TD_BOOTSTRAP_AUTH_UID = "5cb21e18-b2db-4729-a981-d080b52f936c";
export const TD_BOOTSTRAP_EMAIL = "nwankwolinus9@gmail.com";
export const TD_BOOTSTRAP_PARISH_ID = "3f1937e0-5f82-44d9-b919-7189649763b2";
export const TD_BOOTSTRAP_ACCOUNT_TYPE = "non_member_executive";
export const TD_BOOTSTRAP_POSITION = "technical_director";
export const TD_BOOTSTRAP_PERMISSION_CEILING =
  "executive.role.assign,executive.role.revoke,executive.permission.grant,executive.permission.revoke,executive.contingency.activate,membership_application.guidance_consent.evidence.read,membership_application.safeguarding.read,membership_review_security_audit.read";
export const TD_BOOTSTRAP_VERSION = "cyon-technical-director-bootstrap/v2";
export const TD_BOOTSTRAP_TTL_MS = 5 * 60_000;

const uuid = z.string().uuid();
const reference = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value === value.trim());
const timestamp = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

export interface TdBootstrapTarget {
  projectRef: string;
  authUid: string;
  email: string;
  parishId: string;
}
export const DEFAULT_TD_BOOTSTRAP_TARGET: TdBootstrapTarget = {
  projectRef: TD_BOOTSTRAP_PROJECT_REF,
  authUid: TD_BOOTSTRAP_AUTH_UID,
  email: TD_BOOTSTRAP_EMAIL,
  parishId: TD_BOOTSTRAP_PARISH_ID,
};

export function createTdBootstrapManifestSchema(
  target: TdBootstrapTarget = DEFAULT_TD_BOOTSTRAP_TARGET,
) {
  return z
    .object({
      version: z.literal(TD_BOOTSTRAP_VERSION),
      operation_id: uuid,
      project_ref: z.literal(target.projectRef),
      target_auth_user_id: z.literal(target.authUid),
      target_account_id: uuid,
      target_org_unit_id: z.literal(target.parishId),
      target_account_type: z.literal(TD_BOOTSTRAP_ACCOUNT_TYPE),
      appointment_reference: z
        .string()
        .min(1)
        .max(200)
        .refine(
          (value) =>
            value.startsWith("technical_director:") &&
            value.slice("technical_director:".length).length > 0 &&
            value.slice("technical_director:".length) ===
              value.slice("technical_director:".length).trim(),
          "Must bind the technical_director position and a non-empty appointment reference.",
        ),
      owner_confirmation_reference: reference,
      identity_verification_reference: reference,
      issued_at: timestamp,
      expires_at: timestamp,
      permission_ceiling: z.literal(TD_BOOTSTRAP_PERMISSION_CEILING),
    })
    .strict();
}

export const tdBootstrapManifestSchema = createTdBootstrapManifestSchema();

export type TdBootstrapManifest = z.infer<typeof tdBootstrapManifestSchema>;
export const TD_BOOTSTRAP_FIELD_ORDER = [
  "version",
  "project_ref",
  "operation_id",
  "target_auth_user_id",
  "target_account_id",
  "target_account_type",
  "target_org_unit_id",
  "appointment_reference",
  "owner_confirmation_reference",
  "identity_verification_reference",
  "issued_at",
  "expires_at",
  "permission_ceiling",
] as const satisfies readonly (keyof TdBootstrapManifest)[];

export function parseTdBootstrapManifest(
  value: unknown,
  now = new Date(),
  target = DEFAULT_TD_BOOTSTRAP_TARGET,
): TdBootstrapManifest {
  const parsed = createTdBootstrapManifestSchema(target).parse(value);
  const issued = new Date(parsed.issued_at);
  const expires = new Date(parsed.expires_at);
  if (
    Number.isNaN(issued.getTime()) ||
    Number.isNaN(expires.getTime()) ||
    issued.toISOString() !== parsed.issued_at ||
    expires.toISOString() !== parsed.expires_at ||
    issued.getTime() > now.getTime() + 60_000 ||
    expires <= now ||
    expires <= issued ||
    expires.getTime() - issued.getTime() > 15 * 60_000
  ) {
    throw new Error("Technical Director manifest timestamps are invalid or expired.");
  }
  const permissions = parsed.permission_ceiling.split(",");
  if (new Set(permissions).size !== permissions.length)
    throw new Error("Duplicate permissions are not allowed.");
  return parsed;
}

/** Matches PostgreSQL int4send(octet_length(UTF8)) || UTF8 for each field in SQL order. */
export function canonicalTdBootstrapManifest(
  value: unknown,
  now = new Date(),
  target = DEFAULT_TD_BOOTSTRAP_TARGET,
): Buffer {
  const manifest = parseTdBootstrapManifest(value, now, target);
  const parts: Buffer[] = [];
  for (const field of TD_BOOTSTRAP_FIELD_ORDER) {
    const bytes = Buffer.from(manifest[field], "utf8");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    parts.push(length, bytes);
  }
  return Buffer.concat(parts);
}

export function signTdBootstrapManifest(
  manifest: unknown,
  key: Buffer,
  now = new Date(),
  target = DEFAULT_TD_BOOTSTRAP_TARGET,
): string {
  if (key.length < 32) throw new Error("Signing key is unavailable.");
  return createHmac("sha256", key)
    .update(canonicalTdBootstrapManifest(manifest, now, target))
    .digest("hex");
}

export function verifyTdBootstrapManifest(
  manifest: unknown,
  mac: unknown,
  key: Buffer,
  now = new Date(),
  target = DEFAULT_TD_BOOTSTRAP_TARGET,
): boolean {
  try {
    if (typeof mac !== "string" || !/^[0-9a-f]{64}$/.test(mac) || key.length < 32) return false;
    const expected = Buffer.from(signTdBootstrapManifest(manifest, key, now, target), "hex");
    const supplied = Buffer.from(mac, "hex");
    return supplied.length === expected.length && timingSafeEqual(expected, supplied);
  } catch {
    return false;
  }
}

export function prepareTdBootstrapManifest(
  input: Pick<
    TdBootstrapManifest,
    | "target_account_id"
    | "appointment_reference"
    | "owner_confirmation_reference"
    | "identity_verification_reference"
  >,
  now = new Date(),
): TdBootstrapManifest {
  return parseTdBootstrapManifest(
    {
      version: TD_BOOTSTRAP_VERSION,
      operation_id: randomUUID(),
      project_ref: TD_BOOTSTRAP_PROJECT_REF,
      target_auth_user_id: TD_BOOTSTRAP_AUTH_UID,
      target_account_id: input.target_account_id,
      target_org_unit_id: TD_BOOTSTRAP_PARISH_ID,
      target_account_type: TD_BOOTSTRAP_ACCOUNT_TYPE,
      appointment_reference: `technical_director:${input.appointment_reference}`,
      owner_confirmation_reference: input.owner_confirmation_reference,
      identity_verification_reference: input.identity_verification_reference,
      issued_at: now.toISOString(),
      expires_at: new Date(now.getTime() + TD_BOOTSTRAP_TTL_MS).toISOString(),
      permission_ceiling: TD_BOOTSTRAP_PERMISSION_CEILING,
    },
    now,
  );
}
