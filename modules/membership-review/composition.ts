import "server-only";
import { z } from "zod";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { hasVerifiedReviewSession } from "./infrastructure/supabase-review-session";
import {
  appendReviewFailureAudit,
  resolveReviewTarget as resolveReviewTargetPrivileged,
  type ReviewAction,
  type ReviewAuditAction,
  type ReviewFailureCategory,
} from "./infrastructure/supabase-review-decision-audit";
import {
  applicationScreeningInputSchema,
  applicationDecisionInputSchema,
  reviewApplicationDetailSchema,
  reviewQueueItemSchema,
  reviewQueueQuerySchema,
} from "./domain/review";
import type {
  ReviewApplicationDetail,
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

export type ReviewAccessResult<T> =
  | { readonly kind: "permitted"; readonly value: T }
  | { readonly kind: "unauthenticated" | "denied" | "invalid" | "unavailable" };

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
  try {
    const auth = await authenticatedReviewClient();
    if (auth.kind !== "permitted") return auth;
    const { data, error } = await auth.client.rpc("get_membership_application_review_detail", {
      p_application_reference: reference,
    });
    if (error) {
      if (error.code === "42501") return { kind: "denied" };
      return { kind: "unavailable" };
    }
    if (data === null) return { kind: "denied" };
    const parsed = reviewApplicationDetailSchema.safeParse(data);
    return parsed.success ? { kind: "permitted", value: parsed.data } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export type ReviewMutationResult =
  | { readonly kind: "saved" }
  | { readonly kind: "unauthenticated" | "denied" | "invalid" | "conflict" | "unavailable" };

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
    const { error } = await target.client.rpc("record_membership_application_screening", {
      p_application_id: target.applicationId,
      p_outcome: parsed.data.outcome,
      p_rationale: parsed.data.rationale,
      p_evidence_reference: parsed.data.evidenceReference,
      p_operation_id: parsed.data.operationId,
    });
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
