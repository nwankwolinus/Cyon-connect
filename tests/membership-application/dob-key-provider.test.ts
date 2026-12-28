import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  getDobKeyProvider,
  getEligibilityAssertionHmacKey,
} from "@/modules/membership-application/infrastructure/dob-key-provider";
import { getSubmissionIntegrityHmacKey } from "@/modules/membership-application/infrastructure/submission-integrity-key-provider";
import {
  createDobSubmissionCommitment,
  DOB_SUBMISSION_COMMITMENT_DOMAIN,
} from "@/modules/membership-application/infrastructure/submission-integrity";

const keys = [
  "APP_ENV",
  "CYON_DOB_LOCAL_KEYRING_JSON",
  "CYON_DOB_LOCAL_ACTIVE_KEY_ID",
  "CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64",
  "CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64",
] as const;
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of keys) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  process.env.APP_ENV = "development";
});

afterEach(() => {
  for (const key of keys) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  saved.clear();
});

describe("development cryptographic configuration", () => {
  it("rejects missing DOB keyring configuration without exposing values", () => {
    process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID = "dev-test-v1";
    expect(() => getDobKeyProvider()).toThrow("dob_key_provider_unavailable");
  });

  it("rejects malformed keyring JSON", () => {
    process.env.CYON_DOB_LOCAL_KEYRING_JSON = "not-json";
    process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID = "dev-test-v1";
    expect(() => getDobKeyProvider()).toThrow("dob_key_provider_unavailable");
  });

  it("rejects noncanonical or non-32-byte KEK values", () => {
    process.env.CYON_DOB_LOCAL_KEYRING_JSON = JSON.stringify({
      "dev-test-v1": Buffer.alloc(31).toString("base64"),
    });
    process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID = "dev-test-v1";
    expect(() => getDobKeyProvider()).toThrow("dob_key_provider_unavailable");
  });

  it("rejects an active key ID that is absent from the ring", () => {
    process.env.CYON_DOB_LOCAL_KEYRING_JSON = JSON.stringify({
      "dev-test-v1": Buffer.alloc(32, 1).toString("base64"),
    });
    process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID = "dev-test-v2";
    expect(() => getDobKeyProvider()).toThrow("dob_key_unavailable");
  });

  it("initializes a valid AES-256 keyring and round-trips a synthetic data key", async () => {
    process.env.CYON_DOB_LOCAL_KEYRING_JSON = JSON.stringify({
      "dev-test-v1": Buffer.alloc(32, 7).toString("base64"),
    });
    process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID = "dev-test-v1";
    const provider = getDobKeyProvider();
    expect(provider.activeKeyId).toBe("dev-test-v1");
    const generated = await provider.generateDataKey();
    const restored = await provider.unwrapDataKey(provider.activeKeyId, generated.wrappedDek);
    expect(restored).toEqual(generated.plaintextKey);
    generated.plaintextKey.fill(0);
    restored.fill(0);
  });

  it("rejects missing and too-short eligibility HMAC keys", () => {
    expect(() => getEligibilityAssertionHmacKey()).toThrow("eligibility_signing_key_unavailable");
    process.env.CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64 = Buffer.alloc(31).toString("base64");
    expect(() => getEligibilityAssertionHmacKey()).toThrow("eligibility_signing_key_invalid");
  });

  it("initializes a valid canonical base64 eligibility HMAC key", () => {
    const encoded = Buffer.alloc(32, 9).toString("base64");
    process.env.CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64 = encoded;
    const key = getEligibilityAssertionHmacKey();
    expect(key.byteLength).toBe(32);
    key.fill(0);
  });

  it("requires an independent canonical submission-integrity key", () => {
    expect(() => getSubmissionIntegrityHmacKey()).toThrow("submission_integrity_key_unavailable");
    process.env.CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64 = Buffer.alloc(32, 10).toString(
      "base64",
    );
    expect(() => getSubmissionIntegrityHmacKey()).toThrow("submission_integrity_key_unavailable");
    process.env.CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64 = Buffer.alloc(31, 11).toString("base64");
    expect(() => getSubmissionIntegrityHmacKey()).toThrow("submission_integrity_key_invalid");
  });

  it("initializes a canonical standard Base64 submission key", () => {
    process.env.CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64 = Buffer.alloc(32, 14).toString("base64");
    const key = getSubmissionIntegrityHmacKey();
    expect(key.byteLength).toBe(32);
    key.fill(0);
  });

  it("creates deterministic, domain-separated commitments with the submission key only", () => {
    const key = Buffer.alloc(32, 12);
    const first = createDobSubmissionCommitment("2000-01-01", key);
    expect(createDobSubmissionCommitment("2000-01-01", key)).toBe(first);
    expect(createDobSubmissionCommitment("2000-01-02", key)).not.toBe(first);
    const expected = createHmac("sha256", key)
      .update(DOB_SUBMISSION_COMMITMENT_DOMAIN)
      .update("2000-01-01")
      .digest("hex");
    expect(first).toBe(expected);
    key.fill(0);
  });

  it("does not substitute a local development key in production", () => {
    process.env.APP_ENV = "production";
    expect(() => getDobKeyProvider()).toThrow("dob_kms_provider_unavailable");
  });
});
