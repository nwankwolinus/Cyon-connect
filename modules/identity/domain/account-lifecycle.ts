import type {
  AccountStatus,
  AccountType,
  ApplicationAccountReference,
  MemberIdentityReference,
} from "./contracts";

export type InvalidAccountContextReason =
  | "missing_account"
  | "missing_member"
  | "missing_org_unit"
  | "inconsistent_links";

export type AccountLifecycleEvaluation =
  | {
      readonly kind: "active";
      readonly accountId: string;
      readonly accountType: AccountType;
    }
  | {
      readonly kind: "inactive_pending_activation";
      readonly accountId: string;
      readonly accountType: AccountType;
      readonly requiresControlledActivation: true;
    }
  | {
      readonly kind: "suspended";
      readonly accountId: string;
      readonly accountType: AccountType;
    }
  | {
      readonly kind: "deactivated";
      readonly accountId: string;
      readonly accountType: AccountType;
      readonly terminal: true;
    }
  | {
      readonly kind: "invalid_context";
      readonly reason: InvalidAccountContextReason;
    };

export type AccountTransitionActorBoundary =
  | "controlled_activation"
  | "authorized_administrative_boundary"
  | "membership_approval"
  | "self_service";

export type AccountLifecycleTransitionDecision =
  | { readonly allowed: true; readonly targetStatus: AccountStatus }
  | {
      readonly allowed: false;
      readonly reason:
        | "same_status_noop"
        | "deactivated_is_terminal"
        | "membership_approval_cannot_activate_account"
        | "controlled_activation_workflow_unimplemented"
        | "administrative_authority_required"
        | "unsupported_transition";
    };

/**
 * Verifies account-branch invariants (member accounts must carry a matching member record when
 * active; non-member executive accounts must never carry a member link) and evaluates lifecycle state.
 */
export function evaluateAccountLifecycle(input: {
  readonly authUserId: string;
  readonly account: ApplicationAccountReference;
  readonly member: MemberIdentityReference | null;
}): AccountLifecycleEvaluation {
  const { authUserId, account, member } = input;
  if (!authUserId || account.authUserId !== authUserId) {
    return { kind: "invalid_context", reason: "inconsistent_links" };
  }

  if (account.accountType === "non_member_executive") {
    if (account.memberId !== null || member !== null) {
      return { kind: "invalid_context", reason: "inconsistent_links" };
    }
  } else {
    if (!account.memberId) {
      return { kind: "invalid_context", reason: "inconsistent_links" };
    }
    // Non-active accounts intentionally cannot read member rows via RLS; only active accounts require member visibility.
    if (account.accountStatus === "active") {
      if (member === null) {
        return { kind: "invalid_context", reason: "missing_member" };
      }
      if (member.id !== account.memberId || member.homeParish.type !== "parish") {
        return { kind: "invalid_context", reason: "inconsistent_links" };
      }
    } else if (member !== null && member.id !== account.memberId) {
      return { kind: "invalid_context", reason: "inconsistent_links" };
    }
  }

  switch (account.accountStatus) {
    case "active":
      return { kind: "active", accountId: account.id, accountType: account.accountType };
    case "pending_activation":
      return {
        kind: "inactive_pending_activation",
        accountId: account.id,
        accountType: account.accountType,
        requiresControlledActivation: true,
      };
    case "suspended":
      return { kind: "suspended", accountId: account.id, accountType: account.accountType };
    case "deactivated":
      return {
        kind: "deactivated",
        accountId: account.id,
        accountType: account.accountType,
        terminal: true,
      };
  }
}

/**
 * Evaluates whether an account status transition is permitted under existing approved policies
 * (FR-MEM-005, FR-SEC-004, BR-CC-002, BR-CC-016) without inventing activation or recovery flows.
 */
export function evaluateAccountLifecycleTransition(input: {
  readonly fromStatus: AccountStatus;
  readonly toStatus: AccountStatus;
  readonly accountType: AccountType;
  readonly actorBoundary: AccountTransitionActorBoundary;
}): AccountLifecycleTransitionDecision {
  const { fromStatus, toStatus, accountType, actorBoundary } = input;
  if (fromStatus === toStatus) {
    return { allowed: false, reason: "same_status_noop" };
  }
  if (fromStatus === "deactivated") {
    // Physical delete and ordinary reactivation are prohibited; controlled recovery/re-link (ID-3/ID-6) is unimplemented.
    return { allowed: false, reason: "deactivated_is_terminal" };
  }
  if (actorBoundary === "membership_approval" && toStatus === "active") {
    return { allowed: false, reason: "membership_approval_cannot_activate_account" };
  }
  if (fromStatus === "pending_activation" && toStatus === "active") {
    if (actorBoundary !== "controlled_activation") {
      return { allowed: false, reason: "administrative_authority_required" };
    }
    if (accountType === "member") {
      // FR-MEM-005 general member activation states, verification, expiry, and retries remain open in OPEN_DECISIONS.
      return { allowed: false, reason: "controlled_activation_workflow_unimplemented" };
    }
    return { allowed: true, targetStatus: "active" };
  }
  if (toStatus === "pending_activation") {
    return { allowed: false, reason: "unsupported_transition" };
  }
  if (actorBoundary !== "authorized_administrative_boundary") {
    return { allowed: false, reason: "administrative_authority_required" };
  }
  if (fromStatus === "suspended" && toStatus === "active") {
    return { allowed: true, targetStatus: "active" };
  }
  if (
    (fromStatus === "active" && toStatus === "suspended") ||
    toStatus === "deactivated"
  ) {
    return { allowed: true, targetStatus: toStatus };
  }
  return { allowed: false, reason: "unsupported_transition" };
}
