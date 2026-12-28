import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as decide } from "@/app/api/membership-review/[reference]/decisions/route";
import { POST as screen } from "@/app/api/membership-review/[reference]/screening/route";

const mocks = vi.hoisted(() => ({
  decideMembershipApplication: vi.fn(),
  resolveMembershipApplicationDecisionTarget: vi.fn(),
  resolveMembershipReviewMemberMatch: vi.fn(),
  getMembershipReviewCapabilities: vi.fn(),
  recordMembershipApplicationScreening: vi.fn(),
  recordReviewFailure: vi.fn(),
}));

vi.mock("@/modules/membership-application/composition", () => ({
  decideMembershipApplication: mocks.decideMembershipApplication,
}));
vi.mock("@/modules/membership-review/composition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/membership-review/composition")>()),
  resolveMembershipApplicationDecisionTarget: mocks.resolveMembershipApplicationDecisionTarget,
  resolveMembershipReviewMemberMatch: mocks.resolveMembershipReviewMemberMatch,
  getMembershipReviewCapabilities: mocks.getMembershipReviewCapabilities,
  recordMembershipApplicationScreening: mocks.recordMembershipApplicationScreening,
  recordReviewFailure: mocks.recordReviewFailure,
}));
vi.mock("@/infrastructure/config/public", () => ({ hasTrustedAppOrigin: () => true }));

const reference = "00000000-0000-4000-8000-000000000001";
const applicationId = "00000000-0000-4000-8000-000000000002";
const memberId = "00000000-0000-4000-8000-000000000004";
const operationId = "00000000-0000-4000-8000-000000000003";
const reviewFields = {
  screeningOutcome: "not_duplicate",
  screeningRationale: "No existing member record matched after review.",
  screeningMemberReference: null,
};
const params = { params: Promise.resolve({ reference }) };

beforeEach(() => {
  mocks.resolveMembershipApplicationDecisionTarget.mockResolvedValue({
    kind: "permitted",
    applicationId,
  });
  mocks.decideMembershipApplication.mockResolvedValue({
    kind: "decided",
    decisionId: "private",
    memberId: "private",
    replay: false,
    accountStatus: "active",
  });
  mocks.resolveMembershipReviewMemberMatch.mockResolvedValue({ kind: "permitted", memberId });
  mocks.getMembershipReviewCapabilities.mockResolvedValue({
    kind: "permitted",
    value: { canReadDetails: true, canApprove: true, canReject: true },
  });
  mocks.recordMembershipApplicationScreening.mockResolvedValue({ kind: "saved" });
});
afterEach(() => vi.resetAllMocks());

describe("membership review decision routes", () => {
  it("accepts a valid rejection while returning no internal identifiers", async () => {
    const response = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberReference: null,
          rationale: "Synthetic reason",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({ message: "Membership decision recorded." });
    expect(JSON.stringify(body)).not.toContain("private");
    expect(mocks.decideMembershipApplication).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId }),
    );
    expect(mocks.recordMembershipApplicationScreening).not.toHaveBeenCalled();
  });

  it("rejects empty rationales and malformed payloads before invoking either workflow service", async () => {
    const response = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberReference: null,
          rationale: " ",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(response.status).toBe(400);
    expect(mocks.decideMembershipApplication).not.toHaveBeenCalled();
    expect(mocks.recordMembershipApplicationScreening).not.toHaveBeenCalled();
  });

  it("reports a failed rejection without recording screening or claiming success", async () => {
    mocks.decideMembershipApplication.mockResolvedValueOnce({
      kind: "failed",
      category: "transaction_failed",
    });

    const response = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberReference: null,
          rationale: "Synthetic rejection reason",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );

    expect(response.status).toBe(503);
    expect((await response.json()).message).toContain("No decision was recorded");
    expect(mocks.recordMembershipApplicationScreening).not.toHaveBeenCalled();
  });

  it("distinguishes missing permission from an application outside the current scope", async () => {
    mocks.resolveMembershipApplicationDecisionTarget.mockResolvedValueOnce({ kind: "denied" });
    mocks.getMembershipReviewCapabilities.mockResolvedValueOnce({
      kind: "permitted",
      value: { canReadDetails: true, canApprove: true, canReject: false },
    });
    const denied = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberReference: null,
          rationale: "Synthetic reason",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(denied.status).toBe(403);
    expect((await denied.json()).message).toContain("not authorized");

    mocks.resolveMembershipApplicationDecisionTarget.mockResolvedValueOnce({ kind: "denied" });
    const outsideScope = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberReference: null,
          rationale: "Synthetic reason",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(outsideScope.status).toBe(404);
    expect((await outsideScope.json()).message).toContain("outside your parish review scope");

    mocks.decideMembershipApplication.mockResolvedValueOnce({ kind: "ineligible" });
    const ineligible = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          memberResolution: "new_member",
          existingMemberReference: null,
          rationale: "Synthetic reason",
          evidenceReference: null,
          operationId,
          ...reviewFields,
        }),
      }),
      params,
    );
    expect(ineligible.status).toBe(409);
  });

  it("resolves a selected active member privately before recording the combined decision", async () => {
    const selectedReference = "00000000-0000-4000-8000-000000000005";
    const response = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          memberResolution: "existing_member",
          existingMemberReference: selectedReference,
          rationale: "The submitted identity matches the active parish record.",
          evidenceReference: null,
          screeningOutcome: "confirmed_duplicate",
          screeningRationale: "Confirmed using the prior approved application record.",
          screeningMemberReference: selectedReference,
          operationId,
        }),
      }),
      params,
    );
    expect(response.status).toBe(200);
    expect(mocks.resolveMembershipReviewMemberMatch).toHaveBeenCalledWith(
      reference,
      selectedReference,
    );
    expect(mocks.recordMembershipApplicationScreening).toHaveBeenCalledWith(
      reference,
      expect.objectContaining({ matchedMemberId: memberId }),
    );
    expect(mocks.decideMembershipApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        memberResolution: "existing_member",
        existingMemberId: memberId,
      }),
    );
  });

  it("records valid human screening through a no-store route", async () => {
    const response = await screen(
      new Request("http://app/api/membership-review/ref/screening", {
        method: "POST",
        body: JSON.stringify({
          outcome: "not_duplicate",
          rationale: "Synthetic comparison",
          evidenceReference: null,
          operationId,
          ...reviewFields,
        }),
      }),
      params,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("confirms account activation on approval and fails closed on incomplete provisioning", async () => {
    const ok = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          memberResolution: "new_member",
          existingMemberReference: null,
          rationale: "Synthetic approval rationale",
          evidenceReference: null,
          operationId,
          ...reviewFields,
        }),
      }),
      params,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      message: "Screening, membership decision, and active member account recorded.",
      accountStatus: "active",
    });

    mocks.decideMembershipApplication.mockResolvedValueOnce({
      kind: "decided_provisioning_incomplete",
      decisionId: "private",
      memberId: "private",
      replay: false,
      provisioningStatus: "blocked_unconfirmed_email",
      accountStatus: null,
      errorCode: "email_not_confirmed",
    });
    const blocked = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          memberResolution: "new_member",
          existingMemberReference: null,
          rationale: "Synthetic approval rationale",
          evidenceReference: null,
          operationId,
          ...reviewFields,
        }),
      }),
      params,
    );
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      decisionRecorded: true,
      accountActivated: false,
      provisioningStatus: "blocked_unconfirmed_email",
    });

    mocks.decideMembershipApplication.mockResolvedValueOnce({
      kind: "decided_provisioning_incomplete",
      decisionId: "private",
      memberId: "private",
      replay: false,
      provisioningStatus: "failed",
      accountStatus: "pending_activation",
      errorCode: "activation_failed",
    });
    const retryable = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          memberResolution: "new_member",
          existingMemberReference: null,
          rationale: "Synthetic approval rationale",
          evidenceReference: null,
          operationId,
          ...reviewFields,
        }),
      }),
      params,
    );
    expect(retryable.status).toBe(503);
    expect(await retryable.json()).toMatchObject({
      decisionRecorded: true,
      accountActivated: false,
      provisioningStatus: "failed",
    });
  });
});
