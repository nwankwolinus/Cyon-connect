import type { TechnicalDirectorPermissionCode } from "@/shared/technical-director-permissions";

export type GovernanceWorkflowSection =
  | "assign-role"
  | "revoke-role"
  | "grant-permission"
  | "revoke-permission"
  | "consent-evidence"
  | "safeguarding"
  | "security-audit"
  | "contingency";

export const TECHNICAL_DIRECTOR_GOVERNANCE_WORKFLOWS = {
  "assign-executive-role": {
    permissionCode: "executive.role.assign",
    section: "assign-role",
    title: "Executive role assignment",
    description:
      "Review an eligible parish account and submit a role assignment with its approval reference.",
  },
  "revoke-executive-role": {
    permissionCode: "executive.role.revoke",
    section: "revoke-role",
    title: "Executive role revocation",
    description:
      "Review an active parish appointment and record its revocation with a reason reference.",
  },
  "grant-executive-permission": {
    permissionCode: "executive.permission.grant",
    section: "grant-permission",
    title: "Executive permission grant",
    description:
      "Grant an eligible permission within the existing executive role ceiling and record its reference.",
  },
  "revoke-executive-permission": {
    permissionCode: "executive.permission.revoke",
    section: "revoke-permission",
    title: "Executive permission revocation",
    description: "Review active parish permission grants and record a selected grant's revocation.",
  },
  "guidance-consent-evidence": {
    permissionCode: "membership_application.guidance_consent.evidence.read",
    section: "consent-evidence",
    title: "Guidance consent evidence",
    description:
      "Read purpose-limited guidance-consent evidence metadata for an authorized parish application.",
  },
  safeguarding: {
    permissionCode: "membership_application.safeguarding.read",
    section: "safeguarding",
    title: "Safeguarding information",
    description: "Read purpose-limited safeguarding records for an authorized parish application.",
  },
  "membership-review-security-audit": {
    permissionCode: "membership_review_security_audit.read",
    section: "security-audit",
    title: "Membership review security audit",
    description: "Review read-only, parish-scoped membership review security events.",
  },
  contingency: {
    permissionCode: "executive.contingency.activate",
    section: "contingency",
    title: "Contingency authority activation",
    description:
      "Review the parish contingency authority status. Activation remains server-controlled.",
  },
} as const satisfies Record<
  string,
  {
    readonly permissionCode: TechnicalDirectorPermissionCode;
    readonly section: GovernanceWorkflowSection;
    readonly title: string;
    readonly description: string;
  }
>;

export type TechnicalDirectorGovernanceWorkflowSlug =
  keyof typeof TECHNICAL_DIRECTOR_GOVERNANCE_WORKFLOWS;

export function getTechnicalDirectorGovernanceWorkflow(slug: string) {
  if (!Object.hasOwn(TECHNICAL_DIRECTOR_GOVERNANCE_WORKFLOWS, slug)) return null;
  return {
    slug: slug as TechnicalDirectorGovernanceWorkflowSlug,
    ...TECHNICAL_DIRECTOR_GOVERNANCE_WORKFLOWS[slug as TechnicalDirectorGovernanceWorkflowSlug],
  };
}

const CAPABILITY_PATHS: Record<TechnicalDirectorPermissionCode, string> = {
  "executive.contingency.activate": "/technical-director/governance/contingency",
  "executive.permission.grant": "/technical-director/governance/grant-executive-permission",
  "executive.permission.revoke": "/technical-director/governance/revoke-executive-permission",
  "executive.role.assign": "/technical-director/governance/assign-executive-role",
  "executive.role.revoke": "/technical-director/governance/revoke-executive-role",
  "membership_application.guidance_consent.evidence.read":
    "/technical-director/governance/guidance-consent-evidence",
  "membership_application.safeguarding.read": "/technical-director/governance/safeguarding",
  "membership_review_security_audit.read":
    "/technical-director/governance/membership-review-security-audit",
  "membership_application.queue.read": "/membership-review?workflow=queue&from=technical-admin",
  "membership_application.details.read": "/membership-review?workflow=details&from=technical-admin",
  "membership_application.approve": "/membership-review?workflow=approve&from=technical-admin",
  "membership_application.reject": "/membership-review?workflow=reject&from=technical-admin",
};

export function technicalDirectorCapabilityDestination(
  permissionCode: TechnicalDirectorPermissionCode,
): string {
  return CAPABILITY_PATHS[permissionCode];
}
