import {
  isEmailConfirmedTimestamp,
  projectRefFromSupabaseUrl,
  TD_OWNER_AUTH_UID,
  TD_PROJECT_REF,
  TD_TARGET_EMAIL,
} from "./owner-activation";

export type OwnerIdentityDiagnostic = {
  readonly authenticated_uid_matches: boolean;
  readonly authenticated_email_matches: boolean;
  readonly email_confirmed: boolean;
  readonly account_not_banned: boolean;
  readonly project_ref_matches: boolean;
  readonly app_env_is_development: boolean;
  readonly diagnostic_status: "checks_passed" | "checks_failed";
};

export type OwnerIdentityDiagnosticInput = {
  readonly authenticatedUid: string;
  readonly authenticatedEmail: string | null;
  readonly emailConfirmedAt: string | null | undefined;
  readonly bannedUntil: string | null;
  readonly supabaseUrl: string;
  readonly appEnvironment: string | undefined;
  readonly now?: Date;
};

/** Produces only Boolean checks and a generic status; identity values stay server-side. */
export function evaluateOwnerIdentityDiagnostic(
  input: OwnerIdentityDiagnosticInput,
): OwnerIdentityDiagnostic {
  const now = input.now ?? new Date();
  const banUntil = input.bannedUntil === null ? null : Date.parse(input.bannedUntil);
  const checks = {
    authenticated_uid_matches: input.authenticatedUid === TD_OWNER_AUTH_UID,
    authenticated_email_matches: input.authenticatedEmail === TD_TARGET_EMAIL,
    email_confirmed: isEmailConfirmedTimestamp(input.emailConfirmedAt),
    account_not_banned:
      input.bannedUntil === null ||
      (banUntil !== null && Number.isFinite(banUntil) && banUntil <= now.getTime()),
    project_ref_matches: projectRefFromSupabaseUrl(input.supabaseUrl) === TD_PROJECT_REF,
    app_env_is_development: input.appEnvironment === "development",
  };

  return {
    ...checks,
    diagnostic_status: Object.values(checks).every(Boolean) ? "checks_passed" : "checks_failed",
  };
}
