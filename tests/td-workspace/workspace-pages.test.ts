import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAccess: vi.fn(),
  canReadMembershipReviewQueue: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/modules/td-workspace/composition", async () => {
  const access = await vi.importActual<
    typeof import("@/modules/td-workspace/application/workspace-access")
  >("@/modules/td-workspace/application/workspace-access");
  return {
    getTechnicalDirectorWorkspaceAccess: mocks.getAccess,
    postLoginDestination: access.postLoginDestination,
  };
});
vi.mock("@/modules/membership-review/composition", () => ({
  canReadMembershipReviewQueue: mocks.canReadMembershipReviewQueue,
}));
vi.mock("@/modules/applicant-auth/presentation/sign-out-button", () => ({
  ApplicantSignOutButton: () => createElement("button", { type: "button" }, "Sign out"),
}));

import PostLoginPage from "@/app/auth/continue/page";
import TechnicalDirectorWorkspacePage from "@/app/technical-director/page";
import { TechnicalDirectorWorkspace } from "@/components/technical-director/technical-director-workspace";
import type { TechnicalDirectorWorkspaceContext } from "@/modules/td-workspace/application/workspace-access";
import { technicalDirectorCapabilityDestination } from "@/modules/td-workspace/presentation/workflow-routes";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";

const context: TechnicalDirectorWorkspaceContext = {
  userEmail: "td@example.test",
  accountType: "non_member_executive",
  accountStatus: "active",
  appointmentReference: "approved-appointment-reference",
  assignedAt: "2026-12-01T00:00:00.000Z",
  parishName: "SS Joachim and Anne Catholic Church, Ijegun",
  permissionCodes: [...TD_PERMISSION_CEILING],
};

beforeEach(() => {
  mocks.canReadMembershipReviewQueue.mockResolvedValue(false);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("Technical Admin workspace routing and access", () => {
  it("routes an authorized Technical Admin after sign-in to the workspace", async () => {
    mocks.getAccess.mockResolvedValue({ kind: "permitted", context });
    await expect(PostLoginPage()).rejects.toThrow("redirect:/technical-director");
  });

  it("preserves applicant/member/executive routing for other users and sign-in for unauthenticated users", async () => {
    mocks.getAccess.mockResolvedValueOnce({ kind: "not_technical_director" });
    await expect(PostLoginPage()).rejects.toThrow("redirect:/applicant");

    mocks.getAccess.mockResolvedValueOnce({ kind: "unauthenticated" });
    await expect(PostLoginPage()).rejects.toThrow("redirect:/applicant/sign-in");
  });

  it("renders a fail-closed retryable screen on post-login when verification is unavailable", async () => {
    mocks.getAccess.mockResolvedValueOnce({ kind: "unavailable" });
    const markup = renderToStaticMarkup(await PostLoginPage());

    expect(markup).toContain("Workspace verification unavailable");
    expect(markup).toContain('href="/auth/continue"');
    expect(markup).toContain('href="/applicant"');
    expect(markup).not.toContain('href="/technical-director"');
  });

  it("fails closed on direct workspace navigation without a valid TD appointment", async () => {
    mocks.getAccess.mockResolvedValueOnce({ kind: "not_technical_director" });
    await expect(TechnicalDirectorWorkspacePage()).rejects.toThrow("redirect:/applicant");

    mocks.getAccess.mockResolvedValueOnce({ kind: "unauthenticated" });
    await expect(TechnicalDirectorWorkspacePage()).rejects.toThrow("redirect:/applicant/sign-in");

    mocks.getAccess.mockResolvedValueOnce({ kind: "unavailable" });
    const unavailableMarkup = renderToStaticMarkup(await TechnicalDirectorWorkspacePage());
    expect(unavailableMarkup).toContain("Workspace verification unavailable");
    expect(unavailableMarkup).not.toContain("Authorized parish capabilities");
  });

  it("renders the Technical Admin workspace for an authorized caller without exposing internal DB IDs", async () => {
    mocks.getAccess.mockResolvedValueOnce({ kind: "permitted", context });
    const markup = renderToStaticMarkup(await TechnicalDirectorWorkspacePage());

    expect(markup).toContain("CYON CONNECT");
    expect(markup).toContain("Technical Admin Workspace");
    expect(markup).toContain("Technical Admin");
    expect(markup).toContain(context.parishName);
    expect(markup).toContain(context.userEmail);
    expect(markup).toContain("Non-member executive account");
    expect(markup).toContain(context.appointmentReference);
    expect(markup).toContain("Active");
    expect(markup).toContain("Available · Open");
    expect(markup).not.toContain("Workflow pending");
    expect(markup).toContain('href="/applicant"');
    expect(markup).not.toContain('href="/membership-review"');
    expect(markup).not.toContain("2e34b5a5-2db4-4fe5-9c57-eafd4ef976a4");
    expect(markup).not.toContain("3f1937e0-5f82-44d9-b919-7189649763b2");
  });

  it("shows membership review navigation only when independently authorized on the server", async () => {
    mocks.getAccess.mockResolvedValueOnce({ kind: "permitted", context });
    mocks.canReadMembershipReviewQueue.mockResolvedValueOnce(true);

    const markup = renderToStaticMarkup(await TechnicalDirectorWorkspacePage());
    expect(markup).toContain('href="/membership-review"');
  });

  it("renders only actually granted capabilities and handles an empty grant set honestly", () => {
    const partialMarkup = renderToStaticMarkup(
      createElement(TechnicalDirectorWorkspace, {
        context: {
          ...context,
          permissionCodes: ["executive.role.assign", "membership_review_security_audit.read"],
        },
      }),
    );
    expect(partialMarkup).toContain("executive.role.assign");
    expect(partialMarkup).toContain("membership_review_security_audit.read");
    expect(partialMarkup).toContain('href="/technical-director/governance/assign-executive-role"');
    expect(partialMarkup).toContain(
      'href="/technical-director/governance/membership-review-security-audit"',
    );
    expect(partialMarkup).not.toContain("executive.contingency.activate");
    expect(partialMarkup).not.toContain('href="/membership-review"');

    const emptyMarkup = renderToStaticMarkup(
      createElement(TechnicalDirectorWorkspace, {
        context: {
          ...context,
          permissionCodes: [],
        },
      }),
    );
    expect(emptyMarkup).toContain("No active Technical Admin permission grants");
  });

  it("routes every capability card to its own workflow or action destination", () => {
    const markup = renderToStaticMarkup(createElement(TechnicalDirectorWorkspace, { context }));
    const destinations = TD_PERMISSION_CEILING.map((code) =>
      technicalDirectorCapabilityDestination(code),
    );
    expect(new Set(destinations).size).toBe(TD_PERMISSION_CEILING.length);
    for (const destination of destinations) {
      expect(markup).toContain(`href="${destination.replaceAll("&", "&amp;")}"`);
    }

    expect(technicalDirectorCapabilityDestination("executive.contingency.activate")).toBe(
      "/technical-director/governance/contingency",
    );
    expect(technicalDirectorCapabilityDestination("executive.permission.grant")).toBe(
      "/technical-director/governance/grant-executive-permission",
    );
    expect(technicalDirectorCapabilityDestination("executive.permission.revoke")).toBe(
      "/technical-director/governance/revoke-executive-permission",
    );
    expect(technicalDirectorCapabilityDestination("executive.role.assign")).toBe(
      "/technical-director/governance/assign-executive-role",
    );
    expect(technicalDirectorCapabilityDestination("executive.role.revoke")).toBe(
      "/technical-director/governance/revoke-executive-role",
    );
    expect(technicalDirectorCapabilityDestination("membership_application.queue.read")).toBe(
      "/membership-review?workflow=queue&from=technical-admin",
    );
    expect(technicalDirectorCapabilityDestination("membership_application.reject")).toBe(
      "/membership-review?workflow=reject&from=technical-admin",
    );
  });

  it("does not label a membership decision workflow available when its review prerequisites are absent", () => {
    const markup = renderToStaticMarkup(
      createElement(TechnicalDirectorWorkspace, {
        context: {
          ...context,
          permissionCodes: ["membership_application.reject"],
        },
      }),
    );

    expect(markup).toContain("Authorisation required · Review");
    expect(markup).toContain(
      "Also requires: membership_application.queue.read, membership_application.details.read",
    );
    expect(markup).not.toContain("Available · Open");
  });
});
