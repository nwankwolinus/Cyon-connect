import "server-only";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { getSupabaseUrl } from "@/infrastructure/config/public";
import {
  isVerifiedActivationResult,
  ownerActivationAccess,
  projectRefFromSupabaseUrl,
  TD_PARISH_ID,
  TD_PARISH_NAME,
  TD_PERMISSION_CEILING,
  TD_PROJECT_REF,
  TD_TARGET_EMAIL,
  type OwnerActivationAccess,
  type TdActivationDisclosure,
} from "../application/owner-activation";

export type OwnerActivationPageState =
  | { readonly kind: "permitted"; readonly ownerEmail: string; readonly ownerUid: string }
  | { readonly kind: "unauthenticated" | "denied" | "disabled" };

export type OwnerActivationOutcome =
  | {
      readonly kind: "verified";
      readonly accountId: string;
      readonly appointmentId: string;
      readonly permissionCodes: readonly string[];
      readonly idempotent: boolean;
    }
  | { readonly kind: "unauthenticated" | "denied" | "disabled" | "unavailable" };

function mapIdentity(
  user: {
    id: string;
    email?: string;
    email_confirmed_at?: string;
    banned_until?: string;
  } | null,
) {
  return user
    ? {
        id: user.id,
        email: user.email ?? null,
        emailConfirmedAt: user.email_confirmed_at ?? null,
        bannedUntil: user.banned_until ?? null,
      }
    : null;
}

async function getOwnerContext(): Promise<{
  access: OwnerActivationAccess;
  ownerEmail: string | null;
}> {
  try {
    const url = getSupabaseUrl();
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getUser();
    if (error) return { access: "unauthenticated", ownerEmail: null };
    const identity = mapIdentity(data.user);
    return {
      access: ownerActivationAccess({
        appEnvironment: process.env.APP_ENV,
        projectRef: projectRefFromSupabaseUrl(url),
        identity,
      }),
      ownerEmail: identity?.email ?? null,
    };
  } catch {
    return { access: "disabled", ownerEmail: null };
  }
}

export async function getOwnerActivationPageState(): Promise<OwnerActivationPageState> {
  const context = await getOwnerContext();
  if (context.access !== "permitted") return { kind: context.access };
  return {
    kind: "permitted",
    ownerEmail: context.ownerEmail ?? TD_TARGET_EMAIL,
    ownerUid: "5cb21e18-b2db-4729-a981-d080b52f936c",
  };
}

export async function activateTechnicalDirectorAsOwner(
  operationId: string,
): Promise<OwnerActivationOutcome> {
  const context = await getOwnerContext();
  if (context.access !== "permitted") return { kind: context.access };

  try {
    const projectRef = projectRefFromSupabaseUrl(getSupabaseUrl());
    if (projectRef !== TD_PROJECT_REF) return { kind: "disabled" };

    const admin = createAdminSupabaseClient();
    const { data: activationData, error: activationError } = await admin.rpc(
      "activate_initial_technical_director_as_owner",
      {
        p_owner_auth_user_id: "5cb21e18-b2db-4729-a981-d080b52f936c",
        p_project_ref: TD_PROJECT_REF,
        p_operation_id: operationId,
      },
    );
    if (activationError || !Array.isArray(activationData) || activationData.length !== 1)
      return { kind: "unavailable" };

    const row = activationData[0] as Record<string, unknown>;
    const { data: verificationData, error: verificationError } = await admin.rpc(
      "verify_initial_technical_director_owner_activation",
      {
        p_owner_auth_user_id: "5cb21e18-b2db-4729-a981-d080b52f936c",
        p_project_ref: TD_PROJECT_REF,
      },
    );
    if (verificationError || !Array.isArray(verificationData) || verificationData.length !== 1)
      return { kind: "unavailable" };
    const verification = verificationData[0] as Record<string, unknown>;
    const result = {
      ...verification,
      positionCode: verification.position_code,
      authIdentityConfirmed: verification.auth_identity_confirmed,
      accountId: verification.account_id,
      appointmentId: verification.appointment_id,
      permissionCodes: verification.permission_codes,
      accountType: verification.account_type,
      accountStatus: verification.account_status,
      memberId: verification.member_id,
      scopeId: verification.scope_id,
      bootstrapConsumed: verification.bootstrap_consumed,
      provisioningHistoryPresent: verification.provisioning_history_present,
      activationHistoryPresent: verification.activation_history_present,
      authorityHistoryPresent: verification.authority_history_present,
      ownerAuditPresent: verification.owner_audit_present,
      idempotent: row.idempotent,
    };
    if (
      verification.owner_auth_user_id !== "5cb21e18-b2db-4729-a981-d080b52f936c" ||
      verification.target_auth_user_id !== "5cb21e18-b2db-4729-a981-d080b52f936c" ||
      verification.target_email !== TD_TARGET_EMAIL ||
      verification.project_ref !== TD_PROJECT_REF ||
      !isVerifiedActivationResult(result) ||
      row.account_id !== result.accountId ||
      row.appointment_id !== result.appointmentId ||
      row.account_type !== "non_member_executive" ||
      row.account_status !== "active" ||
      row.member_id !== null ||
      row.scope_id !== TD_PARISH_ID ||
      JSON.stringify(row.permission_codes) !== JSON.stringify([...TD_PERMISSION_CEILING].sort())
    ) {
      return { kind: "unavailable" };
    }
    if ((await getOwnerContext()).access !== "permitted") return { kind: "unavailable" };
    return {
      kind: "verified",
      accountId: result.accountId,
      appointmentId: result.appointmentId,
      permissionCodes: result.permissionCodes,
      idempotent: result.idempotent,
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export const technicalDirectorActivationDisclosure = {
  targetAuthUid: "5cb21e18-b2db-4729-a981-d080b52f936c",
  targetEmail: TD_TARGET_EMAIL,
  parishId: TD_PARISH_ID,
  parishName: TD_PARISH_NAME,
  accountType: "non_member_executive" as const,
  permissionCeiling: TD_PERMISSION_CEILING,
} satisfies TdActivationDisclosure;
