import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ApplicantPage from "@/app/applicant/page";
import ApplicantRegistrationConfirmedPage from "@/app/applicant/registration-confirmed/page";

const mocks = vi.hoisted(() => ({
  getVerifiedApplicant: vi.fn(),
  getMyMembershipApplicationOverview: vi.fn(),
  isMembershipApplicationOverviewAvailable: vi.fn(),
  isMembershipApplicationSubmissionAvailable: vi.fn(),
  canReadMembershipReviewQueue: vi.fn(),
  getTechnicalDirectorWorkspaceAccess: vi.fn(),
  attendanceServices: {
    getMyCapabilities: vi.fn(),
  },
}));

vi.mock("@/modules/applicant-auth/composition", () => ({
  getVerifiedApplicant: mocks.getVerifiedApplicant,
}));
vi.mock("@/modules/membership-application/composition", () => ({
  getMyMembershipApplicationOverview: mocks.getMyMembershipApplicationOverview,
  isMembershipApplicationOverviewAvailable: mocks.isMembershipApplicationOverviewAvailable,
  isMembershipApplicationSubmissionAvailable: mocks.isMembershipApplicationSubmissionAvailable,
}));
vi.mock("@/modules/membership-review/composition", () => ({
  canReadMembershipReviewQueue: mocks.canReadMembershipReviewQueue,
}));
vi.mock("@/modules/td-workspace/composition", () => ({
  getTechnicalDirectorWorkspaceAccess: mocks.getTechnicalDirectorWorkspaceAccess,
}));
vi.mock("@/modules/attendance/composition", () => ({
  createAttendanceServiceRoot: () => mocks.attendanceServices,
  hasExecutiveAttendanceAccess: (capabilities: {
    canCreateSession: boolean;
    canReadSession: boolean;
    canManageQr: boolean;
    canManualMark: boolean;
    canCorrectRecord: boolean;
    canReadReport: boolean;
  }) =>
    capabilities.canCreateSession ||
    capabilities.canReadSession ||
    capabilities.canManageQr ||
    capabilities.canManualMark ||
    capabilities.canCorrectRecord ||
    capabilities.canReadReport,
}));
vi.mock("@/modules/applicant-auth/presentation/sign-out-button", () => ({
  ApplicantSignOutButton: () => createElement("button", { type: "button" }, "Sign out"),
}));

const emptyOverview = {
  application: null,
  draft: null,
  expiredDraftDisposed: false,
};

beforeEach(() => {
  mocks.getVerifiedApplicant.mockResolvedValue({
    id: "verified-applicant",
    email: "applicant@example.test",
  });
  mocks.isMembershipApplicationOverviewAvailable.mockResolvedValue(true);
  mocks.isMembershipApplicationSubmissionAvailable.mockResolvedValue(true);
  mocks.canReadMembershipReviewQueue.mockResolvedValue(false);
  mocks.getTechnicalDirectorWorkspaceAccess.mockResolvedValue({
    kind: "not_technical_director",
  });
  mocks.attendanceServices.getMyCapabilities.mockResolvedValue({
    kind: "permitted",
    value: {
      canCreateSession: false,
      canReadSession: false,
      canManageQr: false,
      canManualMark: false,
      canCorrectRecord: false,
      canReadReport: false,
    },
  });
  mocks.getMyMembershipApplicationOverview.mockResolvedValue(emptyOverview);
});

afterEach(() => vi.clearAllMocks());

describe("applicant journey landing", () => {
  it("shows the public membership information and registration/sign-in links to visitors", async () => {
    mocks.getVerifiedApplicant.mockResolvedValueOnce(null);
    const markup = renderToStaticMarkup(await ApplicantPage());

    expect(markup).toContain("Begin a membership application");
    expect(markup).toContain("at least 16 years old");
    expect(markup).toContain("There is no maximum age");
    expect(markup).toContain("Start Membership Application");
    expect(markup).toContain('href="/applicant/register"');
    expect(markup).toContain('href="/applicant/sign-in"');
    expect(markup).toContain("authorised parish review and approval process");
    expect(markup).toContain("ss-joachim-and-anne-parish.jpg");
    expect(markup).toContain("cyon-nigeria-logo.png");
  });

  it("shows a welcome and start CTA for a verified applicant with no application", async () => {
    const markup = renderToStaticMarkup(await ApplicantPage());
    expect(markup).toContain("Welcome to your applicant portal");
    expect(markup).toContain("Start Membership Application");
    expect(markup).toContain('href="/applicant/form"');
    expect(markup).toContain("you can save progress as a draft and return later");
    expect(markup).toContain("explicitly choose Submit Application");
    expect(markup).not.toContain("temporarily unavailable");
    expect(mocks.getMyMembershipApplicationOverview).toHaveBeenCalledWith();
  });

  it("shows the membership review link to an authorised reviewer", async () => {
    mocks.canReadMembershipReviewQueue.mockResolvedValueOnce(true);

    const markup = renderToStaticMarkup(await ApplicantPage());

    expect(markup).toContain("Membership review");
    expect(markup).toContain('href="/membership-review"');
  });

  it("shows attendance management only when the verified attendance capabilities allow it", async () => {
    mocks.attendanceServices.getMyCapabilities.mockResolvedValueOnce({
      kind: "permitted",
      value: {
        canCreateSession: true,
        canReadSession: true,
        canManageQr: true,
        canManualMark: true,
        canCorrectRecord: true,
        canReadReport: true,
      },
    });

    const authorizedMarkup = renderToStaticMarkup(await ApplicantPage());
    expect(authorizedMarkup).toContain("Attendance Management");
    expect(authorizedMarkup).toContain('href="/attendance/manage"');

    mocks.attendanceServices.getMyCapabilities.mockResolvedValueOnce({
      kind: "permitted",
      value: {
        canCreateSession: false,
        canReadSession: false,
        canManageQr: false,
        canManualMark: false,
        canCorrectRecord: false,
        canReadReport: false,
      },
    });
    const memberMarkup = renderToStaticMarkup(await ApplicantPage());
    expect(memberMarkup).not.toContain('href="/attendance/manage"');
  });

  it("keeps the applicant dashboard available when attendance capabilities are unavailable", async () => {
    mocks.attendanceServices.getMyCapabilities.mockResolvedValueOnce({ kind: "unavailable" });

    const markup = renderToStaticMarkup(await ApplicantPage());

    expect(markup).toContain("My Application");
    expect(markup).not.toContain("Attendance Management");
    expect(markup).not.toContain('href="/attendance/manage"');
  });

  it("hides the membership review and Technical Admin links from an unauthorised applicant", async () => {
    const markup = renderToStaticMarkup(await ApplicantPage());

    expect(markup).not.toContain("Membership review");
    expect(markup).not.toContain('href="/membership-review"');
    expect(markup).not.toContain("Technical Admin Workspace");
    expect(markup).not.toContain('href="/technical-director"');
  });

  it("lets an active Technical Admin access their own submitted application independently", async () => {
    mocks.getTechnicalDirectorWorkspaceAccess.mockResolvedValueOnce({
      kind: "permitted",
      context: {
        userEmail: "td@example.test",
        accountType: "non_member_executive",
        accountStatus: "active",
        appointmentReference: "approved-reference",
        assignedAt: "2026-12-01T00:00:00.000Z",
        parishName: "SS Joachim and Anne Catholic Church, Ijegun",
        permissionCodes: ["executive.role.assign"],
      },
    });
    mocks.getMyMembershipApplicationOverview.mockResolvedValueOnce({
      ...emptyOverview,
      application: {
        id: "application-id",
        reference: "01664c9e-fbdf-4f11-ab15-e033e98994e7",
        status: "submitted",
        submittedAt: "2026-11-12T10:00:00.000Z",
        createdAt: "2026-11-12T09:00:00.000Z",
      },
    });

    const markup = renderToStaticMarkup(await ApplicantPage());

    expect(markup).toContain("My Application");
    expect(markup).toContain("01664c9e-fbdf-4f11-ab15-e033e98994e7");
    expect(markup).toContain("submitted");
    expect(markup).toContain("12 November 2026");
    expect(markup).toContain("Received. The application has not yet been reviewed.");
    expect(markup).toContain("Technical Admin Workspace");
    expect(markup).toContain('href="/technical-director"');
    expect(mocks.getMyMembershipApplicationOverview).toHaveBeenCalledWith();
    expect(mocks.getMyMembershipApplicationOverview.mock.calls[0]).toEqual([]);
  });

  it("fails closed when membership review authorization cannot be checked", async () => {
    mocks.canReadMembershipReviewQueue.mockRejectedValueOnce(
      new Error("authorization unavailable"),
    );

    await expect(ApplicantPage()).rejects.toThrow("authorization unavailable");
  });

  it("keeps the read-only overview available but hides application actions when intake is disabled", async () => {
    mocks.isMembershipApplicationSubmissionAvailable.mockResolvedValueOnce(false);

    const markup = renderToStaticMarkup(await ApplicantPage());

    expect(markup).toContain("Welcome to your applicant portal");
    expect(markup).toContain("Application intake is temporarily unavailable");
    expect(markup).toMatch(
      /<button type="button" class="[^"]*cursor-not-allowed[^"]*" disabled="">Start Membership Application<\/button>/,
    );
    expect(markup).not.toContain('href="/applicant/form"');
    expect(markup).not.toContain("You can begin your membership application now");
    expect(mocks.getMyMembershipApplicationOverview).toHaveBeenCalledWith();
  });

  it("does not pass a client-selected identity to the applicant overview", async () => {
    mocks.getVerifiedApplicant.mockResolvedValueOnce({
      id: "session-owner",
      email: "owner@example.test",
    });
    await ApplicantPage();
    expect(mocks.getMyMembershipApplicationOverview).toHaveBeenCalledWith();
    expect(mocks.getMyMembershipApplicationOverview.mock.calls[0]).toEqual([]);
  });

  it("offers to resume a saved draft", async () => {
    mocks.getMyMembershipApplicationOverview.mockResolvedValueOnce({
      ...emptyOverview,
      draft: {
        id: "draft-id",
        lastActivityAt: "2026-11-16T09:00:00.000Z",
        expiresAt: "2026-12-16T09:00:00.000Z",
        activeStep: 4,
      },
    });
    const markup = renderToStaticMarkup(await ApplicantPage());
    expect(markup).toContain("Welcome back — your application is in progress");
    expect(markup).toContain("Continue application");
    expect(markup).toContain('href="/applicant/form"');
  });

  it("hides draft resume and resubmission actions while intake is disabled", async () => {
    mocks.isMembershipApplicationSubmissionAvailable.mockResolvedValueOnce(false);
    mocks.getMyMembershipApplicationOverview.mockResolvedValueOnce({
      ...emptyOverview,
      draft: {
        id: "draft-id",
        lastActivityAt: "2026-11-16T09:00:00.000Z",
        expiresAt: "2026-12-16T09:00:00.000Z",
        activeStep: 4,
      },
    });

    const draftMarkup = renderToStaticMarkup(await ApplicantPage());
    expect(draftMarkup).toContain("Welcome back — your application is in progress");
    expect(draftMarkup).toContain("Membership application submission is temporarily unavailable");
    expect(draftMarkup).not.toContain("Continue application");
    expect(draftMarkup).not.toContain('href="/applicant/form"');

    mocks.isMembershipApplicationSubmissionAvailable.mockResolvedValueOnce(false);
    mocks.getMyMembershipApplicationOverview.mockResolvedValueOnce({
      ...emptyOverview,
      application: {
        id: "application-id",
        reference: "CYON-TEST-0001",
        status: "rejected",
        submittedAt: "2026-11-16T09:00:00.000Z",
        createdAt: "2026-11-16T09:00:00.000Z",
      },
    });
    const rejectedMarkup = renderToStaticMarkup(await ApplicantPage());
    expect(rejectedMarkup).toContain("Application status: Rejected");
    expect(rejectedMarkup).toContain(
      "Your membership application has been reviewed and was not approved.",
    );
    expect(rejectedMarkup).not.toContain("Register Again");
    expect(rejectedMarkup).not.toContain('href="/applicant/form"');

    mocks.isMembershipApplicationSubmissionAvailable.mockResolvedValueOnce(true);
    mocks.getMyMembershipApplicationOverview.mockResolvedValueOnce({
      ...emptyOverview,
      application: {
        id: "application-id",
        reference: "CYON-TEST-0001",
        status: "rejected",
        submittedAt: "2026-11-16T09:00:00.000Z",
        createdAt: "2026-11-16T09:00:00.000Z",
      },
    });
    const reRegistrationMarkup = renderToStaticMarkup(await ApplicantPage());
    expect(reRegistrationMarkup).toContain("Register Again");
    expect(reRegistrationMarkup).toContain('href="/applicant/form"');
  });

  it.each(["submitted", "under_review", "on_hold", "approved", "rejected", "withdrawn", "closed"])(
    "shows the actual %s application status and lifecycle text",
    async (status) => {
      mocks.getMyMembershipApplicationOverview.mockResolvedValueOnce({
        ...emptyOverview,
        application: {
          id: "application-id",
          reference: "CYON-TEST-0001",
          status,
          submittedAt: "2026-11-16T09:00:00.000Z",
          createdAt: "2026-11-16T09:00:00.000Z",
        },
      });
      const markup = renderToStaticMarkup(await ApplicantPage());
      expect(markup).toContain(status.replaceAll("_", " "));
      expect(markup).toContain("CYON-TEST-0001");
      if (status === "submitted") {
        expect(markup).toContain("Received. The application has not yet been reviewed.");
      }
      if (status === "approved") {
        expect(markup).toContain("My Application");
        expect(markup).toContain("Application status: Approved");
        expect(markup).toContain("Date submitted");
        expect(markup).toContain("16 November 2026");
        expect(markup).toContain("Your membership application has been approved. Congratulations!");
        expect(markup).toContain(
          "Please note that membership approval and access to a CYON Connect system account are separate processes. Approval confirms your membership application; access to the CYON Connect platform is managed independently.",
        );
        expect(markup).not.toContain('<dt class="text-slate-500">Status</dt>');
        expect(markup).not.toContain("handled separately from the membership decision");
      }
      expect(markup.includes("Withdraw Application")).toBe(
        status === "submitted" || status === "under_review",
      );
      expect(markup).not.toContain("temporarily unavailable");
    },
  );

  it("preserves a real application-service failure instead of showing an empty state", async () => {
    mocks.getMyMembershipApplicationOverview.mockRejectedValueOnce(
      new Error("database unavailable"),
    );
    const markup = renderToStaticMarkup(await ApplicantPage());
    expect(markup).toContain("Application information is temporarily unavailable");
    expect(markup).not.toContain("Complete membership application");
  });

  it("keeps an unavailable application configuration distinct from an empty application", async () => {
    mocks.isMembershipApplicationOverviewAvailable.mockResolvedValueOnce(false);
    const markup = renderToStaticMarkup(await ApplicantPage());
    expect(markup).toContain("Application information is temporarily unavailable");
    expect(mocks.getMyMembershipApplicationOverview).not.toHaveBeenCalled();
  });

  it("confirms email verification and directs applicants to sign in before continuing", () => {
    const markup = renderToStaticMarkup(createElement(ApplicantRegistrationConfirmedPage));
    const headerStart = markup.indexOf("<header");
    const cardStart = markup.indexOf("<section");
    const cardEnd = markup.indexOf("</section>", cardStart);
    const footerStart = markup.indexOf("<footer");
    const cardMarkup = markup.slice(cardStart, cardEnd);

    expect(headerStart).toBeGreaterThanOrEqual(0);
    expect(headerStart).toBeLessThan(cardStart);
    expect(cardEnd).toBeGreaterThan(cardStart);
    expect(footerStart).toBeGreaterThan(cardEnd);
    expect(markup.match(/alt="SS Joachim and Anne Parish emblem"/g)).toHaveLength(1);
    expect(markup.match(/alt="Catholic Youth Organization of Nigeria logo"/g)).toHaveLength(1);
    expect(cardMarkup).not.toContain("SS Joachim and Anne Parish emblem");
    expect(cardMarkup).not.toContain("Catholic Youth Organization of Nigeria logo");
    expect(markup).toContain("Applicant membership portal");
    expect(markup).toContain("Email Verified Successfully!");
    expect(markup).toContain(
      "Your email address has been successfully verified. Your CYON Connect applicant account is now ready.",
    );
    expect(markup).toContain("You can now sign in to access your applicant dashboard");
    expect(markup).toContain('href="/applicant/sign-in"');
    expect(markup).toContain("Sign In to Continue");
    expect(markup).toContain("Sign in using the email address and password you registered with.");
    expect(markup).toContain("Your membership application is not complete until you submit it.");
    expect(markup).toContain("Email verification does not constitute membership approval.");
    expect(cardMarkup).not.toContain('href="/applicant"');
  });
});
