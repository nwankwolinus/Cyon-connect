import type { TechnicalDirectorPermissionCode } from "@/shared/technical-director-permissions";

export type TechnicalDirectorWorkspaceContext = {
  readonly userEmail: string;
  readonly accountType: "non_member_executive";
  readonly accountStatus: "active";
  readonly appointmentReference: string;
  readonly assignedAt: string;
  readonly parishName: string;
  readonly permissionCodes: readonly TechnicalDirectorPermissionCode[];
};

export type TechnicalDirectorWorkspaceAccess =
  | { readonly kind: "permitted"; readonly context: TechnicalDirectorWorkspaceContext }
  | { readonly kind: "unauthenticated" | "not_technical_director" | "unavailable" };

export type TechnicalDirectorCapability = {
  readonly code: TechnicalDirectorPermissionCode;
  readonly label: string;
  readonly category: "Executive Governance" | "Safeguarding & Compliance" | "Security Audit";
  readonly description: string;
};

const PERMISSION_CATALOG: Record<
  TechnicalDirectorPermissionCode,
  Omit<TechnicalDirectorCapability, "code">
> = {
  "executive.role.assign": {
    label: "Assign executive roles",
    category: "Executive Governance",
    description: "Assign approved CYON parish executive appointments after verification.",
  },
  "executive.role.revoke": {
    label: "Revoke executive roles",
    category: "Executive Governance",
    description: "Revoke active CYON parish executive position assignments.",
  },
  "executive.permission.grant": {
    label: "Grant executive permissions",
    category: "Executive Governance",
    description: "Grant approved permissions within an executive role's ceiling.",
  },
  "executive.permission.revoke": {
    label: "Revoke executive permissions",
    category: "Executive Governance",
    description: "Revoke active executive permission grants.",
  },
  "executive.contingency.activate": {
    label: "Activate contingency authority",
    category: "Executive Governance",
    description: "Activate separately bounded platform contingency authority when authorized.",
  },
  "membership_application.guidance_consent.evidence.read": {
    label: "Inspect guidance consent evidence",
    category: "Safeguarding & Compliance",
    description: "Read protected minor guidance-consent evidence metadata.",
  },
  "membership_application.safeguarding.read": {
    label: "Read safeguarding information",
    category: "Safeguarding & Compliance",
    description: "Read purpose-limited parish safeguarding records.",
  },
  "membership_review_security_audit.read": {
    label: "Read membership review security audit",
    category: "Security Audit",
    description: "Inspect authorized parish-scoped membership review security audit events.",
  },
};

export function describeTechnicalDirectorPermissions(
  permissionCodes: readonly TechnicalDirectorPermissionCode[],
): readonly TechnicalDirectorCapability[] {
  return permissionCodes.map((code) => ({
    code,
    ...PERMISSION_CATALOG[code],
  }));
}

export function postLoginDestination(access: TechnicalDirectorWorkspaceAccess): string | null {
  if (access.kind === "permitted") return "/technical-director";
  if (access.kind === "unauthenticated") return "/applicant/sign-in";
  if (access.kind === "not_technical_director") return "/applicant";
  return null;
}
