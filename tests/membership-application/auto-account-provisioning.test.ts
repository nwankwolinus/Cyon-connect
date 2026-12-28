import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { decideMembershipApplication } from "@/modules/membership-application/infrastructure/supabase-membership-approval-repository";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  userRpc: vi.fn(),
  adminRpc: vi.fn(),
  decryptDateOfBirth: vi.fn(),
  getDobKeyProvider: vi.fn(),
  getEligibilityAssertionHmacKey: vi.fn(),
}));

vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.userRpc,
  }),
}));
vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ rpc: mocks.adminRpc }),
}));
vi.mock("@/modules/membership-application/infrastructure/dob-envelope", () => ({
  decryptDateOfBirth: mocks.decryptDateOfBirth,
}));
vi.mock("@/modules/membership-application/infrastructure/dob-key-provider", () => ({
  getDobKeyProvider: mocks.getDobKeyProvider,
  getEligibilityAssertionHmacKey: mocks.getEligibilityAssertionHmacKey,
}));

const appId = "00000000-0000-4000-8000-000000000010";
const reviewerId = "00000000-0000-4000-8000-000000000011";
const decisionId = "00000000-0000-4000-8000-000000000012";
const memberId = "00000000-0000-4000-8000-000000000013";
const opId = "00000000-0000-4000-8000-000000000014";

const approveInput = {
  applicationId: appId,
  decision: "approved" as const,
  memberResolution: "new_member" as const,
  existingMemberId: null,
  rationale: "Synthetic approval",
  evidenceReference: null,
  operationId: opId,
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://crfcglxcsnmeovnipnko.supabase.co";
  mocks.getUser.mockResolvedValue({ data: { user: { id: reviewerId } }, error: null });
  mocks.userRpc.mockImplementation(async (fn: string) => {
    if (fn === "preflight_membership_application_approval") return { data: true, error: null };
    if (fn === "decide_membership_application") {
      return {
        data: [{ decision_id: decisionId, member_id: memberId, was_replay: false }],
        error: null,
      };
    }
    throw new Error(`unexpected user rpc: ${fn}`);
  });
  mocks.adminRpc.mockImplementation(async (fn: string) => {
    if (fn === "read_application_eligibility_material") {
      return {
        data: [
          {
            applicant_auth_id: "00000000-0000-4000-8000-000000000099",
            org_unit_id: "3f1937e0-5f82-44d9-b919-7189649763b2",
            application_status: "submitted",
            dob_envelope: "\\x01020304",
            kms_key_version: "test-key-v1",
            consent_sha256: createHmac("sha256", "test").update("c").digest("hex"),
          },
        ],
        error: null,
      };
    }
    if (fn === "provision_approved_member_account") {
      return {
        data: [
          {
            application_id: appId,
            account_id: "00000000-0000-4000-8000-000000000055",
            provisioning_status: "active",
            account_status: "active",
            error_code: null,
            was_already_active: false,
          },
        ],
        error: null,
      };
    }
    throw new Error(`unexpected admin rpc: ${fn}`);
  });
  mocks.decryptDateOfBirth.mockResolvedValue("1998-05-10");
  mocks.getDobKeyProvider.mockReturnValue({});
  mocks.getEligibilityAssertionHmacKey.mockReturnValue(Buffer.alloc(32, 0x42));
});

afterEach(() => vi.clearAllMocks());

describe("decideMembershipApplication automatic account provisioning", () => {
  it("automatically activates the approved member account and returns active status", async () => {
    const outcome = await decideMembershipApplication(approveInput);
    expect(outcome).toEqual({
      kind: "decided",
      decisionId,
      memberId,
      replay: false,
      accountStatus: "active",
    });
    expect(mocks.adminRpc).toHaveBeenCalledWith("provision_approved_member_account", {
      p_application_id: appId,
      p_actor_auth_id: reviewerId,
      p_project_ref: "crfcglxcsnmeovnipnko",
    });
  });

  it("reconciles account provisioning when retrying an already-committed approval", async () => {
    mocks.userRpc.mockImplementation(async (fn: string) => {
      if (fn === "preflight_membership_application_approval") return { data: false, error: null };
      return {
        data: [{ decision_id: decisionId, member_id: memberId, was_replay: true }],
        error: null,
      };
    });
    const outcome = await decideMembershipApplication(approveInput);
    expect(outcome).toEqual({
      kind: "decided",
      decisionId,
      memberId,
      replay: true,
      accountStatus: "active",
    });
    expect(mocks.adminRpc).toHaveBeenCalledWith("provision_approved_member_account", {
      p_application_id: appId,
      p_actor_auth_id: reviewerId,
      p_project_ref: "crfcglxcsnmeovnipnko",
    });
  });

  it("reports decided_provisioning_incomplete instead of false success when activation fails or is blocked", async () => {
    mocks.adminRpc.mockImplementation(async (fn: string) => {
      if (fn === "read_application_eligibility_material") {
        return {
          data: [
            {
              applicant_auth_id: "00000000-0000-4000-8000-000000000099",
              org_unit_id: "3f1937e0-5f82-44d9-b919-7189649763b2",
              application_status: "submitted",
              dob_envelope: "\\x01020304",
              kms_key_version: "test-key-v1",
              consent_sha256: createHmac("sha256", "test").update("c").digest("hex"),
            },
          ],
          error: null,
        };
      }
      return {
        data: [
          {
            application_id: appId,
            account_id: null,
            provisioning_status: "blocked_unconfirmed_email",
            account_status: null,
            error_code: "email_not_confirmed",
            was_already_active: false,
          },
        ],
        error: null,
      };
    });

    const outcome = await decideMembershipApplication(approveInput);
    expect(outcome).toEqual({
      kind: "decided_provisioning_incomplete",
      decisionId,
      memberId,
      replay: false,
      provisioningStatus: "blocked_unconfirmed_email",
      accountStatus: null,
      errorCode: "email_not_confirmed",
    });
  });

  it("never calls account provisioning on rejection", async () => {
    const outcome = await decideMembershipApplication({
      applicationId: appId,
      decision: "rejected",
      memberResolution: null,
      existingMemberId: null,
      rationale: "Synthetic reject",
      evidenceReference: null,
      operationId: opId,
    });
    expect(outcome).toMatchObject({ kind: "decided", decisionId });
    expect(mocks.adminRpc).not.toHaveBeenCalled();
  });

  it("uses CYON_SUPABASE_PROJECT_REF when configured and maps exhausted outcome safely", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.CYON_SUPABASE_PROJECT_REF = "stagingprojectref1234";
    mocks.adminRpc.mockImplementation(async (fn: string) => {
      if (fn === "read_application_eligibility_material") {
        return {
          data: [
            {
              applicant_auth_id: "00000000-0000-4000-8000-000000000099",
              org_unit_id: "3f1937e0-5f82-44d9-b919-7189649763b2",
              application_status: "submitted",
              dob_envelope: "\\x01020304",
              kms_key_version: "test-key-v1",
              consent_sha256: createHmac("sha256", "test").update("c").digest("hex"),
            },
          ],
          error: null,
        };
      }
      return {
        data: [
          {
            application_id: appId,
            account_id: null,
            provisioning_status: "exhausted",
            account_status: null,
            error_code: "activation_failed",
            was_already_active: false,
          },
        ],
        error: null,
      };
    });

    const outcome = await decideMembershipApplication(approveInput);
    expect(outcome).toEqual({
      kind: "decided_provisioning_incomplete",
      decisionId,
      memberId,
      replay: false,
      provisioningStatus: "exhausted",
      accountStatus: null,
      errorCode: "activation_failed",
    });
    expect(mocks.adminRpc).toHaveBeenCalledWith("provision_approved_member_account", {
      p_application_id: appId,
      p_actor_auth_id: reviewerId,
      p_project_ref: "stagingprojectref1234",
    });
    delete process.env.CYON_SUPABASE_PROJECT_REF;
  });
});
