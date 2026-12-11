import type { TechnicalDirectorPermissionCode } from "@/shared/technical-director-permissions";

export type GovernanceTarget = {
  readonly accountId: string;
  readonly authUserId: string;
  readonly email: string;
  readonly accountType: "member" | "non_member_executive";
  readonly memberId: string | null;
  readonly appointmentId: string | null;
  readonly positionCode: string | null;
  readonly permissionCodes: readonly TechnicalDirectorPermissionCode[] | readonly string[];
  readonly permissionGrants: readonly {
    readonly grantId: string;
    readonly permissionCode: string;
    readonly expiresAt: string | null;
  }[];
};

export type ConsentEvidenceEntry = {
  readonly evidenceReference: string;
  readonly recordedByAuthUserId: string;
  readonly recordedAt: string;
};

export type SafeguardingEntry = {
  readonly recordId: string;
  readonly category: "minor_protection" | "welfare_concern" | "other_approved";
  readonly summary: string;
  readonly recordedAt: string;
};

export type AuthorizationAuditEntry = {
  readonly auditId: string;
  readonly actorAuthUserId: string | null;
  readonly actorReference: string;
  readonly actionCode: string;
  readonly resourceId: string | null;
  readonly occurredAt: string;
};

export type ContingencyStatus = {
  readonly delegationId: string;
  readonly targetAccountId: string;
  readonly startsAt: string;
  readonly expiresAt: string;
  readonly allowedActions: readonly string[];
  readonly allowedPermissionCodes: readonly string[];
  readonly authorizationReference: string;
  readonly identityVerificationReference: string;
  readonly activatedAt: string;
  readonly revokedAt: string | null;
};

export type GovernanceOutcome =
  | { readonly kind: "permitted"; readonly value: unknown }
  | { readonly kind: "unauthenticated" | "denied" | "invalid" | "unavailable" };

export type GovernanceResult<T> =
  | { readonly kind: "permitted"; readonly value: T }
  | { readonly kind: "unauthenticated" | "denied" | "invalid" | "unavailable" };
