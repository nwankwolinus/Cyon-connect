import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hasTrustedAppOrigin: vi.fn(() => true),
  services: {
    listTargets: vi.fn(),
    assignRole: vi.fn(),
    revokeRole: vi.fn(),
    grantPermission: vi.fn(),
    revokePermission: vi.fn(),
    readConsentEvidence: vi.fn(),
    readSafeguarding: vi.fn(),
    readAudit: vi.fn(),
    getContingencyStatus: vi.fn(),
  },
}));

vi.mock("@/infrastructure/config/public", () => ({
  hasTrustedAppOrigin: mocks.hasTrustedAppOrigin,
}));
vi.mock("@/modules/td-workspace/composition", () => ({
  createTechnicalDirectorGovernanceServiceRoot: () => mocks.services,
}));

import { GET as getTargets } from "@/app/api/technical-director/governance/targets/route";
import {
  POST as postRole,
  DELETE as deleteRole,
} from "@/app/api/technical-director/governance/roles/route";
import {
  POST as postPermission,
  DELETE as deletePermission,
} from "@/app/api/technical-director/governance/permissions/route";
import { GET as getProtected } from "@/app/api/technical-director/governance/protected/route";
import { GET as getAudit } from "@/app/api/technical-director/governance/audit/route";
import { GET as getContingency } from "@/app/api/technical-director/governance/contingency/route";

const accountId = "5cb21e18-b2db-4729-a981-d080b52f936c";
const appointmentId = "11111111-1111-4111-8111-111111111111";
const applicationId = "22222222-2222-4222-8222-222222222222";

function request(path: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe("Technical Admin governance routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasTrustedAppOrigin.mockReturnValue(true);
  });

  it("returns target, protected, audit, and contingency projections", async () => {
    mocks.services.listTargets.mockResolvedValueOnce({ kind: "permitted", value: [] });
    expect((await getTargets(request("/api/technical-director/governance/targets"))).status).toBe(
      200,
    );

    mocks.services.readConsentEvidence.mockResolvedValueOnce({ kind: "permitted", value: [] });
    expect(
      (
        await getProtected(
          request(
            `/api/technical-director/governance/protected?kind=consent&applicationId=${applicationId}`,
          ),
        )
      ).status,
    ).toBe(200);

    mocks.services.readSafeguarding.mockResolvedValueOnce({ kind: "permitted", value: [] });
    expect(
      (
        await getProtected(
          request(
            `/api/technical-director/governance/protected?kind=safeguarding&applicationId=${applicationId}`,
          ),
        )
      ).status,
    ).toBe(200);

    mocks.services.readAudit.mockResolvedValueOnce({ kind: "permitted", value: [] });
    expect(
      (await getAudit(request("/api/technical-director/governance/audit?limit=10"))).status,
    ).toBe(200);

    mocks.services.getContingencyStatus.mockResolvedValueOnce({ kind: "permitted", value: [] });
    expect((await getContingency()).status).toBe(200);
  });

  it("routes role and permission mutations through the established service", async () => {
    mocks.services.assignRole.mockResolvedValueOnce({ kind: "permitted", value: appointmentId });
    const assign = await postRole(
      request("/api/technical-director/governance/roles", "POST", {
        accountId,
        positionCode: "vice_president",
        appointmentReference: "approved-appointment",
      }),
    );
    expect(assign.status).toBe(201);

    mocks.services.revokeRole.mockResolvedValueOnce({ kind: "permitted", value: undefined });
    expect(
      (
        await deleteRole(
          request("/api/technical-director/governance/roles", "DELETE", {
            appointmentId,
            reasonReference: "approved-revocation",
          }),
        )
      ).status,
    ).toBe(200);

    mocks.services.grantPermission.mockResolvedValueOnce({ kind: "permitted", value: "grant-id" });
    expect(
      (
        await postPermission(
          request("/api/technical-director/governance/permissions", "POST", {
            accountId,
            permissionCode: "membership_application.guidance_consent.evidence.read",
            grantReference: "approved-grant",
          }),
        )
      ).status,
    ).toBe(201);

    mocks.services.grantPermission.mockResolvedValueOnce({ kind: "permitted", value: "grant-id" });
    const attendanceGrant = await postPermission(
      request("/api/technical-director/governance/permissions", "POST", {
        accountId,
        permissionCode: "attendance.manage",
        grantReference: "approved-attendance-grant",
      }),
    );
    expect(attendanceGrant.status).toBe(201);
    expect(mocks.services.grantPermission).toHaveBeenLastCalledWith(
      expect.objectContaining({
        accountId,
        permissionCode: "attendance.manage",
        grantReference: "approved-attendance-grant",
      }),
    );

    mocks.services.revokePermission.mockResolvedValueOnce({ kind: "permitted", value: undefined });
    expect(
      (
        await deletePermission(
          request("/api/technical-director/governance/permissions", "DELETE", {
            grantId: "33333333-3333-4333-8333-333333333333",
            reasonReference: "approved-revocation",
          }),
        )
      ).status,
    ).toBe(200);
  });

  it("fails closed for untrusted mutations and denied service outcomes", async () => {
    mocks.hasTrustedAppOrigin.mockReturnValue(false);
    const forbidden = await postRole(
      request("/api/technical-director/governance/roles", "POST", {
        accountId,
        positionCode: "secretary",
        appointmentReference: "approved-appointment",
      }),
    );
    expect(forbidden.status).toBe(403);
    expect(mocks.services.assignRole).not.toHaveBeenCalled();

    mocks.hasTrustedAppOrigin.mockReturnValue(true);
    mocks.services.grantPermission.mockResolvedValueOnce({ kind: "denied" });
    const denied = await postPermission(
      request("/api/technical-director/governance/permissions", "POST", {
        accountId,
        permissionCode: "membership_application.safeguarding.read",
        grantReference: "approved-grant",
      }),
    );
    expect(denied.status).toBe(403);
  });
});
