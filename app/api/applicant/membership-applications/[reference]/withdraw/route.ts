import { NextResponse } from "next/server";
import { z } from "zod";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { getVerifiedApplicant } from "@/modules/applicant-auth/composition";
import { withdrawMyMembershipApplication } from "@/modules/membership-application/composition";

export const dynamic = "force-dynamic";
const maxBodyBytes = 4 * 1024;
const requestSchema = z.object({ operationId: z.string().uuid() }).strict();

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
) {
  const headers = { "cache-control": "no-store", vary: "cookie" };
  if (!hasTrustedAppOrigin(request))
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers },
    );
  const { reference } = await context.params;
  if (!z.string().uuid().safeParse(reference).success)
    return NextResponse.json(
      { message: "Application could not be withdrawn." },
      { status: 404, headers },
    );
  const boundedBody = await readBoundedRequestBody(request, maxBodyBytes);
  if (boundedBody.kind === "too_large")
    return NextResponse.json(
      { message: "The withdrawal request is too large." },
      { status: 413, headers },
    );
  if (boundedBody.kind === "invalid")
    return NextResponse.json(
      { message: "The withdrawal request is invalid." },
      { status: 400, headers },
    );
  let body: unknown;
  try {
    body = JSON.parse(boundedBody.text);
  } catch {
    body = null;
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json(
      { message: "The withdrawal request is invalid." },
      { status: 400, headers },
    );
  let applicant;
  try {
    applicant = await getVerifiedApplicant();
  } catch {
    applicant = null;
  }
  if (!applicant)
    return NextResponse.json(
      { message: "Sign in to withdraw your application." },
      { status: 401, headers },
    );
  let result;
  try {
    result = await withdrawMyMembershipApplication(reference, parsed.data.operationId);
  } catch {
    return NextResponse.json(
      { message: "Withdrawal is temporarily unavailable. Please retry." },
      { status: 503, headers },
    );
  }
  const { data, error } = result ?? {};
  if (error) {
    if (error.code === "23514")
      return NextResponse.json(
        { message: "This application can no longer be withdrawn." },
        { status: 409, headers },
      );
    if (error.code === "P0002")
      return NextResponse.json(
        { message: "Application could not be withdrawn." },
        { status: 404, headers },
      );
    if (error.code === "23505")
      return NextResponse.json(
        { message: "This withdrawal request conflicts with an earlier request." },
        { status: 409, headers },
      );
    if (error.code === "42501")
      return NextResponse.json(
        { message: "Withdrawal is not authorized." },
        { status: 403, headers },
      );
    if (error.code === "22023")
      return NextResponse.json(
        { message: "The withdrawal request is invalid." },
        { status: 400, headers },
      );
    return NextResponse.json(
      { message: "Withdrawal is temporarily unavailable. Please retry." },
      { status: 503, headers },
    );
  }
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows.length === 1 ? rows[0] : null;
  if (!row || row.application_status !== "withdrawn" || typeof row.was_replay !== "boolean")
    return NextResponse.json(
      { message: "Withdrawal could not be confirmed. Please refresh." },
      { status: 503, headers },
    );
  return NextResponse.json({ status: row.application_status, replay: row.was_replay }, { headers });
}
