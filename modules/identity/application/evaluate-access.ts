import {
  evaluateExecutiveAccess,
  evaluateMembershipAccess,
  type ExecutiveAccessDecision,
  type MembershipAccessDecision,
} from "@/modules/identity/domain/access-gating";
import type { ExecutivePermissionCode } from "@/modules/identity/domain/contracts";
import type { GetApplicationIdentityContext } from "./get-application-identity-context";

export type MembershipAccessGateResult =
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "denied";
      readonly reason:
        | "account_inactive"
        | "account_suspended"
        | "account_deactivated"
        | Exclude<MembershipAccessDecision, { readonly kind: "permitted" }>["reason"];
    }
  | Extract<MembershipAccessDecision, { readonly kind: "permitted" }>;

export type ExecutiveAccessGateResult =
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "denied";
      readonly reason:
        | "account_inactive"
        | "account_suspended"
        | "account_deactivated"
        | Exclude<ExecutiveAccessDecision, { readonly kind: "permitted" }>["reason"];
    }
  | Extract<ExecutiveAccessDecision, { readonly kind: "permitted" }>;

export interface IdentityAccessGate {
  checkMembershipAccess(options?: {
    readonly requiredParishId?: string;
  }): Promise<MembershipAccessGateResult>;
  checkExecutiveAccess(request: {
    readonly requiredPermission: ExecutivePermissionCode;
    readonly targetParishId: string;
  }): Promise<ExecutiveAccessGateResult>;
}

/**
 * Application-level access gating service enforcing separate checks for authentication,
 * account status, membership status, executive appointment, and explicit permission grants.
 */
export function createIdentityAccessGate(
  getApplicationIdentityContext: GetApplicationIdentityContext,
): IdentityAccessGate {
  return {
    async checkMembershipAccess(options) {
      const resolved = await getApplicationIdentityContext();
      if (resolved.kind === "unauthenticated") return { kind: "unauthenticated" };
      if (resolved.kind === "identity_unavailable") return { kind: "unavailable" };
      if (resolved.kind !== "permitted") {
        return { kind: "denied", reason: resolved.kind };
      }
      return evaluateMembershipAccess(resolved.context, options);
    },

    async checkExecutiveAccess(request) {
      const resolved = await getApplicationIdentityContext();
      if (resolved.kind === "unauthenticated") return { kind: "unauthenticated" };
      if (resolved.kind === "identity_unavailable") return { kind: "unavailable" };
      if (resolved.kind !== "permitted") {
        return { kind: "denied", reason: resolved.kind };
      }
      return evaluateExecutiveAccess(resolved.context, request);
    },
  };
}
