import "server-only";
import { z } from "zod";
import { createConsoleLogger } from "@/infrastructure/logging/console-logger";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import {
  appendReviewFailureAudit,
  readReviewSupplement,
  resolveReviewMemberMatch as resolveReviewMemberMatchPrivileged,
  resolveReviewPhotoPath as resolveReviewPhotoPathPrivileged,
  resolveReviewTarget as resolveReviewTargetPrivileged,
  searchReviewMemberMatches as searchReviewMemberMatchesPrivileged,
  type ReviewAction,
  type ReviewAuditAction,
  type ReviewFailureCategory,
} from "./infrastructure/supabase-review-decision-audit";
import {
  logReviewServiceException,
  logReviewServiceFailure,
} from "./infrastructure/review-diagnostics";
export { logReviewServiceException, logReviewServiceFailure };
import { hasVerifiedReviewSession } from "./infrastructure/supabase-review-session";
import {
  applicationScreeningInputSchema,
  applicationDecisionInputSchema,
  reviewApplicationDetailSchema,
  reviewApplicationSupplementSchema,
  reviewQueueItemSchema,
  reviewMemberMatchSchema,
  reviewQueueQuerySchema,
} from "./domain/review";
import type {
  ReviewApplicationDetail,
  ReviewApplicationSupplement,
  ReviewMemberMatch,
  ReviewQueueItem,
  ReviewQueueQuery,
  ReviewQueuePage,
} from "./application/review-contracts";

const cursorSchema = z
  .object({
    submittedAt: z.string().datetime({ offset: true }),
    reference: z.string().uuid(),
  })
  .strict();

const logger = createConsoleLogger({ module: "membership-review" });

export type ReviewAccessResult<T> =
  | { readonly kind: "permitted"; readonly value: T }
  | {
      readonly kind: "unauthenticated" | "denied" | "not_found" | "invalid" | "unavailable";
    };

export type MembershipReviewCapabilities = {
  readonly canReadDetails: boolean;
  readonly canApprove: boolean;
  readonly canReject: boolean;
};

async function authenticatedReviewClient() {
  if (!(await hasVerifiedReviewSession())) return { kind: "unauthenticated" as const };
  return { kind: "permitted" as const, client: await createServerSupabaseClient() };
}

export async function canReadMembershipReviewQueue(): Promise<boolean> {
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return false;
    const { data, error } = await auth.client.rpc("can_read_membership_application_review_queue");
    return !error && data === true;
  } catch {
    return false;
  }
}

export async function getMembershipReviewQueue(
  input: unknown,
): Promise<ReviewAccessResult<ReviewQueuePage>> {
  const parsed = reviewQueueQuerySchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid" };

  let after: z.infer<typeof cursorSchema> | null = null;
  if (parsed.data.cursor) {
    try {
      const decoded = Buffer.from(parsed.data.cursor, "base64url").toString("utf8");
      const candidate = cursorSchema.safeParse(JSON.parse(decoded));
      if (!candidate.success) return { kind: "invalid" };
      after = candidate.data;
    } catch {
      return { kind: "invalid" };
    }
  }

  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    const { data, error } = await auth.client.rpc("list_membership_application_review_queue", {
      p_status: parsed.data.status ?? null,
      p_search: parsed.data.search || null,
      p_after_submitted_at: after?.submittedAt ?? null,
      p_after_reference: after?.reference ?? null,
      p_limit: parsed.data.limit + 1,
    });
    if (error) {
      if (error.code === "42501") return { kind: "denied" };
      if (error.code === "22023") return { kind: "invalid" };
      return { kind: "unavailable" };
    }
    if (!Array.isArray(data)) return { kind: "unavailable" };

    const parsedItems = data.map((row) =>
      reviewQueueItemSchema.safeParse({
        applicationReference: row.application_reference,
        submittedAt: row.submitted_at,
        status: row.application_status,
        applicantName: row.applicant_name,
        screeningOutcome: row.screening_outcome,
        isResubmission: row.is_resubmission,
        consentGate: row.consent_gate,
      }),
    );
    if (parsedItems.some((item) => !item.success)) return { kind: "unavailable" };
    const items = parsedItems.map(
      (item) => (item as { success: true; data: ReviewQueueItem }).data,
    );
    const hasMore = items.length > parsed.data.limit;
    const pageItems = items.slice(0, parsed.data.limit);
    const last = pageItems.at(-1);
    const nextCursor =
      hasMore && last
        ? Buffer.from(
            JSON.stringify({ submittedAt: last.submittedAt, reference: last.applicationReference }),
            "utf8",
          ).toString("base64url")
        : null;
    return { kind: "permitted", value: { items: pageItems, nextCursor } };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function getMembershipReviewApplicationDetail(
  reference: string,
): Promise<ReviewAccessResult<ReviewApplicationDetail>> {
  if (!z.string().uuid().safeParse(reference).success) return { kind: "invalid" };
  let operation = "review_session";
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    operation = "get_membership_application_review_detail";
    const { data, error } = await auth.client.rpc("get_membership_application_review_detail", {
      p_application_reference: reference,
    });
    if (error) {
      logReviewServiceFailure(operation, error);
      if (error.code === "42501") return { kind: "denied" };
      return { kind: "unavailable" };
    }
    if (data === null) return { kind: "not_found" };
    const parsed = reviewApplicationDetailSchema.safeParse(data);
    if (!parsed.success) {
      logger.error("membership review detail response failed validation", {
        operation,
        errorCode: "invalid_response_shape",
        errorMessage: parsed.error.issues.map((issue) => issue.path.join(".")).join(",").slice(0, 300),
      });
      return { kind: "unavailable" };
    }
    return { kind: "permitted", value: parsed.data };
  } catch (error) {
    logReviewServiceException(operation, error);
    return { kind: "unavailable" };
  }
}

export async function getMembershipReviewCapabilities(
  reference: string,
): Promise<ReviewAccessResult<MembershipReviewCapabilities>> {
  if (!z.string().uuid().safeParse(reference).success) return { kind: "invalid" };
  try {
    const [approve, reject] = await Promise.all([
      resolveDecisionTarget(reference, "approved"),
      resolveDecisionTarget(reference, "rejected"),
    ]);
    if (approve.kind === "unauthenticated" || reject.kind === "unauthenticated")
      return { kind: "unauthenticated" };
    if (
      approve.kind === "unavailable" ||
      reject.kind === "unavailable" ||
      approve.kind === "invalid" ||
      reject.kind === "invalid"
    ) {
      return { kind: "unavailable" };
    }
    return {
      kind: "permitted",
      value: {
        canReadDetails: true,
        canApprove: approve.kind === "permitted",
        canReject: reject.kind === "permitted",
      },
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function getMembershipReviewSupplement(
  reference: string,
): Promise<ReviewAccessResult<ReviewApplicationSupplement>> {
  if (!z.string().uuid().safeParse(reference).success) return { kind: "invalid" };
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    const { data: identity } = await auth.client.auth.getUser();
    if (!identity.user?.id) return { kind: "unauthenticated" };
    const result = await readReviewSupplement(reference, identity.user.id);
    if (result.kind !== "permitted") return { kind: result.kind };
    const parsed = reviewApplicationSupplementSchema.safeParse(result.value);
    return parsed.success
      ? { kind: "permitted", value: parsed.data }
      : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function getMembershipReviewPhotoPath(reference: string) {
  if (!z.string().uuid().safeParse(reference).success) return { kind: "invalid" as const };
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    const { data: identity } = await auth.client.auth.getUser();
    if (!identity.user?.id) return { kind: "unauthenticated" as const };
    return resolveReviewPhotoPathPrivileged(reference, identity.user.id);
  } catch {
    return { kind: "unavailable" as const };
  }
}

export async function searchMembershipReviewMemberMatches(
  reference: string,
  search: string,
): Promise<ReviewAccessResult<readonly ReviewMemberMatch[]>> {
  if (!z.string().uuid().safeParse(reference).success) return { kind: "invalid" };
  const query = search.trim();
  if (query.length < 2 || query.length > 100) return { kind: "invalid" };
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    const { data: identity } = await auth.client.auth.getUser();
    if (!identity.user?.id) return { kind: "unauthenticated" };
    const result = await searchReviewMemberMatchesPrivileged(
      reference,
      query,
      identity.user.id,
    );
    if (result.kind !== "permitted") return { kind: result.kind };
    const matches = result.value.map((row) =>
      reviewMemberMatchSchema.safeParse({
        memberReference: row.member_reference,
        memberName: row.member_name,
        associatedAt: row.associated_at,
      }),
    );
    if (matches.some((match) => !match.success)) return { kind: "unavailable" };
    return {
      kind: "permitted",
      value: matches.map(
        (match) => (match as { success: true; data: ReviewMemberMatch }).data,
      ),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function resolveMembershipReviewMemberMatch(
  reference: string,
  memberReference: string,
): Promise<
  | { readonly kind: "permitted"; readonly memberId: string }
  | Exclude<ReviewMutationResult, { readonly kind: "saved" }>
> {
  if (
    !z.string().uuid().safeParse(reference).success ||
    !z.string().uuid().safeParse(memberReference).success
  ) {
    return { kind: "invalid" };
  }
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    const { data: identity } = await auth.client.auth.getUser();
    if (!identity.user?.id) return { kind: "unauthenticated" };
    return await resolveReviewMemberMatchPrivileged(reference, memberReference, identity.user.id);
  } catch {
    return { kind: "unavailable" };
  }
}

export type ReviewMutationResult =
  | { readonly kind: "saved" }
  | {
      readonly kind:
        | "unauthenticated"
        | "denied"
        | "not_found"
        | "invalid"
        | "conflict"
        | "unavailable";
    };

export function validateReviewDecisionInput(input: unknown) {
  return applicationDecisionInputSchema.safeParse(input);
}

async function resolveDecisionTarget(reference: string, action: ReviewAction) {
  if (!z.string().uuid().safeParse(reference).success) return { kind: "invalid" as const };
  const auth = await authenticatedReviewClient();
  if (auth.kind !== "permitted") return auth;
  const { data: identity } = await auth.client.auth.getUser();
  if (!identity.user?.id) return { kind: "unauthenticated" as const };
  const target = await resolveReviewTargetPrivileged(reference, action, identity.user.id);
  if (target.kind !== "permitted") return target;
  return { kind: "permitted" as const, client: auth.client, applicationId: target.applicationId };
}

export async function recordMembershipApplicationScreening(
  reference: string,
  input: unknown,
): Promise<ReviewMutationResult> {
  const parsed = applicationScreeningInputSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid" };
  try {
    const target = await resolveDecisionTarget(reference, "screening");
    if (target.kind !== "permitted") {
      if (target.kind === "denied") {
        await recordReviewFailure(
          reference,
          parsed.data.operationId,
          "membership_application.screening.record",
          "authorization_denied",
        );
      }
      return target;
    }
    let { error } = await target.client.rpc("record_membership_application_screening", {
      p_application_id: target.applicationId,
      p_outcome: parsed.data.outcome,
      p_rationale: parsed.data.rationale,
      p_evidence_reference: parsed.data.evidenceReference,
      p_operation_id: parsed.data.operationId,
      p_matched_member_id: parsed.data.matchedMemberId,
    });
    if (error?.code === "PGRST202" && parsed.data.matchedMemberId === null) {
      logReviewServiceFailure(
        "record_membership_application_screening (matched-member contract)",
        error,
      );
      ({ error } = await target.client.rpc("record_membership_application_screening", {
        p_application_id: target.applicationId,
        p_outcome: parsed.data.outcome,
        p_rationale: parsed.data.rationale,
        p_evidence_reference: parsed.data.evidenceReference,
        p_operation_id: parsed.data.operationId,
      }));
    }
    if (!error) return { kind: "saved" };
    if (error.code === "42501") {
      await recordReviewFailure(
        reference,
        parsed.data.operationId,
        "membership_application.screening.record",
        "authorization_denied",
      );
      return { kind: "denied" };
    }
    if (error.code === "23505" || error.code === "40001" || error.code === "23514") {
      await recordReviewFailure(
        reference,
        parsed.data.operationId,
        "membership_application.screening.record",
        error.code === "23505" ? "duplicate_operation" : "concurrency_conflict",
      );
      return { kind: "conflict" };
    }
    await recordReviewFailure(
      reference,
      parsed.data.operationId,
      "membership_application.screening.record",
      "transaction_failed",
    );
    return { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function recordReviewFailure(
  reference: string,
  operationId: string,
  action: ReviewAuditAction,
  category: ReviewFailureCategory,
): Promise<void> {
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return;
    const { data } = await auth.client.auth.getUser();
    if (!data.user?.id) return;
    await appendReviewFailureAudit({
      actorAuthId: data.user.id,
      reference: z.string().uuid().safeParse(reference).success ? reference : null,
      action,
      category,
      operationId,
    });
  } catch {
    // Audit failure must never turn a denied action into success or expose details.
  }
}

export async function resolveMembershipApplicationDecisionTarget(
  reference: string,
  decision: "approved" | "rejected",
): Promise<
  | { readonly kind: "permitted"; readonly applicationId: string }
  | Exclude<ReviewMutationResult, { readonly kind: "saved" }>
> {
  try {
    const target = await resolveDecisionTarget(reference, decision);
    return target.kind === "permitted"
      ? { kind: "permitted", applicationId: target.applicationId }
      : target;
  } catch {
    return { kind: "unavailable" };
  }
}

export function parseReviewQueueQuery(params: URLSearchParams): ReviewQueueQuery | null {
  const rawLimit = params.get("limit");
  const result = reviewQueueQuerySchema.safeParse({
    status: params.get("status") ?? undefined,
    search: params.get("search") ?? undefined,
    limit: rawLimit === null ? undefined : Number(rawLimit),
    cursor: params.get("cursor") ?? undefined,
  });
  return result.success ? result.data : null;
}
