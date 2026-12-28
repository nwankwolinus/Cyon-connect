import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";

const mocks = vi.hoisted(() => ({
  getAccess: vi.fn(),
  services: {
    listTargets: vi.fn(),
    readAudit: vi.fn(),
    getContingencyStatus: vi.fn(),
  },
  redirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
}));
vi.mock("@/modules/td-workspace/composition", () => ({
  getTechnicalDirectorWorkspaceAccess: mocks.getAccess,
  createTechnicalDirectorGovernanceServiceRoot: () => mocks.services,
}));

import TechnicalDirectorGovernanceWorkflowPage from "@/app/technical-director/governance/[workflow]/page";

const context = {
  userEmail: "admin@example.test",
  accountType: "non_member_executive" as const,
  accountStatus: "active" as const,
  appointmentReference: "synthetic-appointment",
  assignedAt: "2026-12-01T00:00:00.000Z",
  parishName: "Synthetic Parish",
  permissionCodes: [...TD_PERMISSION_CEILING],
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("Technical Admin workflow portal routes", () => {
  it("fails closed when a user opens a protected portal URL without its exact permission", async () => {
    mocks.getAccess.mockResolvedValue({
      kind: "permitted",
      context: { ...context, permissionCodes: ["executive.role.assign"] },
    });

    const markup = renderToStaticMarkup(
      await TechnicalDirectorGovernanceWorkflowPage({
        params: Promise.resolve({ workflow: "safeguarding" }),
      }),
    );

    expect(markup).toContain("Safeguarding information");
    expect(markup).toContain("does not have the permission required");
    expect(markup).not.toContain("Application UUID");
    expect(mocks.services.listTargets).not.toHaveBeenCalled();
    expect(mocks.services.getContingencyStatus).not.toHaveBeenCalled();
  });

  it("renders the requested role-assignment workflow and its return navigation", async () => {
    mocks.getAccess.mockResolvedValue({
      kind: "permitted",
      context: { ...context, permissionCodes: ["executive.role.assign"] },
    });
    mocks.services.listTargets.mockResolvedValue({ kind: "permitted", value: [] });

    const markup = renderToStaticMarkup(
      await TechnicalDirectorGovernanceWorkflowPage({
        params: Promise.resolve({ workflow: "assign-executive-role" }),
      }),
    );

    expect(markup).toContain("Executive role assignment");
    expect(markup).toContain("Assign role");
    expect(markup).not.toContain("Grant permission");
    expect(markup).not.toContain("Protected information");
    expect(markup).toContain('href="/technical-director/governance"');
    expect(markup).toContain("No eligible parish accounts");
    expect(mocks.services.listTargets).toHaveBeenCalledOnce();
  });

  it("keeps contingency authority explicitly server-controlled on its dedicated destination", async () => {
    mocks.getAccess.mockResolvedValue({
      kind: "permitted",
      context: {
        ...context,
        permissionCodes: ["executive.contingency.activate"],
      },
    });
    mocks.services.getContingencyStatus.mockResolvedValue({ kind: "permitted", value: [] });

    const markup = renderToStaticMarkup(
      await TechnicalDirectorGovernanceWorkflowPage({
        params: Promise.resolve({ workflow: "contingency" }),
      }),
    );

    expect(markup).toContain("Contingency authority activation");
    expect(markup).toContain("Activation remains server-controlled");
    expect(markup).toContain("No active contingency authority");
    expect(markup).not.toContain("Confirm activation");
    expect(mocks.services.getContingencyStatus).toHaveBeenCalledOnce();
  });

  it("redirects unauthenticated direct portal requests to sign-in", async () => {
    mocks.getAccess.mockResolvedValue({ kind: "unauthenticated" });

    await expect(
      TechnicalDirectorGovernanceWorkflowPage({
        params: Promise.resolve({ workflow: "membership-review-security-audit" }),
      }),
    ).rejects.toThrow("redirect:/applicant/sign-in");
  });

  it("returns not-found for unknown portal paths", async () => {
    await expect(
      TechnicalDirectorGovernanceWorkflowPage({
        params: Promise.resolve({ workflow: "unknown-action" }),
      }),
    ).rejects.toThrow("not-found");
    expect(mocks.getAccess).not.toHaveBeenCalled();
  });
});
