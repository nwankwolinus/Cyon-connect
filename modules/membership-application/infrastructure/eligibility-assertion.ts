import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";

export type EligibilityAgeBand = "under16" | "minor" | "adult";
export type EligibilityAssertionClaims = {
  readonly v: 1;
  readonly applicationId: string;
  readonly reviewerAuthId: string;
  readonly operationId: string;
  readonly dobSha256: string;
  readonly keyVersion: string;
  readonly consentSha256: string;
  readonly ageBand: EligibilityAgeBand;
  readonly evaluatedOn: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly nonce: string;
};

export function createEligibilityAssertion(
  input: Omit<EligibilityAssertionClaims, "v" | "issuedAt" | "expiresAt" | "nonce"> & {
    readonly hmacKey: Uint8Array;
    readonly now?: Date;
  },
): string {
  if (input.hmacKey.byteLength < 32) throw new Error("eligibility_signing_key_invalid");
  const now = input.now ?? new Date();
  const claims: EligibilityAssertionClaims = {
    v: 1,
    applicationId: input.applicationId,
    reviewerAuthId: input.reviewerAuthId,
    operationId: input.operationId,
    dobSha256: input.dobSha256,
    keyVersion: input.keyVersion,
    consentSha256: input.consentSha256,
    ageBand: input.ageBand,
    evaluatedOn: input.evaluatedOn,
    issuedAt: Math.floor(now.getTime() / 1000),
    expiresAt: Math.floor(now.getTime() / 1000) + 60,
    nonce: randomBytes(16).toString("hex"),
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const signature = createHmac("sha256", input.hmacKey)
    .update(payload, "ascii")
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function digestDobEnvelope(envelope: Uint8Array): string {
  return createHash("sha256").update(envelope).digest("hex");
}
