import "server-only";
import { createHmac } from "node:crypto";

export const SUBMISSION_DIGEST_VERSION = 2 as const;
export const DOB_SUBMISSION_COMMITMENT_DOMAIN = "cyon-dob-submission-commitment-v1:";

export function createDobSubmissionCommitment(dob: string, key: Uint8Array): string {
  if (key.byteLength < 32) throw new Error("submission_integrity_key_invalid");
  return createHmac("sha256", key)
    .update(DOB_SUBMISSION_COMMITMENT_DOMAIN)
    .update(dob)
    .digest("hex");
}
