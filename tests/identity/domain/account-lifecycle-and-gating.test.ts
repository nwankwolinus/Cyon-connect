import { describe, expect, it } from "vitest";
import {
  evaluateAccountLifecycle,
  evaluateAccountLifecycleTransition,
} from "@/modules/identity/domain/account-lifecycle";
import {
  evaluateExecutiveAccess,
  evaluateMembershipAccess,
} from "@/modules/identity/domain/access-gating";
import {
  ACCOUNT_STATUSES,
  MEMBERSHIP_STATUSES,
  type ApplicationIdentityContext,
} from "@/modules/identity/domain/contracts";

const authUserId = "00000000-0000-4000-8000-000000000001";
const accountId = "00000000-0000-4000-8000-000000000002";
const memberId = "00000000-0000-4000-8000-000000000003";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const otherParishId = "00000000-0000-4000-8000-000000000099";
const appointmentId = "00000000-0000-4000-8000-000000000004";

function memberContext(overrides?: Partial<ApplicationIdentityContext>): ApplicationIdentityContext {
  return {
    authUserId,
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
    homeOrganization: { id: parishId, type: "parish" },
    membershipStatus: "active",
    executiveAuthority: null,
    ...overrides,
  };
}

function nonMemberExecutiveContext(
  overrides?: Partial<ApplicationIdentityContext>,
): ApplicationIdentityContext {
  return {
    authUserId,
    account: {
      id: accountId,
      authUserId,
      accountType: "non_member_executive",
      memberId: null,
      accountStatus: "active",
    },
    member: null,
    homeOrganization: { id: parishId, type: "parish" },
    membershipStatus: null,
    executiveAuthority: {
      appointments: [
        {
          appointmentId,
          positionCode: "technical_director",
          scope: { id: parishId, type: "parish" },
          active: true,
          permissions: ["executive.role.assign", "membership_review_security_audit.read"],
        },
      ],
      hasUnapprovedPermissions: false,
    },
    ...overrides,
  };
}

describe("identity account lifecycle rules", () => {
  it("recognizes active member and active non-member executive accounts", () => {
    const member = memberContext();
    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: member.account,
        member: member.member,
      }),
    ).toEqual({ kind: "active", accountId, accountType: "member" });

    const td = nonMemberExecutiveContext();
    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: td.account,
        member: td.member,
      }),
    ).toEqual({ kind: "active", accountId, accountType: "non_member_executive" });
  });

  it("distinguishes pending_activation (inactive), suspended, and deactivated accounts", () => {
    const base = memberContext();
    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: { ...base.account, accountStatus: "pending_activation" },
        member: null,
      }),
    ).toEqual({
      kind: "inactive_pending_activation",
      accountId,
      accountType: "member",
      requiresControlledActivation: true,
    });

    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: { ...base.account, accountStatus: "suspended" },
        member: null,
      }),
    ).toEqual({ kind: "suspended", accountId, accountType: "member" });

    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: { ...base.account, accountStatus: "deactivated" },
        member: null,
      }),
    ).toEqual({ kind: "deactivated", accountId, accountType: "member", terminal: true });
  });

  it("fails closed on missing member for active member account or inconsistent links", () => {
    const base = memberContext();
    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: base.account,
        member: null,
      }),
    ).toEqual({ kind: "invalid_context", reason: "missing_member" });

    expect(
      evaluateAccountLifecycle({
        authUserId: "00000000-0000-4000-8000-000000000088",
        account: base.account,
        member: base.member,
      }),
    ).toEqual({ kind: "invalid_context", reason: "inconsistent_links" });

    expect(
      evaluateAccountLifecycle({
        authUserId,
        account: nonMemberExecutiveContext().account,
        member: base.member,
      }),
    ).toEqual({ kind: "invalid_context", reason: "inconsistent_links" });
  });

  it("enforces approved transition boundaries without inventing general activation/recovery", () => {
    expect(
      evaluateAccountLifecycleTransition({
        fromStatus: "pending_activation",
        toStatus: "active",
        accountType: "member",
        actorBoundary: "membership_approval",
      }),
    ).toEqual({ allowed: false, reason: "membership_approval_cannot_activate_account" });

    expect(
      evaluateAccountLifecycleTransition({
        fromStatus: "pending_activation",
        toStatus: "active",
        accountType: "member",
        actorBoundary: "controlled_activation",
      }),
    ).toEqual({ allowed: false, reason: "controlled_activation_workflow_unimplemented" });

    expect(
      evaluateAccountLifecycleTransition({
        fromStatus: "pending_activation",
        toStatus: "active",
        accountType: "non_member_executive",
        actorBoundary: "controlled_activation",
      }),
    ).toEqual({ allowed: true, targetStatus: "active" });

    expect(
      evaluateAccountLifecycleTransition({
        fromStatus: "deactivated",
        toStatus: "active",
        accountType: "member",
        actorBoundary: "authorized_administrative_boundary",
      }),
    ).toEqual({ allowed: false, reason: "deactivated_is_terminal" });

    expect(
      evaluateAccountLifecycleTransition({
        fromStatus: "active",
        toStatus: "suspended",
        accountType: "member",
        actorBoundary: "authorized_administrative_boundary",
      }),
    ).toEqual({ allowed: true, targetStatus: "suspended" });
  });
});

describe("membership-status and executive access gating", () => {
  it("permits membership access only when account and membership are active in the matching parish", () => {
    expect(evaluateMembershipAccess(memberContext(), { requiredParishId: parishId })).toEqual({
      kind: "permitted",
      accountId,
      memberId,
      parishId,
    });

    expect(evaluateMembershipAccess(memberContext(), { requiredParishId: otherParishId })).toEqual({
      kind: "denied",
      reason: "organization_scope_mismatch",
    });
  });

  it("denies membership access for non-member executives even when active", () => {
    expect(evaluateMembershipAccess(nonMemberExecutiveContext())).toEqual({
      kind: "denied",
      reason: "non_member_account",
    });
  });

  it.each(ACCOUNT_STATUSES.filter((status) => status !== "active"))(
    "denies both membership and executive access when account status is %s",
    (accountStatus) => {
      const ctx = memberContext({
        account: { ...memberContext().account, accountStatus },
        member: null,
      });
      expect(evaluateMembershipAccess(ctx)).toEqual({
        kind: "denied",
        reason: "account_not_active",
      });
      expect(
        evaluateExecutiveAccess(
          nonMemberExecutiveContext({
            account: { ...nonMemberExecutiveContext().account, accountStatus },
          }),
          { requiredPermission: "executive.role.assign", targetParishId: parishId },
        ),
      ).toEqual({ kind: "denied", reason: "account_not_active" });
    },
  );

  it.each(MEMBERSHIP_STATUSES.filter((status) => status !== "active"))(
    "denies membership and member-executive access when membership status is %s",
    (membershipStatus) => {
      const ctx = memberContext({
        member: {
          id: memberId,
          membershipStatus,
          homeParish: { id: parishId, type: "parish" },
        },
        membershipStatus,
        executiveAuthority: {
          appointments: [
            {
              appointmentId,
              positionCode: "secretary",
              scope: { id: parishId, type: "parish" },
              active: true,
              permissions: ["membership_application.approve"],
            },
          ],
          hasUnapprovedPermissions: false,
        },
      });
      expect(evaluateMembershipAccess(ctx)).toEqual({
        kind: "denied",
        reason: "membership_not_active",
      });
      expect(
        evaluateExecutiveAccess(ctx, {
          requiredPermission: "membership_application.approve",
          targetParishId: parishId,
        }),
      ).toEqual({ kind: "denied", reason: "membership_not_active" });
    },
  );

  it("permits active non-member executive access with null memberId when explicitly granted in parish", () => {
    expect(
      evaluateExecutiveAccess(nonMemberExecutiveContext(), {
        requiredPermission: "executive.role.assign",
        targetParishId: parishId,
      }),
    ).toEqual({
      kind: "permitted",
      accountId,
      accountType: "non_member_executive",
      appointmentId,
      parishId,
      permission: "executive.role.assign",
    });
  });

  it("keeps authentication, membership, appointment, scope, and permission grants separate", () => {
    // Active authenticated member without executive authority cannot perform executive action.
    expect(
      evaluateExecutiveAccess(memberContext(), {
        requiredPermission: "membership_application.approve",
        targetParishId: parishId,
      }),
    ).toEqual({ kind: "denied", reason: "missing_executive_authority" });

    // Revoked executive appointment is denied.
    expect(
      evaluateExecutiveAccess(
        nonMemberExecutiveContext({
          executiveAuthority: {
            appointments: [
              {
                appointmentId,
                positionCode: "technical_director",
                scope: { id: parishId, type: "parish" },
                active: false,
                permissions: ["executive.role.assign"],
              },
            ],
            hasUnapprovedPermissions: false,
          },
        }),
        { requiredPermission: "executive.role.assign", targetParishId: parishId },
      ),
    ).toEqual({ kind: "denied", reason: "missing_executive_authority" });

    // Cross-parish scope is denied.
    expect(
      evaluateExecutiveAccess(nonMemberExecutiveContext(), {
        requiredPermission: "executive.role.assign",
        targetParishId: otherParishId,
      }),
    ).toEqual({ kind: "denied", reason: "organization_scope_mismatch" });

    // Missing specific permission grant is denied.
    expect(
      evaluateExecutiveAccess(nonMemberExecutiveContext(), {
        requiredPermission: "membership_application.approve",
        targetParishId: parishId,
      }),
    ).toEqual({ kind: "denied", reason: "missing_permission_grant" });

    // Unapproved permissions fail closed.
    expect(
      evaluateExecutiveAccess(
        nonMemberExecutiveContext({
          executiveAuthority: {
            ...nonMemberExecutiveContext().executiveAuthority!,
            hasUnapprovedPermissions: true,
          },
        }),
        { requiredPermission: "executive.role.assign", targetParishId: parishId },
      ),
    ).toEqual({ kind: "denied", reason: "unapproved_permissions_detected" });
  });
});
