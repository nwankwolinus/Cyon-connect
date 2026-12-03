import { describe, expect, it, vi } from "vitest";
import { createIdentityAccessGate } from "@/modules/identity/application/evaluate-access";
import { createGetApplicationIdentityContext } from "@/modules/identity/application/get-application-identity-context";
import type {
  ApplicationIdentityLookup,
  ExecutiveAuthorityLookup,
} from "@/modules/identity/application/ports";

const authUserId = "00000000-0000-4000-8000-000000000001";
const accountId = "00000000-0000-4000-8000-000000000002";
const memberId = "00000000-0000-4000-8000-000000000003";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const otherParishId = "00000000-0000-4000-8000-000000000099";
const appointmentId = "00000000-0000-4000-8000-000000000004";

function setup(opts?: {
  currentUserId?: string | null;
  identityLookup?: ApplicationIdentityLookup;
  authorityLookup?: ExecutiveAuthorityLookup;
}) {
  const identityLookup: ApplicationIdentityLookup = opts?.identityLookup ?? {
    kind: "found",
    account: {
      id: accountId,
      authUserId,
      accountType: "member",
      memberId,
      accountStatus: "active",
    },
    member: {
      id: memberId,
      membershipStatus: "active",
      homeParish: { id: parishId, type: "parish" },
    },
  };
  const authorityLookup: ExecutiveAuthorityLookup = opts?.authorityLookup ?? { kind: "none" };
  const findApplicationIdentityByAuthUserId = vi.fn(async () => identityLookup);
  const findExecutiveAuthorityForAccount = vi.fn(async () => authorityLookup);
  const getIdentityContext = createGetApplicationIdentityContext({
    authenticatedUser: {
      getAuthUserId: async () =>
        opts?.currentUserId === undefined ? authUserId : opts.currentUserId,
    },
    applicationIdentityReader: { findApplicationIdentityByAuthUserId },
    executiveAuthorityReader: { findExecutiveAuthorityForAccount },
  });
  const gate = createIdentityAccessGate(getIdentityContext);
  return {
    getIdentityContext,
    gate,
    findApplicationIdentityByAuthUserId,
    findExecutiveAuthorityForAccount,
  };
}

describe("application identity context and access gate services", () => {
  it("fails closed when unauthenticated without invoking identity or authority ports", async () => {
    const { getIdentityContext, gate, findApplicationIdentityByAuthUserId } = setup({
      currentUserId: null,
    });
    await expect(getIdentityContext()).resolves.toEqual({ kind: "unauthenticated" });
    await expect(gate.checkMembershipAccess()).resolves.toEqual({ kind: "unauthenticated" });
    await expect(
      gate.checkExecutiveAccess({
        requiredPermission: "executive.role.assign",
        targetParishId: parishId,
      }),
    ).resolves.toEqual({ kind: "unauthenticated" });
    expect(findApplicationIdentityByAuthUserId).not.toHaveBeenCalled();
  });

  it("resolves active member identity and gates membership access by status and parish", async () => {
    const { getIdentityContext, gate } = setup();
    await expect(getIdentityContext()).resolves.toMatchObject({
      kind: "permitted",
      context: {
        authUserId,
        membershipStatus: "active",
        homeOrganization: { id: parishId, type: "parish" },
        executiveAuthority: null,
      },
    });
    await expect(gate.checkMembershipAccess({ requiredParishId: parishId })).resolves.toEqual({
      kind: "permitted",
      accountId,
      memberId,
      parishId,
    });
    await expect(gate.checkMembershipAccess({ requiredParishId: otherParishId })).resolves.toEqual({
      kind: "denied",
      reason: "organization_scope_mismatch",
    });
  });

  it("permits active non-member executive authority while denying membership-dependent features", async () => {
    const { getIdentityContext, gate } = setup({
      identityLookup: {
        kind: "found",
        account: {
          id: accountId,
          authUserId,
          accountType: "non_member_executive",
          memberId: null,
          accountStatus: "active",
        },
        member: null,
      },
      authorityLookup: {
        kind: "resolved",
        authority: {
          appointments: [
            {
              appointmentId,
              positionCode: "technical_director",
              scope: { id: parishId, type: "parish" },
              active: true,
              permissions: ["executive.role.assign"],
            },
          ],
          hasUnapprovedPermissions: false,
        },
      },
    });

    await expect(getIdentityContext()).resolves.toMatchObject({
      kind: "permitted",
      context: {
        member: null,
        membershipStatus: null,
        homeOrganization: { id: parishId, type: "parish" },
      },
    });
    await expect(gate.checkMembershipAccess()).resolves.toEqual({
      kind: "denied",
      reason: "non_member_account",
    });
    await expect(
      gate.checkExecutiveAccess({
        requiredPermission: "executive.role.assign",
        targetParishId: parishId,
      }),
    ).resolves.toEqual({
      kind: "permitted",
      accountId,
      accountType: "non_member_executive",
      appointmentId,
      parishId,
      permission: "executive.role.assign",
    });
  });

  it.each([
    ["pending_activation", "account_inactive"],
    ["suspended", "account_suspended"],
    ["deactivated", "account_deactivated"],
  ] as const)(
    "handles %s account status without querying executive authority",
    async (accountStatus, expectedReason) => {
      const { getIdentityContext, gate, findExecutiveAuthorityForAccount } = setup({
        identityLookup: {
          kind: "found",
          account: {
            id: accountId,
            authUserId,
            accountType: "member",
            memberId,
            accountStatus,
          },
          member: null,
        },
      });
      await expect(getIdentityContext()).resolves.toEqual({
        kind: expectedReason,
        accountId,
      });
      await expect(gate.checkMembershipAccess()).resolves.toEqual({
        kind: "denied",
        reason: expectedReason,
      });
      await expect(
        gate.checkExecutiveAccess({
          requiredPermission: "executive.role.assign",
          targetParishId: parishId,
        }),
      ).resolves.toEqual({ kind: "denied", reason: expectedReason });
      expect(findExecutiveAuthorityForAccount).not.toHaveBeenCalled();
    },
  );

  it("fails closed when executive authority lookup is unavailable or account context is missing", async () => {
    const unavailableAuth = setup({ authorityLookup: { kind: "unavailable" } });
    await expect(unavailableAuth.getIdentityContext()).resolves.toEqual({
      kind: "identity_unavailable",
    });
    await expect(unavailableAuth.gate.checkMembershipAccess()).resolves.toEqual({
      kind: "unavailable",
    });

    const missingAccount = setup({ identityLookup: { kind: "missing_account" } });
    await expect(missingAccount.getIdentityContext()).resolves.toEqual({
      kind: "identity_unavailable",
    });
  });
});
