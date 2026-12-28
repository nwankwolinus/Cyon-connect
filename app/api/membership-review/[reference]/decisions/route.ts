import { NextResponse } from "next/server";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { decideMembershipApplication } from "@/modules/membership-application/composition";
import {
  getMembershipReviewCapabilities,
  recordMembershipApplicationScreening,
  recordReviewFailure,
  resolveMembershipReviewMemberMatch,
  resolveMembershipApplicationDecisionTarget,
  validateReviewDecisionInput,
} from "@/modules/membership-review/composition";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store", vary: "cookie" };
const maxBodyBytes = 16 * 1024;

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  if (!hasTrustedAppOrigin(request))
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers },
    );
  const bodyText = await readBoundedRequestBody(request, maxBodyBytes);
  if (bodyText.kind === "too_large")
    return NextResponse.json(
      { message: "Decision request is too large." },
      { status: 413, headers },
    );
  if (bodyText.kind === "invalid")
    return NextResponse.json({ message: "Invalid decision request." }, { status: 400, headers });
  let body: unknown;
  try {
    body = JSON.parse(bodyText.text);
  } catch {
    return NextResponse.json({ message: "Invalid decision request." }, { status: 400, headers });
  }
  const parsed = validateReviewDecisionInput(body);
  if (!parsed.success)
    return NextResponse.json({ message: "Invalid decision request." }, { status: 400, headers });

  const { reference } = await context.params;
  const target = await resolveMembershipApplicationDecisionTarget(reference, parsed.data.decision);
  if (target.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (target.kind === "invalid")
    return NextResponse.json({ message: "Invalid decision request." }, { status: 400, headers });
  if (target.kind === "denied") {
    const capabilities = await getMembershipReviewCapabilities(reference);
    if (capabilities.kind === "permitted") {
      const canDecide =
        parsed.data.decision === "approved"
          ? capabilities.value.canApprove
          : capabilities.value.canReject;
      if (!canDecide) {
        await recordReviewFailure(
          reference,
          parsed.data.operationId,
          decisionAuditAction(parsed.data.decision),
          "authorization_denied",
        );
        return NextResponse.json(
          { message: "Your current parish appointment is not authorized for this decision." },
          { status: 403, headers },
        );
      }
    } else if (capabilities.kind === "unauthenticated") {
      return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
    } else if (capabilities.kind === "unavailable") {
      return NextResponse.json(
        { message: "Reviewer authorization could not be verified. Please retry." },
        { status: 503, headers },
      );
    }
    return NextResponse.json(
      {
        message: "This application is outside your parish review scope or is no longer reviewable.",
      },
      { status: 404, headers },
    );
  }
  if (target.kind === "conflict")
    return NextResponse.json(
      { message: "The application changed. Refresh and review it again." },
      { status: 409, headers },
    );
  if (target.kind !== "permitted")
    return NextResponse.json(
      { message: "Decision is temporarily unavailable." },
      { status: 503, headers },
    );

  if (parsed.data.decision === "rejected") {
    const outcome = await decideMembershipApplication({
      applicationId: target.applicationId,
      decision: "rejected",
      memberResolution: null,
      existingMemberId: null,
      rationale: parsed.data.rationale,
      evidenceReference: parsed.data.evidenceReference,
      operationId: parsed.data.operationId,
    });
    return decisionResponse(
      outcome,
      reference,
      parsed.data.operationId,
      "rejected",
      false,
      headers,
    );
  }

  let existingMemberId: string | null = null;
  if (parsed.data.screeningMemberReference) {
    const memberMatch = await resolveMembershipReviewMemberMatch(
      reference,
      parsed.data.screeningMemberReference,
    );
    if (memberMatch.kind === "unauthenticated")
      return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
    if (memberMatch.kind === "denied")
      return NextResponse.json(
        { message: "You are not authorized to resolve an existing parish member." },
        { status: 403, headers },
      );
    if (memberMatch.kind === "invalid")
      return NextResponse.json(
        { message: "The selected member is no longer an eligible parish match. Search again." },
        { status: 409, headers },
      );
    if (memberMatch.kind !== "permitted")
      return NextResponse.json(
        { message: "Member matching is temporarily unavailable. Please retry." },
        { status: 503, headers },
      );
    existingMemberId = memberMatch.memberId;
  }

  const screening = await recordMembershipApplicationScreening(reference, {
    outcome: parsed.data.screeningOutcome,
    rationale: parsed.data.screeningRationale,
    evidenceReference: parsed.data.evidenceReference,
    matchedMemberId: existingMemberId,
    operationId: parsed.data.operationId,
  });
  if (screening.kind === "unauthenticated")
    return NextResponse.json({ message: "Sign in to continue." }, { status: 401, headers });
  if (screening.kind === "denied")
    return NextResponse.json(
      { message: "Your current parish appointment is not authorized to screen this application." },
      { status: 403, headers },
    );
  if (screening.kind === "invalid")
    return NextResponse.json({ message: "Invalid screening details." }, { status: 400, headers });
  if (screening.kind === "conflict")
    return NextResponse.json(
      { message: "The screening changed or its retry differs. Refresh and review again." },
      { status: 409, headers },
    );
  if (screening.kind !== "saved")
    return NextResponse.json(
      { message: "Screening could not be recorded. Please retry without changing the review." },
      { status: 503, headers },
    );

  const outcome = await decideMembershipApplication({
    applicationId: target.applicationId,
    decision: parsed.data.decision,
    memberResolution: parsed.data.memberResolution,
    existingMemberId,
    rationale: parsed.data.rationale,
    evidenceReference: parsed.data.evidenceReference,
    operationId: parsed.data.operationId,
  });
  return decisionResponse(outcome, reference, parsed.data.operationId, "approved", true, headers);
}

async function decisionResponse(
  outcome: Awaited<ReturnType<typeof decideMembershipApplication>>,
  reference: string,
  operationId: string,
  decision: "approved" | "rejected",
  screeningRecorded: boolean,
  responseHeaders: Readonly<Record<string, string>>,
): Promise<Response> {
  if (outcome.kind === "decided") {
    if (decision === "approved" && outcome.accountStatus !== "active") {
      return NextResponse.json(
        {
          message:
            "Membership approval was recorded, but automatic account activation could not be confirmed. Retry without changing your review values.",
          decisionRecorded: true,
          accountActivated: false,
        },
        { status: 503, headers: responseHeaders },
      );
    }
    return NextResponse.json(
      decision === "approved"
        ? {
            message: screeningRecorded
              ? "Screening, membership decision, and active member account recorded."
              : "Membership decision and active member account recorded.",
            accountStatus: "active",
          }
        : {
            message: screeningRecorded
              ? "Screening and membership decision recorded."
              : "Membership decision recorded.",
          },
      { status: 200, headers: responseHeaders },
    );
  }
  if (outcome.kind === "decided_provisioning_incomplete") {
    const blocked = outcome.provisioningStatus.startsWith("blocked_");
    return NextResponse.json(
      {
        message: provisioningIncompleteMessage(outcome.provisioningStatus),
        decisionRecorded: true,
        accountActivated: false,
        provisioningStatus: outcome.provisioningStatus,
      },
      { status: blocked ? 409 : 503, headers: responseHeaders },
    );
  }
  if (outcome.kind === "denied") {
    await recordReviewFailure(
      reference,
      operationId,
      decisionAuditAction(decision),
      "authorization_denied",
    );
    return NextResponse.json(
      { message: "Your current parish appointment is not authorized for this decision." },
      { status: 403, headers: responseHeaders },
    );
  }
  if (outcome.kind === "ineligible") {
    await recordReviewFailure(
      reference,
      operationId,
      decisionAuditAction(decision),
      "eligibility_failed",
    );
    return NextResponse.json(
      { message: "The application does not meet the eligibility requirements." },
      { status: 409, headers: responseHeaders },
    );
  }
  if (outcome.kind === "failed") {
    await recordReviewFailure(
      reference,
      operationId,
      decisionAuditAction(decision),
      outcome.category,
    );
    if (outcome.category === "authorization_denied")
      return NextResponse.json(
        { message: "Your current parish appointment is not authorized for this decision." },
        { status: 403, headers: responseHeaders },
      );
    if (outcome.category === "consent_failed")
      return NextResponse.json(
        {
          message:
            "Approval is blocked until the uploaded consent document is available for reviewer inspection.",
        },
        { status: 409, headers: responseHeaders },
      );
    if (outcome.category === "concurrency_conflict" || outcome.category === "invalid_state")
      return NextResponse.json(
        {
          message: screeningRecorded
            ? "Screening was recorded, but the application changed. Refresh and review again."
            : "The application changed or is no longer reviewable. Refresh and review again.",
        },
        { status: 409, headers: responseHeaders },
      );
    if (outcome.category === "duplicate_operation")
      return NextResponse.json(
        { message: "This decision conflicts with a previous attempt. Refresh and review again." },
        { status: 409, headers: responseHeaders },
      );
    return NextResponse.json(
      {
        message: screeningRecorded
          ? "Screening was recorded, but the decision could not be completed. Refresh before retrying."
          : "The decision could not be committed. No decision was recorded; refresh before retrying.",
      },
      { status: 503, headers: responseHeaders },
    );
  }
  return NextResponse.json(
    {
      message: screeningRecorded
        ? "Screening was recorded, but the decision could not be completed. Refresh before retrying."
        : "The decision could not be committed. No decision was recorded; refresh before retrying.",
    },
    { status: 503, headers: responseHeaders },
  );
}

function decisionAuditAction(decision: "approved" | "rejected") {
  return decision === "approved"
    ? "membership_application.approved"
    : "membership_application.rejected";
}

function provisioningIncompleteMessage(
  status:
    | "pending"
    | "linked"
    | "blocked_missing_identity"
    | "blocked_unconfirmed_email"
    | "blocked_account_conflict"
    | "failed"
    | "exhausted",
): string {
  switch (status) {
    case "blocked_missing_identity":
      return "Membership approval was recorded, but the applicant's authentication identity could not be found. The account is not active yet.";
    case "blocked_unconfirmed_email":
      return "Membership approval was recorded, but the applicant's email is not confirmed. The account is not active until the email is confirmed and retried.";
    case "blocked_account_conflict":
      return "Membership approval was recorded, but automatic account activation is blocked by an existing account conflict. An administrator must inspect the account linkage.";
    case "exhausted":
      return "Membership approval was recorded, but automatic account activation reached its retry limit. An administrator can inspect and trigger recovery.";
    case "pending":
    case "linked":
    case "failed":
      return "Membership approval was recorded, but automatic account activation is incomplete. Retry without changing your review values.";
  }
}
