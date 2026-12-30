/** Persisted vocabulary currently defined by the Sprint 1B.1 identity migration. */
export const ORG_UNIT_TYPES = ["archdiocese", "deanery", "parish"] as const;
export type OrgUnitType = (typeof ORG_UNIT_TYPES)[number];

/** Membership lifecycle vocabulary; this is independent of account status. */
export const MEMBERSHIP_STATUSES = [
  "pending",
  "active",
  "inactive",
  "suspended",
  "archived",
] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** Account lifecycle vocabulary; no transition or access semantics are implied here. */
export const ACCOUNT_STATUSES = [
  "pending_activation",
  "active",
  "suspended",
  "deactivated",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Account branch classification defined by migration 20261201090000. */
export const ACCOUNT_TYPES = ["member", "non_member_executive"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Executive position codes defined in authorization_private.executive_position_permission_ceiling. */
export const EXECUTIVE_POSITION_CODES = [
  "technical_director",
  "parish_priest",
  "president",
  "vice_president",
  "secretary",
  "pro",
  "financial_secretary",
  "provost",
  "welfare",
  "socials",
  "faith_formator",
  "treasurer",
  "youth_chaplain",
  "other_executive",
] as const;
export type ExecutivePositionCode = (typeof EXECUTIVE_POSITION_CODES)[number];

/** Explicit executive permission definitions seeded in authorization_private. */
export const EXECUTIVE_PERMISSION_CODES = [
  "executive.role.assign",
  "executive.role.revoke",
  "executive.permission.grant",
  "executive.permission.revoke",
  "executive.contingency.activate",
  "membership_application.queue.read",
  "membership_application.details.read",
  "membership_application.approve",
  "membership_application.reject",
  "membership_application.guidance_consent.evidence.read",
  "membership_application.guidance_consent.verify",
  "membership_application.guidance_consent.status.read",
  "membership_application.safeguarding.read",
  "membership_review_security_audit.read",
  "attendance.manage",
] as const;
export type ExecutivePermissionCode = (typeof EXECUTIVE_PERMISSION_CODES)[number];

/** Domain-facing reference to an organisation unit, not a persistence row. */
export interface OrgUnitReference {
  readonly id: string;
  readonly type: OrgUnitType;
}

/** The current schema constrains a member's home unit to a parish. */
export type ParishReference = OrgUnitReference & { readonly type: "parish" };

/** Identity-facing member reference; omits persistence-only columns and timestamps. */
export interface MemberIdentityReference {
  readonly id: string;
  readonly homeParish: ParishReference;
  readonly membershipStatus: MembershipStatus;
}

/** Identity link for one account, auth identity, and member; not an account workflow. */
export interface UserAccountIdentityReference {
  readonly id: string;
  readonly authUserId: string;
  readonly memberId: string;
  readonly accountStatus: AccountStatus;
}

/** Member-linked application account (memberId is always required). */
export interface MemberApplicationAccountReference extends UserAccountIdentityReference {
  readonly accountType: "member";
}

/** Non-member executive account (memberId is strictly null; grants no CYON membership). */
export interface NonMemberExecutiveAccountReference {
  readonly id: string;
  readonly authUserId: string;
  readonly accountType: "non_member_executive";
  readonly memberId: null;
  readonly accountStatus: AccountStatus;
}

/** Discriminated application account reference preserving member vs non-member separation. */
export type ApplicationAccountReference =
  MemberApplicationAccountReference | NonMemberExecutiveAccountReference;

/** Parish-scoped executive appointment and its live permission grants (from authorization boundary). */
export interface ExecutiveAppointmentAuthority {
  readonly appointmentId: string;
  readonly positionCode: ExecutivePositionCode;
  readonly scope: ParishReference;
  readonly active: boolean;
  readonly permissions: readonly ExecutivePermissionCode[];
}

/** Executive authorization context resolved exclusively through the authorization boundary. */
export interface ExecutiveAuthorityContext {
  readonly appointments: readonly ExecutiveAppointmentAuthority[];
  readonly hasUnapprovedPermissions: boolean;
}

/** Full authenticated application identity context keeping auth, account, member, and authority separate. */
export interface ApplicationIdentityContext {
  readonly authUserId: string;
  readonly account: ApplicationAccountReference;
  readonly member: MemberIdentityReference | null;
  readonly homeOrganization: ParishReference | null;
  readonly membershipStatus: MembershipStatus | null;
  readonly executiveAuthority: ExecutiveAuthorityContext | null;
}
