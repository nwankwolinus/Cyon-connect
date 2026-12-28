import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMembershipReviewApplicationDetail: vi.fn(),
  getMembershipReviewCapabilities: vi.fn(),
  getMembershipReviewSupplement: vi.fn(),
  getMembershipReviewEligibilityDisplay: vi.fn(),
  resolveMembershipApplicationDecisionTarget: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    readonly href: string;
    readonly children: React.ReactNode;
  }) => React.createElement("a", { href }, children),
}));
vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) =>
    React.createElement("img", props),
}));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/modules/membership-review/composition", () => ({
  getMembershipReviewApplicationDetail: mocks.getMembershipReviewApplicationDetail,
  getMembershipReviewCapabilities: mocks.getMembershipReviewCapabilities,
  getMembershipReviewSupplement: mocks.getMembershipReviewSupplement,
  resolveMembershipApplicationDecisionTarget: mocks.resolveMembershipApplicationDecisionTarget,
}));
vi.mock("@/modules/membership-application/composition", () => ({
  getMembershipReviewEligibilityDisplay: mocks.getMembershipReviewEligibilityDisplay,
}));

import MembershipReviewApplicationPage from "@/app/membership-review/[reference]/page";

const reference = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  mocks.getMembershipReviewApplicationDetail.mockResolvedValue({
    kind: "permitted",
    value: {
      applicationReference: reference,
      status: "submitted",
      submittedAt: "2026-12-17T10:00:00.000Z",
      screeningOutcome: null,
      isResubmission: false,
      resubmittedFromReference: null,
      consentGate: "blocked",
      applicant: {
        identity: {
          firstName: "Synthetic",
          middleName: null,
          surname: "Applicant",
        },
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
    },
  });
  mocks.getMembershipReviewCapabilities.mockResolvedValue({
    kind: "permitted",
    value: { canReadDetails: true, canApprove: true, canReject: true },
  });
  mocks.getMembershipReviewSupplement.mockResolvedValue({ kind: "unavailable" });
  mocks.resolveMembershipApplicationDecisionTarget.mockResolvedValue({
    kind: "permitted",
    applicationId: "00000000-0000-4000-8000-000000000002",
  });
  mocks.getMembershipReviewEligibilityDisplay.mockResolvedValue({
    kind: "permitted",
    age: 28,
  });
});
afterEach(() => vi.resetAllMocks());

describe("membership review application page", () => {
  it("renders core details and decision controls when optional supporting metadata is unavailable", async () => {
    const page = await MembershipReviewApplicationPage({
      params: Promise.resolve({ reference }),
      searchParams: Promise.resolve({ action: "approve" }),
    });
    const markup = renderToStaticMarkup(page);

    expect(markup).toContain("Synthetic Applicant");
    expect(markup).toContain("Protected applicant details could not be loaded");
    expect(markup).toContain("Photograph availability could not be verified");
    expect(markup).toContain("Approve Application");
    expect(markup).toContain("Reject Application");
    expect(markup).toContain("Screening rationale");
    expect(markup).not.toContain("Save screening");
    expect(markup).not.toContain("Review access denied");
    expect(mocks.getMembershipReviewApplicationDetail).toHaveBeenCalledWith(reference);
    expect(mocks.getMembershipReviewCapabilities).toHaveBeenCalledWith(reference);
  });

  it("keeps age-specific approval blocked when consent metadata is unavailable", async () => {
    mocks.getMembershipReviewEligibilityDisplay.mockResolvedValueOnce({
      kind: "permitted",
      age: 16,
    });
    const page = await MembershipReviewApplicationPage({
      params: Promise.resolve({ reference }),
      searchParams: Promise.resolve({ action: "approve" }),
    });
    const markup = renderToStaticMarkup(page);

    expect(markup).toContain("Applicants aged 16–17");
    expect(markup).toContain("uploaded guidance/parental-consent document");
    expect(markup).toContain("disabled=\"\"");
    expect(markup).not.toContain("2010-06-15");
  });
});
