import { NextResponse } from "next/server";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { decideMembershipApplication } from "@/modules/membership-application/composition";
import {
  recordReviewFailure,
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
  const action =
    parsed.data.decision === "approved"
      ? "membership_application.approved"
      : "membership_application.rejected";
  if (target.kind === "denied") {
    await recordReviewFailure(reference, parsed.data.operationId, action, "authorization_denied");
    return NextResponse.json({ message: "Application is unavailable." }, { status: 404, headers });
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

  const outcome = await decideMembershipApplication({
    applicationId: target.applicationId,
    decision: parsed.data.decision,
    memberResolution: parsed.data.memberResolution,
    existingMemberId: parsed.data.existingMemberId,
    rationale: parsed.data.rationale,
    evidenceReference: parsed.data.evidenceReference,
    operationId: parsed.data.operationId,
  });
  if (outcome.kind === "decided")
    return NextResponse.json({ message: "Decision recorded." }, { status: 200, headers });
  if (outcome.kind === "denied") {
    await recordReviewFailure(reference, parsed.data.operationId, action, "authorization_denied");
    return NextResponse.json({ message: "Application is unavailable." }, { status: 404, headers });
  }
  if (outcome.kind === "ineligible") {
    await recordReviewFailure(reference, parsed.data.operationId, action, "eligibility_failed");
    return NextResponse.json(
      { message: "The application does not meet the eligibility requirements." },
      { status: 409, headers },
    );
  }
  if (outcome.kind === "failed") {
    await recordReviewFailure(reference, parsed.data.operationId, action, outcome.category);
    if (outcome.category === "authorization_denied")
      return NextResponse.json(
        { message: "Application is unavailable." },
        { status: 404, headers },
      );
    if (
      outcome.category === "concurrency_conflict" ||
      outcome.category === "invalid_state" ||
      outcome.category === "duplicate_operation"
    ) {
      return NextResponse.json(
        { message: "The application changed. Refresh and review it again." },
        { status: 409, headers },
      );
    }
    return NextResponse.json(
      { message: "Decision could not be completed. Refresh before retrying." },
      { status: 503, headers },
    );
  }
  return NextResponse.json(
    { message: "Decision could not be completed. Refresh before retrying." },
    { status: 503, headers },
  );
}
