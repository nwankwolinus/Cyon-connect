import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as decide } from "@/app/api/membership-review/[reference]/decisions/route";
import { POST as screen } from "@/app/api/membership-review/[reference]/screening/route";

const mocks = vi.hoisted(() => ({
  decideMembershipApplication: vi.fn(),
  resolveMembershipApplicationDecisionTarget: vi.fn(),
  recordMembershipApplicationScreening: vi.fn(),
  recordReviewFailure: vi.fn(),
}));

vi.mock("@/modules/membership-application/composition", () => ({
  decideMembershipApplication: mocks.decideMembershipApplication,
}));
vi.mock("@/modules/membership-review/composition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/membership-review/composition")>()),
  resolveMembershipApplicationDecisionTarget: mocks.resolveMembershipApplicationDecisionTarget,
  recordMembershipApplicationScreening: mocks.recordMembershipApplicationScreening,
  recordReviewFailure: mocks.recordReviewFailure,
}));
vi.mock("@/infrastructure/config/public", () => ({ hasTrustedAppOrigin: () => true }));

const reference = "00000000-0000-4000-8000-000000000001";
const applicationId = "00000000-0000-4000-8000-000000000002";
const operationId = "00000000-0000-4000-8000-000000000003";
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
          existingMemberId: null,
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
    expect(body).toEqual({ message: "Decision recorded." });
    expect(JSON.stringify(body)).not.toContain("private");
    expect(mocks.decideMembershipApplication).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId }),
    );
  });

  it("rejects empty rejection reasons and malformed payloads before invoking the decision service", async () => {
    const response = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberId: null,
          rationale: " ",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(response.status).toBe(400);
    expect(mocks.decideMembershipApplication).not.toHaveBeenCalled();
  });

  it("maps unauthorized and ineligible decisions to safe responses", async () => {
    mocks.resolveMembershipApplicationDecisionTarget.mockResolvedValueOnce({ kind: "denied" });
    const denied = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "rejected",
          memberResolution: null,
          existingMemberId: null,
          rationale: "Synthetic reason",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(denied.status).toBe(404);
    mocks.decideMembershipApplication.mockResolvedValueOnce({ kind: "ineligible" });
    const ineligible = await decide(
      new Request("http://app/api/membership-review/ref/decisions", {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          memberResolution: "new_member",
          existingMemberId: null,
          rationale: "Synthetic reason",
          evidenceReference: null,
          operationId,
        }),
      }),
      params,
    );
    expect(ineligible.status).toBe(409);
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
        }),
      }),
      params,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
