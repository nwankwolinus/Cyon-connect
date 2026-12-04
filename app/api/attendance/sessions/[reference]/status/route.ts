import { NextResponse } from "next/server";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import {
  attendanceResponseHeaders,
  mapAttendanceOutcomeToResponse,
} from "@/modules/attendance/presentation/http-outcomes";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 16 * 1024;

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  if (!hasTrustedAppOrigin(request)) {
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers: attendanceResponseHeaders },
    );
  }
  const body = await readBoundedRequestBody(request, MAX_BODY_BYTES);
  if (body.kind === "too_large") {
    return NextResponse.json(
      { message: "Request is too large." },
      { status: 413, headers: attendanceResponseHeaders },
    );
  }
  if (body.kind === "invalid") {
    return NextResponse.json(
      { message: "Invalid session transition request." },
      { status: 400, headers: attendanceResponseHeaders },
    );
  }
  let parsedJson: Record<string, unknown>;
  try {
    const raw = JSON.parse(body.text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid");
    parsedJson = raw as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { message: "Invalid session transition request." },
      { status: 400, headers: attendanceResponseHeaders },
    );
  }

  const { reference } = await context.params;
  const services = createAttendanceServiceRoot();
  const outcome = await services.transitionSessionStatus({
    ...parsedJson,
    sessionReference: reference,
  });
  return mapAttendanceOutcomeToResponse(outcome, 200);
}
