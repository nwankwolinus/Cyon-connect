import "server-only";
import { getServerEnv } from "@/infrastructure/config/server";

/** Dedicated server-only key; intentionally independent from approval assertion signing. */
export function getSubmissionIntegrityHmacKey(): Buffer {
  const encoded = getServerEnv().CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64;
  if (!encoded) throw new Error("submission_integrity_key_unavailable");
  const key = Buffer.from(encoded, "base64");
  if (key.length < 32 || key.toString("base64") !== encoded) {
    key.fill(0);
    throw new Error("submission_integrity_key_invalid");
  }
  return key;
}
