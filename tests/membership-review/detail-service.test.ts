import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  hasVerifiedReviewSession: vi.fn(),
  rpc: vi.fn(),
  adminRpc: vi.fn(),
  getUser: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
}));
vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ rpc: mocks.adminRpc }),
}));
vi.mock("@/modules/membership-review/infrastructure/supabase-review-session", () => ({
  hasVerifiedReviewSession: mocks.hasVerifiedReviewSession,
}));
vi.mock("@/infrastructure/logging/console-logger", () => ({
  createConsoleLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: mocks.logError,
  }),
}));

import {
  getMembershipReviewApplicationDetail,
  getMembershipReviewSupplement,
} from "@/modules/membership-review/composition";

const reference = "00000000-0000-4000-8000-000000000001";
const detail = {
  applicationReference: reference,
  status: "submitted",
  submittedAt: "2026-12-17T10:00:00.000Z",
  screeningOutcome: null,
  isResubmission: false,
  resubmittedFromReference: null,
  consentGate: "blocked",
  applicant: {
    identity: { firstName: "Synthetic", middleName: null, surname: "Applicant" },
    contact: { verifiedEmail: null, primaryPhone: null },
    parishHistory: {
      currentlyBelongsElsewhere: false,
      currentParish: null,
      previouslyBelongedElsewhere: false,
      previousParish: null,
      journey: "first_time",
    },
    occupation: { status: "student", description: null },
    societies: [],
  },
};

beforeEach(() => {
  mocks.hasVerifiedReviewSession.mockResolvedValue(true);
  mocks.getUser.mockResolvedValue({
    data: { user: { id: "00000000-0000-4000-8000-000000000002" } },
    error: null,
  });
  mocks.rpc.mockResolvedValue({ data: detail, error: null });
  mocks.adminRpc.mockResolvedValue({
    data: {
      emergencyContact: null,
      school: null,
      photoAvailable: false,
      safeguardingAvailable: false,
      guidanceConsentRequired: false,
      consentStatus: null,
      consentEvidence: null,
    },
    error: null,
  });
  mocks.createServerSupabaseClient.mockResolvedValue({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
  });
});
afterEach(() => vi.resetAllMocks());

describe("membership review detail service", () => {
  it("uses the deployed scoped detail RPC directly without the newer permission preflight", async () => {
    await expect(getMembershipReviewApplicationDetail(reference)).resolves.toMatchObject({
      kind: "permitted",
      value: {
        applicationReference: reference,
        applicant: { identity: { firstName: "Synthetic" } },
      },
    });

    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith("get_membership_application_review_detail", {
      p_application_reference: reference,
    });
    expect(mocks.rpc).not.toHaveBeenCalledWith(
      "can_read_membership_application_review_details",
      expect.anything(),
    );
  });

  it("treats a null scoped-RPC result as unavailable in scope, not as a service failure", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(getMembershipReviewApplicationDetail(reference)).resolves.toEqual({
      kind: "not_found",
    });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("keeps database/RPC failures as service errors and logs safe operation diagnostics", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "PGRST202",
        message:
          "Could not find the function public.get_membership_application_review_detail for 00000000-0000-4000-8000-000000000099 contact test@example.invalid",
      },
    });

    await expect(getMembershipReviewApplicationDetail(reference)).resolves.toEqual({
      kind: "unavailable",
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      "membership review RPC failed",
      expect.objectContaining({
        operation: "get_membership_application_review_detail",
        errorCode: "PGRST202",
        errorMessage: expect.stringContaining("[redacted-id]"),
      }),
    );
    const loggedFields = JSON.stringify(mocks.logError.mock.calls);
    expect(loggedFields).not.toContain("test@example.invalid");
    expect(loggedFields).not.toContain("00000000-0000-4000-8000-000000000099");
  });

  it("does not convert an unexpected core response shape into a missing application", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applicationReference: reference }, error: null });
    await expect(getMembershipReviewApplicationDetail(reference)).resolves.toEqual({
      kind: "unavailable",
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      "membership review detail response failed validation",
      expect.objectContaining({
        operation: "get_membership_application_review_detail",
        errorCode: "invalid_response_shape",
      }),
    );
  });

  it("uses the supplemental RPC's exact named UUID contract and keeps PGRST202 non-fatal", async () => {
    mocks.adminRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "PGRST202",
        message:
          "Could not find the function public.read_membership_application_review_supplement in the schema cache",
      },
    });

    await expect(getMembershipReviewSupplement(reference)).resolves.toEqual({
      kind: "unavailable",
    });
    expect(mocks.adminRpc).toHaveBeenCalledWith(
      "read_membership_application_review_supplement",
      {
        p_application_reference: reference,
        p_actor_auth_id: "00000000-0000-4000-8000-000000000002",
      },
    );
    expect(mocks.logError).toHaveBeenCalledWith(
      "membership review RPC failed",
      expect.objectContaining({
        operation: "read_membership_application_review_supplement",
        errorCode: "PGRST202",
      }),
    );
  });
});
