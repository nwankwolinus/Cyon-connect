import { evaluateAccountLifecycle } from "@/modules/identity/domain/account-lifecycle";
import type { ApplicationIdentityContext } from "@/modules/identity/domain/contracts";
import type {
  ApplicationIdentityReader,
  ExecutiveAuthorityReader,
  TrustedAuthenticatedUser,
} from "./ports";

export type GetApplicationIdentityContextResult =
  | { readonly kind: "permitted"; readonly context: ApplicationIdentityContext }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "account_inactive"; readonly accountId: string }
  | { readonly kind: "account_suspended"; readonly accountId: string }
  | { readonly kind: "account_deactivated"; readonly accountId: string }
  | { readonly kind: "identity_unavailable" };

export interface GetApplicationIdentityContextDependencies {
  readonly authenticatedUser: TrustedAuthenticatedUser;
  readonly applicationIdentityReader: ApplicationIdentityReader;
  readonly executiveAuthorityReader: ExecutiveAuthorityReader;
}

export type GetApplicationIdentityContext = () => Promise<GetApplicationIdentityContextResult>;

/**
 * Resolves the caller's complete application identity context (authentication identity, account
 * branch/status, optional member record, parish scope, and executive authority) while keeping
 * authentication, account lifecycle, membership status, and executive permissions distinct.
 */
export function createGetApplicationIdentityContext(
  deps: GetApplicationIdentityContextDependencies,
): GetApplicationIdentityContext {
  return async () => {
    const authUserId = await deps.authenticatedUser.getAuthUserId();
    if (!authUserId) return { kind: "unauthenticated" };

    const lookup = await deps.applicationIdentityReader.findApplicationIdentityByAuthUserId(
      authUserId,
    );
    if (lookup.kind !== "found") return { kind: "identity_unavailable" };

    const lifecycle = evaluateAccountLifecycle({
      authUserId,
      account: lookup.account,
      member: lookup.member,
    });
    if (lifecycle.kind === "invalid_context") return { kind: "identity_unavailable" };
    if (lifecycle.kind === "inactive_pending_activation") {
      return { kind: "account_inactive", accountId: lifecycle.accountId };
    }
    if (lifecycle.kind === "suspended") {
      return { kind: "account_suspended", accountId: lifecycle.accountId };
    }
    if (lifecycle.kind === "deactivated") {
      return { kind: "account_deactivated", accountId: lifecycle.accountId };
    }

    const authorityLookup = await deps.executiveAuthorityReader.findExecutiveAuthorityForAccount({
      authUserId,
      account: lookup.account,
    });
    if (authorityLookup.kind === "unavailable") {
      return { kind: "identity_unavailable" };
    }

    const executiveAuthority =
      authorityLookup.kind === "resolved" ? authorityLookup.authority : null;
    const activeAppointmentScope =
      executiveAuthority?.appointments.find((appointment) => appointment.active)?.scope ?? null;

    return {
      kind: "permitted",
      context: {
        authUserId,
        account: lookup.account,
        member: lookup.member,
        homeOrganization: lookup.member?.homeParish ?? activeAppointmentScope,
        membershipStatus: lookup.member?.membershipStatus ?? null,
        executiveAuthority,
      },
    };
  };
}
