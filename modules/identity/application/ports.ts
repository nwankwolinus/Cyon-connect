import type {
  ApplicationAccountReference,
  ExecutiveAuthorityContext,
  MemberIdentityReference,
  UserAccountIdentityReference,
} from "@/modules/identity/domain/contracts";

/** Supplies an authenticated identity established by the trusted caller boundary. */
export interface TrustedAuthenticatedUser {
  getAuthUserId(): Promise<string | null>;
}

/** Missing links are reported without exposing persistence rows or personal data. */
export type IdentityContextLookup =
  | { readonly kind: "access_denied" }
  | {
      readonly kind: "found";
      readonly account: UserAccountIdentityReference;
      readonly member: MemberIdentityReference;
    }
  | {
      readonly kind:
        "missing_account" | "missing_member" | "missing_org_unit" | "inconsistent_links";
    };

/** Application-owned read port; an infrastructure adapter may implement it in a later increment. */
export interface IdentityContextReader {
  findByAuthUserId(authUserId: string): Promise<IdentityContextLookup>;
}

/** Full application-identity lookup preserving account branch and lifecycle state. */
export type ApplicationIdentityLookup =
  | {
      readonly kind: "found";
      readonly account: ApplicationAccountReference;
      readonly member: MemberIdentityReference | null;
    }
  | {
      readonly kind:
        | "missing_account"
        | "missing_member"
        | "missing_org_unit"
        | "inconsistent_links";
    };

/** Application-owned port for resolving both member and non-member executive accounts. */
export interface ApplicationIdentityReader {
  findApplicationIdentityByAuthUserId(authUserId: string): Promise<ApplicationIdentityLookup>;
}

/** Result of resolving executive appointment and live grants from the authorization boundary. */
export type ExecutiveAuthorityLookup =
  | { readonly kind: "resolved"; readonly authority: ExecutiveAuthorityContext }
  | { readonly kind: "none" }
  | { readonly kind: "unavailable" };

/** Application-owned port reading executive authority only through established DB boundaries. */
export interface ExecutiveAuthorityReader {
  findExecutiveAuthorityForAccount(input: {
    readonly authUserId: string;
    readonly account: ApplicationAccountReference;
  }): Promise<ExecutiveAuthorityLookup>;
}
