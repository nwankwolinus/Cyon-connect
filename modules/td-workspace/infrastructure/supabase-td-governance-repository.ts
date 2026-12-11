import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { resolveOperationalParish } from "@/infrastructure/organization/operational-parish";
import type { TechnicalDirectorGovernanceRepository } from "../application/governance-services";
import type {
  AuthorizationAuditEntry,
  ConsentEvidenceEntry,
  ContingencyStatus,
  GovernanceResult,
  GovernanceTarget,
  SafeguardingEntry,
} from "../application/governance-contracts";

type FailureOutcome = { readonly kind: "unauthenticated" | "denied" | "invalid" | "unavailable" };

type ClientFactory = () => Promise<SupabaseClient>;
type ParishResolver = () => Promise<{ readonly id: string }>;

const uuid = z.string().uuid();
const timestamp = z.string().min(1);
const targetSchema = z.object({
  account_id: uuid,
  auth_user_id: uuid,
  email: z.string().email(),
  account_type: z.enum(["member", "non_member_executive"]),
  member_id: uuid.nullable(),
  appointment_id: uuid.nullable(),
  position_code: z.string().nullable(),
  permission_codes: z.array(z.string()),
  permission_grants: z.array(
    z.object({
      grant_id: uuid,
      permission_code: z.string(),
      expires_at: timestamp.nullable(),
    }),
  ),
});
const evidenceSchema = z.object({
  evidence_reference: z.string(),
  recorded_by_auth_user_id: uuid,
  recorded_at: timestamp,
});
const safeguardingSchema = z.object({
  record_id: uuid,
  category: z.enum(["minor_protection", "welfare_concern", "other_approved"]),
  summary: z.string(),
  recorded_at: timestamp,
});
const auditSchema = z.object({
  audit_id: uuid,
  actor_auth_user_id: uuid.nullable(),
  actor_reference: z.string(),
  action_code: z.string(),
  resource_id: uuid.nullable(),
  occurred_at: timestamp,
});
const contingencySchema = z.object({
  delegation_id: uuid,
  target_account_id: uuid,
  starts_at: timestamp,
  expires_at: timestamp,
  allowed_actions: z.array(z.string()),
  allowed_permission_codes: z.array(z.string()),
  authorization_reference: z.string(),
  identity_verification_reference: z.string(),
  activated_at: timestamp,
  revoked_at: timestamp.nullable(),
});

function classify(error: { code?: string }): FailureOutcome {
  if (error.code === "42501") return { kind: "denied" };
  if (error.code === "22023") return { kind: "invalid" };
  return { kind: "unavailable" };
}

export function createSupabaseTechnicalDirectorGovernanceRepository(
  getClient: ClientFactory = createServerSupabaseClient,
  resolveParish: ParishResolver = resolveOperationalParish,
): TechnicalDirectorGovernanceRepository {
  async function parishId(): Promise<string | null> {
    try {
      return (await resolveParish()).id;
    } catch {
      return null;
    }
  }

  async function rpc<T>(
    fn: string,
    args: Record<string, unknown>,
  ): Promise<{ ok: true; data: T } | { ok: false; outcome: FailureOutcome }> {
    const client = await getClient();
    const { data, error } = await client.rpc(fn, args);
    if (error) return { ok: false, outcome: classify(error) };
    return { ok: true, data: data as T };
  }

  return {
    async listTargets(search): Promise<GovernanceResult<readonly GovernanceTarget[]>> {
      const scope = await parishId();
      if (!scope) return { kind: "unavailable" };
      const result = await rpc<unknown[]>("list_technical_director_governance_targets", {
        p_scope_id: scope,
        p_search: search ?? null,
        p_limit: 50,
      });
      if (!result.ok) return result.outcome;
      if (!Array.isArray(result.data)) return { kind: "unavailable" };
      const parsed = z.array(targetSchema).safeParse(result.data);
      if (!parsed.success) return { kind: "unavailable" };
      return {
        kind: "permitted",
        value: parsed.data.map((row) => ({
          accountId: row.account_id,
          authUserId: row.auth_user_id,
          email: row.email,
          accountType: row.account_type,
          memberId: row.member_id,
          appointmentId: row.appointment_id,
          positionCode: row.position_code,
          permissionCodes: row.permission_codes,
          permissionGrants: row.permission_grants.map((grant) => ({
            grantId: grant.grant_id,
            permissionCode: grant.permission_code,
            expiresAt: grant.expires_at,
          })),
        })),
      };
    },

    async assignRole(input) {
      const scope = await parishId();
      if (!scope) return { kind: "unavailable" };
      const result = await rpc("assign_cyon_executive_role", {
        p_target_account_id: input.accountId,
        p_position_code: input.positionCode,
        p_scope_id: scope,
        p_appointment_reference: input.appointmentReference,
      });
      return result.ok ? { kind: "permitted", value: result.data } : result.outcome;
    },

    async revokeRole(input) {
      const result = await rpc("revoke_cyon_executive_role", {
        p_appointment_id: input.appointmentId,
        p_reason_reference: input.reasonReference,
      });
      return result.ok ? { kind: "permitted", value: result.data } : result.outcome;
    },

    async grantPermission(input) {
      const scope = await parishId();
      if (!scope) return { kind: "unavailable" };
      const result = await rpc("grant_cyon_executive_permission", {
        p_target_account_id: input.accountId,
        p_permission_code: input.permissionCode,
        p_scope_id: scope,
        p_grant_reference: input.grantReference,
        p_expires_at: input.expiresAt ?? null,
      });
      return result.ok ? { kind: "permitted", value: result.data } : result.outcome;
    },

    async revokePermission(input) {
      const result = await rpc("revoke_cyon_executive_permission", {
        p_grant_id: input.grantId,
        p_reason_reference: input.reasonReference,
      });
      return result.ok ? { kind: "permitted", value: result.data } : result.outcome;
    },

    async readConsentEvidence(
      applicationId,
    ): Promise<GovernanceResult<readonly ConsentEvidenceEntry[]>> {
      const result = await rpc<unknown[]>("read_application_guidance_consent_evidence", {
        p_application_id: applicationId,
      });
      if (!result.ok) return result.outcome;
      const parsed = z.array(evidenceSchema).safeParse(result.data);
      if (!parsed.success) return { kind: "unavailable" };
      return {
        kind: "permitted",
        value: parsed.data.map((row) => ({
          evidenceReference: row.evidence_reference,
          recordedByAuthUserId: row.recorded_by_auth_user_id,
          recordedAt: row.recorded_at,
        })),
      };
    },

    async readSafeguarding(applicationId): Promise<GovernanceResult<readonly SafeguardingEntry[]>> {
      const result = await rpc<unknown[]>("read_membership_application_safeguarding", {
        p_application_id: applicationId,
        p_limit: 50,
      });
      if (!result.ok) return result.outcome;
      const parsed = z.array(safeguardingSchema).safeParse(result.data);
      if (!parsed.success) return { kind: "unavailable" };
      return {
        kind: "permitted",
        value: parsed.data.map((row) => ({
          recordId: row.record_id,
          category: row.category,
          summary: row.summary,
          recordedAt: row.recorded_at,
        })),
      };
    },

    async readAudit(input): Promise<GovernanceResult<readonly AuthorizationAuditEntry[]>> {
      const scope = await parishId();
      if (!scope) return { kind: "unavailable" };
      const result = await rpc<unknown[]>("read_membership_authorization_audit_page", {
        p_scope_id: scope,
        p_action_code: input.actionCode ?? null,
        p_before: input.before ?? null,
        p_limit: input.limit,
      });
      if (!result.ok) return result.outcome;
      const parsed = z.array(auditSchema).safeParse(result.data);
      if (!parsed.success) return { kind: "unavailable" };
      return {
        kind: "permitted",
        value: parsed.data.map((row) => ({
          auditId: row.audit_id,
          actorAuthUserId: row.actor_auth_user_id,
          actorReference: row.actor_reference,
          actionCode: row.action_code,
          resourceId: row.resource_id,
          occurredAt: row.occurred_at,
        })),
      };
    },

    async getContingencyStatus(): Promise<GovernanceResult<readonly ContingencyStatus[]>> {
      const scope = await parishId();
      if (!scope) return { kind: "unavailable" };
      const result = await rpc<unknown[]>("get_platform_admin_contingency_status", {
        p_scope_id: scope,
      });
      if (!result.ok) return result.outcome;
      const parsed = z.array(contingencySchema).safeParse(result.data);
      if (!parsed.success) return { kind: "unavailable" };
      return {
        kind: "permitted",
        value: parsed.data.map((row) => ({
          delegationId: row.delegation_id,
          targetAccountId: row.target_account_id,
          startsAt: row.starts_at,
          expiresAt: row.expires_at,
          allowedActions: row.allowed_actions,
          allowedPermissionCodes: row.allowed_permission_codes,
          authorizationReference: row.authorization_reference,
          identityVerificationReference: row.identity_verification_reference,
          activatedAt: row.activated_at,
          revokedAt: row.revoked_at,
        })),
      };
    },
  };
}
