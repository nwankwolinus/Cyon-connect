import "server-only";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";
import {
  logReviewServiceException,
  logReviewServiceFailure,
} from "./review-diagnostics";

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
    if (error) {
      logReviewServiceFailure("resolve_membership_application_decision_target", error);
      return { kind: error.code === "42501" ? "denied" : "unavailable" };
    }
    if (typeof data !== "string") {
      logReviewServiceFailure("resolve_membership_application_decision_target", {
        code: "invalid_response_shape",
      });
      return { kind: "unavailable" };
    }
    return { kind: "permitted", applicationId: data };
  } catch (error) {
    logReviewServiceException("resolve_membership_application_decision_target", error);
    return { kind: "unavailable" };
  }
}

export async function resolveReviewReadTarget(
  reference: string,
  actorAuthId: string,
): Promise<
  | { readonly kind: "permitted"; readonly applicationId: string }
  | { readonly kind: "denied" | "unavailable" }
> {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "resolve_membership_application_review_target",
      { p_application_reference: reference, p_actor_auth_id: actorAuthId },
    );
    if (error) {
      logReviewServiceFailure("resolve_membership_application_review_target", error);
      return { kind: error.code === "42501" ? "denied" : "unavailable" };
    }
    if (typeof data !== "string") {
      logReviewServiceFailure("resolve_membership_application_review_target", {
        code: "invalid_response_shape",
      });
      return { kind: "unavailable" };
    }
    return { kind: "permitted", applicationId: data };
  } catch (error) {
    logReviewServiceException("resolve_membership_application_review_target", error);
    return { kind: "unavailable" };
  }
}

export async function readReviewSupplement(reference: string, actorAuthId: string) {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "read_membership_application_review_supplement",
      { p_application_reference: reference, p_actor_auth_id: actorAuthId },
    );
    if (error) {
      logReviewServiceFailure("read_membership_application_review_supplement", error);
      return { kind: error.code === "42501" ? "denied" as const : "unavailable" as const };
    }
    if (!data) {
      logReviewServiceFailure("read_membership_application_review_supplement", {
        code: "empty_response",
      });
      return { kind: "unavailable" as const };
    }
    return { kind: "permitted" as const, value: data };
  } catch (error) {
    logReviewServiceException("read_membership_application_review_supplement", error);
    return { kind: "unavailable" as const };
  }
}

export async function resolveReviewPhotoPath(reference: string, actorAuthId: string) {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "resolve_membership_application_review_photo",
      { p_application_reference: reference, p_actor_auth_id: actorAuthId },
    );
    if (error) {
      logReviewServiceFailure("resolve_membership_application_review_photo", error);
      return { kind: error.code === "42501" ? "denied" as const : "unavailable" as const };
    }
    if (data === null) return { kind: "missing" as const };
    if (typeof data !== "string") {
      logReviewServiceFailure("resolve_membership_application_review_photo", {
        code: "invalid_response_shape",
      });
      return { kind: "unavailable" as const };
    }
    return { kind: "permitted" as const, objectPath: data };
  } catch (error) {
    logReviewServiceException("resolve_membership_application_review_photo", error);
    return { kind: "unavailable" as const };
  }
}

export async function searchReviewMemberMatches(
  reference: string,
  search: string,
  actorAuthId: string,
) {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "search_membership_review_member_matches",
      {
        p_application_reference: reference,
        p_search: search,
        p_actor_auth_id: actorAuthId,
      },
    );
    if (error) {
      logReviewServiceFailure("search_membership_review_member_matches", error);
      return { kind: error?.code === "42501" ? "denied" as const : "unavailable" as const };
    }
    if (!Array.isArray(data)) {
      logReviewServiceFailure("search_membership_review_member_matches", {
        code: "invalid_response_shape",
      });
      return { kind: "unavailable" as const };
    }
    return { kind: "permitted" as const, value: data };
  } catch (error) {
    logReviewServiceException("search_membership_review_member_matches", error);
    return { kind: "unavailable" as const };
  }
}

export async function resolveReviewMemberMatch(
  reference: string,
  memberReference: string,
  actorAuthId: string,
) {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc(
      "resolve_membership_review_member_match",
      {
        p_application_reference: reference,
        p_member_reference: memberReference,
        p_actor_auth_id: actorAuthId,
      },
    );
    if (error) {
      logReviewServiceFailure("resolve_membership_review_member_match", error);
      return {
        kind: error?.code === "42501" ? "denied" as const
          : error?.code === "23503" ? "invalid" as const
          : "unavailable" as const,
      };
    }
    if (typeof data !== "string") {
      logReviewServiceFailure("resolve_membership_review_member_match", {
        code: "invalid_response_shape",
      });
      return { kind: "unavailable" as const };
    }
    return { kind: "permitted" as const, memberId: data };
  } catch (error) {
    logReviewServiceException("resolve_membership_review_member_match", error);
    return { kind: "unavailable" as const };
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
