import "server-only";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";

export type ReviewAction = "screening" | "approved" | "rejected";
export type ReviewAuditAction =
  | "membership_application.approved"
  | "membership_application.rejected"
  | "membership_application.screening.record";
export type ReviewFailureCategory =
  | "authorization_denied"
  | "eligibility_failed"
  | "consent_failed"
  | "invalid_state"
  | "concurrency_conflict"
  | "duplicate_operation"
  | "transaction_failed"
  | "request_invalid";

/** The privileged lookup is server-only; its internal ID is never returned to the browser. */
export async function resolveReviewTarget(
  reference: string,
  action: ReviewAction,
  actorAuthId: string,
): Promise<
  | { readonly kind: "permitted"; readonly applicationId: string }
  | { readonly kind: "denied" | "unavailable" }
> {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "resolve_membership_application_decision_target",
      { p_application_reference: reference, p_decision: action, p_actor_auth_id: actorAuthId },
    );
    if (error || typeof data !== "string")
      return { kind: error?.code === "42501" ? "denied" : "unavailable" };
    return { kind: "permitted", applicationId: data };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function appendReviewFailureAudit(input: {
  readonly actorAuthId: string;
  readonly reference: string | null;
  readonly action: ReviewAuditAction;
  readonly category: ReviewFailureCategory;
  readonly operationId: string;
}): Promise<void> {
  try {
    await createAdminSupabaseClient().rpc("record_membership_review_failure", {
      p_actor_auth_id: input.actorAuthId,
      p_application_reference: input.reference,
      p_action: input.action,
      p_failure_category: input.category,
      p_operation_id: input.operationId,
    });
  } catch {
    // Audit transport failure cannot change an already-denied/failed decision into success.
  }
}
