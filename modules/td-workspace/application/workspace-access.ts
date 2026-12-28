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
  readonly category:
    "Executive Governance" | "Membership Review" | "Safeguarding & Compliance" | "Security Audit";
  readonly description: string;
  readonly availability: "Available" | "Authorisation required" | "Server-controlled";
  readonly additionalRequiredPermissions: readonly TechnicalDirectorPermissionCode[];
};

const PERMISSION_CATALOG: Record<
  TechnicalDirectorPermissionCode,
  Omit<TechnicalDirectorCapability, "code" | "additionalRequiredPermissions">
> = {
  "executive.role.assign": {
    label: "Assign executive roles",
    category: "Executive Governance",
    description: "Assign approved CYON parish executive appointments after verification.",
    availability: "Available",
  },
  "executive.role.revoke": {
    label: "Revoke executive roles",
    category: "Executive Governance",
    description: "Revoke active CYON parish executive position assignments.",
    availability: "Available",
  },
  "executive.permission.grant": {
    label: "Grant executive permissions",
    category: "Executive Governance",
    description: "Grant approved permissions within an executive role's ceiling.",
    availability: "Available",
  },
  "executive.permission.revoke": {
    label: "Revoke executive permissions",
    category: "Executive Governance",
    description: "Revoke active executive permission grants.",
    availability: "Available",
  },
  "executive.contingency.activate": {
    label: "Activate contingency authority",
    category: "Executive Governance",
    description: "Activate separately bounded platform contingency authority when authorized.",
    availability: "Server-controlled",
  },
  "membership_application.guidance_consent.evidence.read": {
    label: "Inspect guidance consent evidence",
    category: "Safeguarding & Compliance",
    description: "Read protected minor guidance-consent evidence metadata.",
    availability: "Available",
  },
  "membership_application.safeguarding.read": {
    label: "Read safeguarding information",
    category: "Safeguarding & Compliance",
    description: "Read purpose-limited parish safeguarding records.",
    availability: "Available",
  },
  "membership_review_security_audit.read": {
    label: "Read membership review security audit",
    category: "Security Audit",
    description: "Inspect authorized parish-scoped membership review security audit events.",
    availability: "Available",
  },
  "membership_application.queue.read": {
    label: "Review membership application queue",
    category: "Membership Review",
    description: "View pending membership applications within the authorised parish.",
    availability: "Available",
  },
  "membership_application.details.read": {
    label: "Review membership application details",
    category: "Membership Review",
    description: "Open an individual application within the authorised parish.",
    availability: "Available",
  },
  "membership_application.approve": {
    label: "Approve membership applications",
    category: "Membership Review",
    description:
      "Approve an eligible application through the existing lifecycle and audit controls.",
    availability: "Available",
  },
  "membership_application.reject": {
    label: "Reject membership applications",
    category: "Membership Review",
    description: "Reject an application with a mandatory reason and append-only history.",
    availability: "Available",
  },
};

export function describeTechnicalDirectorPermissions(
  permissionCodes: readonly TechnicalDirectorPermissionCode[],
): readonly TechnicalDirectorCapability[] {
  const granted = new Set(permissionCodes);
  return permissionCodes.map((code) => {
    const capability = PERMISSION_CATALOG[code];
    const additionalRequiredPermissions = additionalWorkflowPermissions(code);
    const missingAdditionalPermissions = additionalRequiredPermissions.filter(
      (required) => !granted.has(required),
    );
    return {
      code,
      ...capability,
      additionalRequiredPermissions,
      availability:
        capability.availability === "Server-controlled"
          ? "Server-controlled"
          : missingAdditionalPermissions.length > 0
            ? "Authorisation required"
            : "Available",
    };
  });
}

function additionalWorkflowPermissions(
  code: TechnicalDirectorPermissionCode,
): readonly TechnicalDirectorPermissionCode[] {
  switch (code) {
    case "membership_application.details.read":
      return ["membership_application.queue.read"];
    case "membership_application.approve":
      return ["membership_application.queue.read", "membership_application.details.read"];
    case "membership_application.reject":
      return ["membership_application.queue.read", "membership_application.details.read"];
    default:
      return [];
  }
}

export function postLoginDestination(access: TechnicalDirectorWorkspaceAccess): string | null {
  if (access.kind === "permitted") return "/technical-director";
  if (access.kind === "unauthenticated") return "/applicant/sign-in";
  if (access.kind === "not_technical_director") return "/applicant";
  return null;
}
