import "server-only";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";
import type {
  AccountProvisioningRepository,
  ClaimedProvisioningJob,
  ReconciliationOutcome,
} from "../application/process-account-provisioning";

export function createSupabaseAccountProvisioningRepository(): AccountProvisioningRepository & {
  consumeRequest(requestId: string, acceptedUntil: string): Promise<boolean>;
} {
  return {
    async consumeRequest(requestId, acceptedUntil) {
      const { data, error } = await createAdminSupabaseClient().rpc(
        "consume_account_provisioning_request",
        {
          p_request_id: requestId,
          p_accepted_until: acceptedUntil,
        },
      );
      if (error) throw new Error("provisioning_replay_check_unavailable");
      return data === true;
    },

    async claimJobs(limit, leaseSeconds): Promise<readonly ClaimedProvisioningJob[]> {
      const { data, error } = await createAdminSupabaseClient().rpc(
        "claim_approved_member_provisioning_jobs",
        {
          p_limit: limit,
          p_lease_seconds: leaseSeconds,
        },
      );
      if (error) throw new Error("provisioning_claim_unavailable");
      if (!Array.isArray(data)) return [];
      const jobs: ClaimedProvisioningJob[] = [];
      for (const row of data) {
        if (
          row &&
          typeof row.application_id === "string" &&
          typeof row.approved_by_auth_id === "string" &&
          typeof row.claim_token === "string" &&
          typeof row.attempt_count === "number" &&
          (row.status === "pending" || row.status === "linked" || row.status === "failed")
        ) {
          jobs.push({
            applicationId: row.application_id,
            approvedByAuthId: row.approved_by_auth_id,
            claimToken: row.claim_token,
            attemptCount: row.attempt_count,
            status: row.status,
          });
        }
      }
      return jobs;
    },

    async reconcile(
      applicationId,
      actorAuthId,
      projectRef,
      claimToken,
    ): Promise<ReconciliationOutcome> {
      const { data, error } = await createAdminSupabaseClient().rpc(
        "provision_claimed_member_account",
        {
          p_application_id: applicationId,
          p_actor_auth_id: actorAuthId,
          p_project_ref: projectRef,
          p_claim_token: claimToken,
        },
      );
      if (error || !Array.isArray(data) || data.length !== 1) {
        throw new Error("provisioning_reconcile_unavailable");
      }
      const row = data[0] as {
        provisioning_status?: unknown;
        account_status?: unknown;
        error_code?: unknown;
        was_already_active?: unknown;
      };
      if (row.error_code === "claim_lost") {
        return { kind: "claim_lost" };
      }
      if (row.provisioning_status === "active" && row.account_status === "active") {
        return { kind: "active", wasAlreadyActive: row.was_already_active === true };
      }
      if (
        row.provisioning_status === "blocked_missing_identity" ||
        row.provisioning_status === "blocked_unconfirmed_email" ||
        row.provisioning_status === "blocked_account_conflict"
      ) {
        return { kind: "blocked" };
      }
      if (row.provisioning_status === "exhausted") {
        return { kind: "exhausted" };
      }
      return { kind: "failed" };
    },

    async releaseClaim(applicationId, claimToken, errorCode) {
      const { error } = await createAdminSupabaseClient().rpc(
        "release_approved_member_provisioning_claim",
        {
          p_application_id: applicationId,
          p_claim_token: claimToken,
          p_error_code: errorCode ?? null,
        },
      );
      if (error) throw new Error("provisioning_release_unavailable");
    },
  };
}
