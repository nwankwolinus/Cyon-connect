import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMembershipReviewQueue: vi.fn(),
  getTechnicalDirectorWorkspaceAccess: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    readonly href: string;
    readonly children: React.ReactNode;
    readonly className?: string;
  }) => React.createElement("a", { href, className }, children),
}));
vi.mock("@/components/branding/parish-cyon-brand", () => ({
  ParishCyonBrand: () => React.createElement("div", null, "CYON Connect Brand"),
}));
vi.mock("@/modules/applicant-auth/presentation/sign-out-button", () => ({
  ApplicantSignOutButton: () => React.createElement("button", { type: "button" }, "Sign out"),
}));
vi.mock("@/modules/membership-review/composition", () => ({
  getMembershipReviewQueue: mocks.getMembershipReviewQueue,
}));
vi.mock("@/modules/td-workspace/composition", () => ({
  getTechnicalDirectorWorkspaceAccess: mocks.getTechnicalDirectorWorkspaceAccess,
}));

import MembershipReviewQueuePage from "@/app/membership-review/page";

beforeEach(() => {
  mocks.getMembershipReviewQueue.mockResolvedValue({
    kind: "permitted",
    value: { items: [], nextCursor: null },
  });
  mocks.getTechnicalDirectorWorkspaceAccess.mockResolvedValue({
    kind: "not_technical_director",
  });
});

afterEach(() => vi.resetAllMocks());

describe("membership review queue page navigation", () => {
  it("renders a persistent header and returns a non-TD parish reviewer to the Applicant Portal without exposing TD links", async () => {
    const markup = renderToStaticMarkup(
      await MembershipReviewQueuePage({
        searchParams: Promise.resolve({}),
      }),
    );

    expect(markup).toContain("CYON Connect Brand");
    expect(markup).toContain('aria-label="Membership review navigation"');
    expect(markup).toContain("Membership Application Queue");
    expect(markup).toContain("Back to Applicant Portal");
    expect(markup).toContain('href="/applicant"');
    expect(markup).toContain("Sign out");
    expect(markup).not.toContain('href="/technical-director"');
    expect(markup).not.toContain('href="/technical-director/governance"');
  });

  it("ignores ?from=technical-admin when the user is not an active Technical Admin", async () => {
    const markup = renderToStaticMarkup(
      await MembershipReviewQueuePage({
        searchParams: Promise.resolve({ from: "technical-admin" }),
      }),
    );

    expect(markup).toContain("Back to Applicant Portal");
    expect(markup).not.toContain('href="/technical-director"');
    expect(markup).not.toContain('href="/technical-director/governance"');
  });

  it("returns an active Technical Admin visiting directly to the Technical Admin Workspace", async () => {
    mocks.getTechnicalDirectorWorkspaceAccess.mockResolvedValueOnce({
      kind: "permitted",
      context: { permissionCodes: ["membership_application.queue.read"] },
    });

    const markup = renderToStaticMarkup(
      await MembershipReviewQueuePage({
        searchParams: Promise.resolve({}),
      }),
    );

    expect(markup).toContain("Membership Application Queue");
    expect(markup).toContain("Back to Technical Admin Workspace");
    expect(markup).toContain('href="/technical-director"');
    expect(markup).toContain('href="/applicant"');
    expect(markup).toContain("Sign out");
  });

  it("returns an active Technical Admin arriving from governance to Technical Admin Governance", async () => {
    mocks.getTechnicalDirectorWorkspaceAccess.mockResolvedValueOnce({
      kind: "permitted",
      context: { permissionCodes: ["membership_application.queue.read"] },
    });

    const markup = renderToStaticMarkup(
      await MembershipReviewQueuePage({
        searchParams: Promise.resolve({ from: "technical-admin", workflow: "approve" }),
      }),
    );

    expect(markup).toContain("Return to Technical Admin Governance");
    expect(markup).toContain('href="/technical-director/governance"');
    expect(markup).toContain('href="/technical-director"');
  });

  it("preserves the access unavailable gate when queue access is denied", async () => {
    mocks.getMembershipReviewQueue.mockResolvedValueOnce({ kind: "denied" });

    const markup = renderToStaticMarkup(
      await MembershipReviewQueuePage({
        searchParams: Promise.resolve({}),
      }),
    );

    expect(markup).toContain("Review access unavailable");
    expect(markup).not.toContain("Membership Application Queue");
  });
});
