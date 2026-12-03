import type {
  ApplicationIdentityContext,
  ExecutiveAppointmentAuthority,
  ExecutivePermissionCode,
} from "./contracts";
import { evaluateAccountLifecycle } from "./account-lifecycle";

export type MembershipAccessDecision =
  | {
      readonly kind: "permitted";
      readonly accountId: string;
      readonly memberId: string;
      readonly parishId: string;
    }
  | {
      readonly kind: "denied";
      readonly reason:
        | "account_not_active"
        | "non_member_account"
        | "membership_not_active"
        | "organization_scope_mismatch"
        | "invalid_identity_context";
    };

export type ExecutiveAccessDecision =
  | {
      readonly kind: "permitted";
      readonly accountId: string;
      readonly accountType: "member" | "non_member_executive";
      readonly appointmentId: string;
      readonly parishId: string;
      readonly permission: ExecutivePermissionCode;
    }
  | {
      readonly kind: "denied";
      readonly reason:
        | "account_not_active"
        | "membership_not_active"
        | "missing_executive_authority"
        | "unapproved_permissions_detected"
        | "missing_permission_grant"
        | "organization_scope_mismatch"
        | "invalid_identity_context";
    };

/**
 * Evaluates membership-dependent access strictly separating authentication, account status,
 * account branch, membership status, and parish scope. Non-member executives are not members.
 */
export function evaluateMembershipAccess(
  context: ApplicationIdentityContext,
  options?: { readonly requiredParishId?: string },
): MembershipAccessDecision {
  const lifecycle = evaluateAccountLifecycle({
    authUserId: context.authUserId,
    account: context.account,
    member: context.member,
  });
  if (lifecycle.kind === "invalid_context") {
    return { kind: "denied", reason: "invalid_identity_context" };
  }
  if (lifecycle.kind !== "active") {
    return { kind: "denied", reason: "account_not_active" };
  }
  if (context.account.accountType !== "member" || context.member === null) {
    return { kind: "denied", reason: "non_member_account" };
  }
  if (context.member.membershipStatus !== "active") {
    return { kind: "denied", reason: "membership_not_active" };
  }
  if (
    options?.requiredParishId &&
    (context.member.homeParish.type !== "parish" ||
      context.member.homeParish.id !== options.requiredParishId)
  ) {
    return { kind: "denied", reason: "organization_scope_mismatch" };
  }
  return {
    kind: "permitted",
    accountId: context.account.id,
    memberId: context.member.id,
    parishId: context.member.homeParish.id,
  };
}

/**
 * Evaluates executive permission access strictly separating authentication, account status,
 * membership status (for member accounts only), active scoped executive appointment, and explicit
 * permission grant. Non-member executive accounts with null memberId are permitted when authorized.
 */
export function evaluateExecutiveAccess(
  context: ApplicationIdentityContext,
  request: {
    readonly requiredPermission: ExecutivePermissionCode;
    readonly targetParishId: string;
  },
): ExecutiveAccessDecision {
  const lifecycle = evaluateAccountLifecycle({
    authUserId: context.authUserId,
    account: context.account,
    member: context.member,
  });
  if (lifecycle.kind === "invalid_context") {
    return { kind: "denied", reason: "invalid_identity_context" };
  }
  if (lifecycle.kind !== "active") {
    return { kind: "denied", reason: "account_not_active" };
  }
  if (context.account.accountType === "member") {
    if (context.member === null) {
      return { kind: "denied", reason: "invalid_identity_context" };
    }
    if (context.member.membershipStatus !== "active") {
      return { kind: "denied", reason: "membership_not_active" };
    }
  }

  const authority = context.executiveAuthority;
  if (!authority || authority.appointments.length === 0) {
    return { kind: "denied", reason: "missing_executive_authority" };
  }
  if (authority.hasUnapprovedPermissions) {
    return { kind: "denied", reason: "unapproved_permissions_detected" };
  }

  const activeAppointments = authority.appointments.filter((appointment) => appointment.active);
  if (activeAppointments.length === 0) {
    return { kind: "denied", reason: "missing_executive_authority" };
  }

  const matchingScope: ExecutiveAppointmentAuthority[] = activeAppointments.filter(
    (appointment) =>
      appointment.scope.type === "parish" && appointment.scope.id === request.targetParishId,
  );
  if (matchingScope.length === 0) {
    return { kind: "denied", reason: "organization_scope_mismatch" };
  }

  const matchingPermission = matchingScope.find((appointment) =>
    appointment.permissions.includes(request.requiredPermission),
  );
  if (!matchingPermission) {
    return { kind: "denied", reason: "missing_permission_grant" };
  }

  return {
    kind: "permitted",
    accountId: context.account.id,
    accountType: context.account.accountType,
    appointmentId: matchingPermission.appointmentId,
    parishId: matchingPermission.scope.id,
    permission: request.requiredPermission,
  };
}
