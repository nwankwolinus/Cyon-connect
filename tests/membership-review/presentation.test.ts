"// @vitest-environment jsdom"

import * as React from "react";
import type { ReactNode } from "react";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    readonly href: string;
    readonly children: ReactNode;
    readonly className?: string;
  }) => React.createElement("a", { href, className }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

import { ReviewDecisionPanel } from "@/modules/membership-review/presentation/review-decision-panel";
import { ReviewApplicationDetailView } from "@/modules/membership-review/presentation/review-application-detail";
import { ReviewQueue } from "@/modules/membership-review/presentation/review-queue";

const reference = "00000000-0000-4000-8000-000000000001";

function decisionPanel() {
  return React.createElement(ReviewDecisionPanel, {
    detail: {
      applicationReference: reference,
      status: "submitted",
      screeningOutcome: "not_duplicate",
    },
    applicantName: "Synthetic Applicant",
    age: 28,
    eligibilityStatus: "verified",
    supplementError: false,
    canApprove: true,
    canReject: true,
    guidanceConsentRequired: false,
    consentStatus: null,
    consentEvidence: null,
  });
}

function decisionButton(name: string): HTMLButtonElement {
  const element = screen.getByRole("button", { name });
  if (!(element instanceof HTMLButtonElement)) throw new Error(`button not found: ${name}`);
  return element;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
});

describe("membership review presentation", () => {
  it("renders a labelled queue with readable status and a public-reference link", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReviewQueue, {
        initialPage: {
          items: [
            {
              applicationReference: reference,
              submittedAt: "2026-11-12T19:57:08.047Z",
              status: "submitted",
              applicantName: "Synthetic Applicant",
              screeningOutcome: null,
              isResubmission: false,
              consentGate: null,
            },
          ],
          nextCursor: null,
        },
      }),
    );

    expect(markup).toContain("Membership Application Queue");
    expect(markup).toContain('href="/applicant"');
    expect(markup).toContain("Back to Applicant Portal");
    expect(markup).toContain('aria-label="Review queue pages"');
    expect(markup).toContain("Search by applicant name or application reference");
    expect(markup).toContain("Status: Submitted");
    expect(markup).toContain(`/membership-review/${reference}`);
    expect(markup).not.toContain("date of birth");
  });

  it("opens the rejection workflow directly on its existing application decision action", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReviewQueue, {
        initialPage: {
          items: [
            {
              applicationReference: reference,
              submittedAt: "2026-11-12T19:57:08.047Z",
              status: "submitted",
              applicantName: "Synthetic Applicant",
              screeningOutcome: null,
              isResubmission: false,
              consentGate: null,
            },
          ],
          nextCursor: null,
        },
        workflow: "reject",
        fromTechnicalAdmin: true,
      }),
    );

    expect(markup).toContain("Membership rejection workflow");
    expect(markup).toContain("required rejection reason");
    expect(markup).toContain(`/membership-review/${reference}?action=reject`);
    expect(markup).toContain("Return to Technical Admin Governance");
  });

  it("renders required, bounded decision rationale and safe approval guidance", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReviewDecisionPanel, {
        detail: {
          applicationReference: reference,
          status: "submitted",
          screeningOutcome: null,
        },
        applicantName: "Synthetic Applicant",
        age: 28,
        eligibilityStatus: "verified",
        supplementError: false,
        canApprove: true,
        canReject: true,
        guidanceConsentRequired: false,
        consentStatus: null,
        consentEvidence: null,
      }),
    );

    expect(markup).toContain("Decision rationale / rejection reason");
    expect(markup).toContain('maxLength="2000"');
    expect(markup).toContain("Screening rationale");
    expect(markup).toContain("Approve Application");
    expect(markup).toContain("Reject Application");
    expect(markup).not.toContain("Save screening");
    expect(markup).toContain("Age on today&#x27;s parish date");
    expect(markup).not.toContain("1998-06-15");
  });

  it("keeps approval disabled for missing DOB while allowing the separate rejection action", () => {
    render(
      React.cloneElement(decisionPanel(), {
        age: null,
        eligibilityStatus: "missing_dob",
      }),
    );
    fireEvent.change(screen.getByLabelText(/^Decision rationale \/ rejection reason/), {
      target: { value: "Synthetic rejection rationale" },
    });

    expect(decisionButton("Approve Application").disabled).toBe(true);
    expect(decisionButton("Reject Application").disabled).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(
      "Date of birth is not recorded for this application.",
    );
  });

  it("shows loading only on Reject, disables both actions, and submits once", async () => {
    const request = deferred<Response>();
    const confirm = vi.fn(() => true);
    const fetchMock = vi.fn(() => request.promise);
    vi.spyOn(window, "confirm").mockImplementation(confirm);
    vi.stubGlobal("fetch", fetchMock);
    render(decisionPanel());
    fireEvent.change(screen.getByLabelText(/^Screening rationale/), {
      target: { value: "Synthetic screening rationale" },
    });
    fireEvent.change(screen.getByLabelText(/^Decision rationale \/ rejection reason/), {
      target: { value: "Synthetic rejection rationale" },
    });
    const rejectButton = decisionButton("Reject Application");
    fireEvent.click(rejectButton);

    await screen.findByRole("button", { name: "Submitting…" });
    expect(decisionButton("Submitting…").disabled).toBe(true);
    expect(decisionButton("Approve Application").disabled).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();

    fireEvent.click(rejectButton);
    expect(confirm).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();

    await act(async () => {
      request.resolve({
        ok: true,
        json: async () => ({ message: "Membership decision recorded." }),
      } as Response);
      await request.promise;
    });

    await waitFor(() => {
      expect(decisionButton("Reject Application").disabled).toBe(false);
    });
    expect(decisionButton("Approve Application").disabled).toBe(false);
    expect(screen.getByText("Membership decision recorded.")).toBeTruthy();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("shows loading only on Approve and clears both labels after a failed request", async () => {
    const request = deferred<Response>();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(() => request.promise));
    render(decisionPanel());
    fireEvent.change(screen.getByLabelText(/^Screening rationale/), {
      target: { value: "Synthetic screening rationale" },
    });
    fireEvent.change(screen.getByLabelText(/^Decision rationale \/ rejection reason/), {
      target: { value: "Synthetic approval rationale" },
    });
    fireEvent.click(decisionButton("Approve Application"));

    await screen.findByRole("button", { name: "Submitting…" });
    expect(decisionButton("Submitting…").disabled).toBe(true);
    expect(decisionButton("Reject Application").disabled).toBe(true);

    await act(async () => {
      request.resolve({
        ok: false,
        json: async () => ({ message: "Decision could not be completed." }),
      } as Response);
      await request.promise;
    });

    await waitFor(() => {
      expect(decisionButton("Approve Application").disabled).toBe(false);
    });
    expect(decisionButton("Reject Application").disabled).toBe(false);
    expect(screen.getByText("Decision could not be completed.")).toBeTruthy();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("clears the active decision label when the request fails at the network", async () => {
    const request = deferred<Response>();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(() => request.promise));
    render(decisionPanel());
    fireEvent.change(screen.getByLabelText(/^Decision rationale \/ rejection reason/), {
      target: { value: "Synthetic rejection rationale" },
    });
    fireEvent.click(decisionButton("Reject Application"));
    await screen.findByRole("button", { name: "Submitting…" });

    await act(async () => {
      request.reject(new Error("synthetic network failure"));
      await request.promise.catch(() => undefined);
    });

    await waitFor(() => {
      expect(decisionButton("Reject Application").disabled).toBe(false);
    });
    expect(decisionButton("Approve Application").disabled).toBe(true);
    expect(
      screen.getByText("The response was not received. Retry without changing the submitted values."),
    ).toBeTruthy();
  });

  it("keeps the approved member resolution selected and requires a member search for matches", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReviewDecisionPanel, {
        detail: {
          applicationReference: reference,
          status: "submitted",
          screeningOutcome: "confirmed_duplicate",
        },
        applicantName: "Synthetic Applicant",
        age: 28,
        eligibilityStatus: "verified",
        supplementError: false,
        canApprove: true,
        canReject: true,
        guidanceConsentRequired: false,
        consentStatus: null,
        consentEvidence: null,
      }),
    );

    expect(markup).toContain("Search approved parish member records");
    expect(markup).toContain("Search parish members");
    expect(markup).not.toContain("Existing member ID");
  });

  it("does not render safeguarding details without the dedicated permission", () => {
    const detail = {
      applicationReference: reference,
      status: "submitted" as const,
      submittedAt: "2026-11-12T19:57:08.047Z",
      screeningOutcome: null,
      isResubmission: false,
      resubmittedFromReference: null,
      consentGate: null,
      applicant: {
        identity: { firstName: "Synthetic", middleName: null, surname: "Applicant" },
        contact: { verifiedEmail: null, primaryPhone: null },
        parishHistory: {
          currentlyBelongsElsewhere: false,
          currentParish: null,
          previouslyBelongedElsewhere: false,
          previousParish: null,
          journey: "first_time" as const,
        },
        occupation: { status: null, description: null },
        societies: [],
      },
    };
    const supplement = {
      emergencyContact: {
        fullName: "Protected Contact",
        relationship: "Guardian",
        primaryPhone: "+10000000000",
        alternativePhone: null,
        purposeAcknowledged: true,
      },
      school: "Protected School",
      photoAvailable: false,
      safeguardingAvailable: false,
      guidanceConsentRequired: false,
      consentStatus: null,
      consentEvidence: null,
    };

    const restricted = renderToStaticMarkup(
      React.createElement(ReviewApplicationDetailView, {
        detail,
        supplement,
        age: null,
        canApprove: false,
        canReject: false,
      }),
    );
    expect(restricted).not.toContain("Protected Contact");
    expect(restricted).not.toContain("Protected School");
    expect(restricted).toContain("Safeguarding information is restricted");

    const authorized = renderToStaticMarkup(
      React.createElement(ReviewApplicationDetailView, {
        detail,
        supplement: { ...supplement, safeguardingAvailable: true },
        age: null,
        canApprove: false,
        canReject: false,
      }),
    );
    expect(authorized).toContain("Protected Contact");
    expect(authorized).toContain("Protected School");
  });
});
