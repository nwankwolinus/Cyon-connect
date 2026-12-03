import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";

export { TD_PERMISSION_CEILING };
export const TD_OWNER_AUTH_UID = "5cb21e18-b2db-4729-a981-d080b52f936c";
export const TD_TARGET_EMAIL = "nwankwolinus9@gmail.com";
export const TD_PROJECT_REF = "crfcglxcsnmeovnipnko";
export const TD_PARISH_ID = "3f1937e0-5f82-44d9-b919-7189649763b2";
export const TD_PARISH_NAME = "SS Joachim and Anne Catholic Church, Ijegun Parish";

export type TdActivationDisclosure = {
  readonly targetAuthUid: typeof TD_OWNER_AUTH_UID;
  readonly targetEmail: typeof TD_TARGET_EMAIL;
  readonly parishId: typeof TD_PARISH_ID;
  readonly parishName: typeof TD_PARISH_NAME;
  readonly accountType: "non_member_executive";
  readonly permissionCeiling: typeof TD_PERMISSION_CEILING;
};

export type OwnerAuthIdentity = {
  readonly id: string;
  readonly email: string | null;
  readonly emailConfirmedAt: string | null | undefined;
  readonly bannedUntil: string | null;
};

export type OwnerActivationContext = {
  readonly appEnvironment: string | undefined;
  readonly projectRef: string | null;
  readonly identity: OwnerAuthIdentity | null;
  readonly now?: Date;
};

export type OwnerActivationAccess = "permitted" | "unauthenticated" | "denied" | "disabled";

/** Treat only a non-blank confirmation timestamp as evidence of a confirmed email. */
export function isEmailConfirmedTimestamp(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function ownerActivationAccess(context: OwnerActivationContext): OwnerActivationAccess {
  if (!context.identity) return "unauthenticated";
  if (context.appEnvironment !== "development" || context.projectRef !== TD_PROJECT_REF)
    return "disabled";
  const now = context.now ?? new Date();
  if (
    context.identity.id !== TD_OWNER_AUTH_UID ||
    context.identity.email !== TD_TARGET_EMAIL ||
    !isEmailConfirmedTimestamp(context.identity.emailConfirmedAt) ||
    (context.identity.bannedUntil !== null &&
      (!Number.isFinite(Date.parse(context.identity.bannedUntil)) ||
        Date.parse(context.identity.bannedUntil) > now.getTime()))
  ) {
    return "denied";
  }
  return "permitted";
}

export function projectRefFromSupabaseUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    const suffix = ".supabase.co";
    if (!url.hostname.endsWith(suffix)) return null;
    const reference = url.hostname.slice(0, -suffix.length);
    return /^[a-z0-9]{20}$/.test(reference) ? reference : null;
  } catch {
    return null;
  }
}

export function isVerifiedActivationResult(value: unknown): value is {
  accountId: string;
  appointmentId: string;
  permissionCodes: readonly string[];
  idempotent: boolean;
} {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  const expected = [...TD_PERMISSION_CEILING].sort();
  return (
    typeof result.accountId === "string" &&
    typeof result.appointmentId === "string" &&
    result.authIdentityConfirmed === true &&
    result.accountType === "non_member_executive" &&
    result.accountStatus === "active" &&
    result.memberId === null &&
    result.scopeId === TD_PARISH_ID &&
    result.positionCode === "technical_director" &&
    result.bootstrapConsumed === true &&
    result.provisioningHistoryPresent === true &&
    result.activationHistoryPresent === true &&
    result.authorityHistoryPresent === true &&
    result.ownerAuditPresent === true &&
    Array.isArray(result.permissionCodes) &&
    JSON.stringify(result.permissionCodes) === JSON.stringify(expected) &&
    typeof result.idempotent === "boolean"
  );
}
