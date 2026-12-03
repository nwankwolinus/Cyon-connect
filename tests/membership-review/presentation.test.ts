import * as React from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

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
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.stubGlobal("React", React);

import { ReviewDecisionPanel } from "@/modules/membership-review/presentation/review-decision-panel";
import { ReviewQueue } from "@/modules/membership-review/presentation/review-queue";

const reference = "00000000-0000-4000-8000-000000000001";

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

    expect(markup).toContain('aria-label="Review queue pages"');
    expect(markup).toContain("Search by applicant name or application reference");
    expect(markup).toContain("Status: Submitted");
    expect(markup).toContain(`/membership-review/${reference}`);
    expect(markup).not.toContain("date of birth");
  });

  it("renders required, bounded decision rationale and safe approval guidance", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReviewDecisionPanel, {
        detail: {
          applicationReference: reference,
          status: "submitted",
          screeningOutcome: null,
          consentGate: null,
        },
      }),
    );

    expect(markup).toContain("Rejection reason");
    expect(markup).toContain('maxLength="2000"');
    expect(markup).toContain("Required; up to 2,000 characters.");
    expect(markup).not.toContain("DOB");
    expect(markup).not.toContain("consent evidence");
  });
});
