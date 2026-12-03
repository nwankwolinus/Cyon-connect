/** Approved immutable eight-permission ceiling for the parish Technical Director role. */
export const TD_PERMISSION_CEILING = [
  "executive.role.assign",
  "executive.role.revoke",
  "executive.permission.grant",
  "executive.permission.revoke",
  "executive.contingency.activate",
  "membership_application.guidance_consent.evidence.read",
  "membership_application.safeguarding.read",
  "membership_review_security_audit.read",
] as const;

export type TechnicalDirectorPermissionCode = (typeof TD_PERMISSION_CEILING)[number];
