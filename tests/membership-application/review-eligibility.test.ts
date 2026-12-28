import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authGetUser: vi.fn(),
  userRpc: vi.fn(),
  adminRpc: vi.fn(),
  decryptDateOfBirth: vi.fn(),
  getDobKeyProvider: vi.fn(),
  getEligibilityAssertionHmacKey: vi.fn(),
  createEligibilityAssertion: vi.fn(),
  createServerSupabaseClient: vi.fn(),
  createAdminSupabaseClient: vi.fn(),
}));

vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
}));
vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: mocks.createAdminSupabaseClient,
}));
vi.mock("@/modules/membership-application/infrastructure/dob-envelope", () => ({
  decryptDateOfBirth: mocks.decryptDateOfBirth,
}));
vi.mock("@/modules/membership-application/infrastructure/dob-key-provider", () => ({
  getDobKeyProvider: mocks.getDobKeyProvider,
  getEligibilityAssertionHmacKey: mocks.getEligibilityAssertionHmacKey,
}));
vi.mock("@/modules/membership-application/infrastructure/eligibility-assertion", () => ({
  createEligibilityAssertion: mocks.createEligibilityAssertion,
  digestDobEnvelope: vi.fn(() => "a".repeat(64)),
}));

import {
  decideMembershipApplication,
  readMembershipReviewEligibilityDisplay,
} from "@/modules/membership-application/infrastructure/supabase-membership-approval-repository";
import {
  getApplicantAgeOnDate,
  getCurrentParishDate,
} from "@/shared/membership-age-eligibility";

const applicationId = "00000000-0000-4000-8000-000000000001";
const reviewerId = "00000000-0000-4000-8000-000000000002";
const envelope = `\\x${"ab".repeat(32)}`;
const material = {
  applicant_auth_id: "00000000-0000-4000-8000-000000000003",
  org_unit_id: "00000000-0000-4000-8000-000000000004",
  application_status: "submitted",
  dob_envelope: envelope,
  kms_key_version: "local-key-v1",
  consent_sha256: "c".repeat(64),
};

beforeEach(() => {
  mocks.authGetUser.mockResolvedValue({ data: { user: { id: reviewerId } }, error: null });
  mocks.userRpc.mockResolvedValue({ data: true, error: null });
  mocks.adminRpc.mockResolvedValue({ data: [material], error: null });
  mocks.decryptDateOfBirth.mockResolvedValue("1990-04-12");
  mocks.getDobKeyProvider.mockReturnValue({});
  mocks.getEligibilityAssertionHmacKey.mockReturnValue(Buffer.alloc(32, 1));
  mocks.createServerSupabaseClient.mockResolvedValue({
    auth: { getUser: mocks.authGetUser },
    rpc: mocks.userRpc,
  });
  mocks.createAdminSupabaseClient.mockReturnValue({ rpc: mocks.adminRpc });
});
afterEach(() => vi.resetAllMocks());

describe("membership review age eligibility retrieval", () => {
  it("decrypts protected DOB server-side and returns age only", async () => {
    const result = await readMembershipReviewEligibilityDisplay(applicationId);

    expect(result).toEqual({
      kind: "permitted",
      age: getApplicantAgeOnDate("1990-04-12", getCurrentParishDate()),
    });
    expect(result).not.toHaveProperty("dateOfBirth");
    expect(mocks.adminRpc).toHaveBeenCalledWith("read_application_eligibility_material", {
      p_application_id: applicationId,
      p_reviewer_auth_id: reviewerId,
    });
    expect(mocks.decryptDateOfBirth).toHaveBeenCalledOnce();
  });

  it("distinguishes a missing persisted DOB from an RPC failure", async () => {
    mocks.adminRpc.mockResolvedValueOnce({
      data: [{ ...material, dob_envelope: null, kms_key_version: null }],
      error: null,
    });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "missing_dob",
    });
    expect(mocks.decryptDateOfBirth).not.toHaveBeenCalled();
  });

  it("classifies a missing configured data key as a configuration failure", async () => {
    mocks.getDobKeyProvider.mockImplementationOnce(() => {
      throw new Error("dob_key_unavailable");
    });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "configuration_missing",
    });
    expect(mocks.decryptDateOfBirth).not.toHaveBeenCalled();
  });

  it("reports malformed database response shapes as a temporary service failure", async () => {
    mocks.adminRpc.mockResolvedValueOnce({ data: [{ ...material, org_unit_id: null }], error: null });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "service_unavailable",
    });
  });

  it("distinguishes a partial DOB envelope record from a missing DOB", async () => {
    mocks.adminRpc.mockResolvedValueOnce({
      data: [{ ...material, kms_key_version: null }],
      error: null,
    });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "invalid_dob",
    });
  });

  it("classifies malformed encrypted data separately from unavailable key configuration", async () => {
    mocks.adminRpc.mockResolvedValueOnce({
      data: [{ ...material, dob_envelope: "malformed-bytea" }],
      error: null,
    });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "invalid_dob",
    });
    expect(mocks.decryptDateOfBirth).not.toHaveBeenCalled();
  });

  it("reports missing key configuration without exposing protected values", async () => {
    mocks.getDobKeyProvider.mockImplementationOnce(() => {
      throw new Error("dob_key_provider_unavailable");
    });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "configuration_missing",
    });
  });

  it.each([
    ["dob_plaintext_invalid", "invalid_dob"],
    ["dob_decryption_failed", "cryptographic_failure"],
  ] as const)("classifies DOB processing failures as %s", async (message, reason) => {
    mocks.decryptDateOfBirth.mockRejectedValueOnce(new Error(message));

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason,
    });
  });

  it("does not infer an age from a future date of birth", async () => {
    mocks.decryptDateOfBirth.mockResolvedValueOnce("2099-01-01");

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "invalid_dob",
    });
  });

  it("distinguishes an authorization denial from a temporary RPC error", async () => {
    mocks.userRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42501" },
    });

    await expect(readMembershipReviewEligibilityDisplay(applicationId)).resolves.toEqual({
      kind: "unavailable",
      reason: "authorization_denied",
    });
    expect(mocks.adminRpc).not.toHaveBeenCalled();
  });

  it("blocks minor approval until a real consent-document inspection workflow exists", async () => {
    const year = new Date().getFullYear() - 17;
    mocks.decryptDateOfBirth.mockResolvedValueOnce(`${year}-01-01`);

    const outcome = await decideMembershipApplication({
      applicationId,
      decision: "approved",
      memberResolution: "new_member",
      existingMemberId: null,
      rationale: "Synthetic approval rationale",
      evidenceReference: null,
      operationId: "00000000-0000-4000-8000-000000000005",
    });

    expect(outcome).toEqual({ kind: "failed", category: "consent_failed" });
    expect(mocks.userRpc).toHaveBeenCalledTimes(1);
    expect(mocks.adminRpc).toHaveBeenCalledOnce();
    expect(mocks.createEligibilityAssertion).not.toHaveBeenCalled();
  });
});
