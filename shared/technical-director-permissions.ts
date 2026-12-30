/** Approved internal technical_director role ceiling; displayed as Technical Admin. */
export const TD_PERMISSION_CEILING = [
  "executive.role.assign",
  "executive.role.revoke",
  "executive.permission.grant",
  "executive.permission.revoke",
  "executive.contingency.activate",
  "membership_application.guidance_consent.evidence.read",
  "membership_application.safeguarding.read",
  "membership_review_security_audit.read",
  "membership_application.queue.read",
  "membership_application.details.read",
  "membership_application.approve",
  "membership_application.reject",
] as const;

export type TechnicalDirectorPermissionCode = (typeof TD_PERMISSION_CEILING)[number];

/** Permissions the governance API may submit for server-side ceiling validation. */
export const EXECUTIVE_GRANTABLE_PERMISSION_CODES = [
  ...TD_PERMISSION_CEILING,
  "attendance.manage",
] as const;

export type ExecutiveGrantablePermissionCode =
  (typeof EXECUTIVE_GRANTABLE_PERMISSION_CODES)[number];
