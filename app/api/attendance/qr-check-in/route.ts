import { NextResponse } from "next/server";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { consumeQrCheckInRateLimit } from "@/infrastructure/http/attendance-request-rate-limit";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import {
  attendanceResponseHeaders,
  mapAttendanceOutcomeToResponse,
} from "@/modules/attendance/presentation/http-outcomes";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 8 * 1024;

function rateLimitResponse(retryAfterSeconds: number): Response {
  return NextResponse.json(
    { message: "Too many attendance requests. Try again later." },
    {
      status: 429,
      headers: {
        ...attendanceResponseHeaders,
        "retry-after": String(retryAfterSeconds),
      },
    },
  );
}

export async function POST(request: Request): Promise<Response> {
  if (!hasTrustedAppOrigin(request)) {
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers: attendanceResponseHeaders },
    );
  }
  const body = await readBoundedRequestBody(request, MAX_BODY_BYTES);
  if (body.kind === "too_large") {
    const limit = consumeQrCheckInRateLimit(request);
    if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds);
    return NextResponse.json(
      { message: "QR check-in payload is too large." },
      { status: 413, headers: attendanceResponseHeaders },
    );
  }
  if (body.kind === "invalid") {
    const limit = consumeQrCheckInRateLimit(request);
    if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds);
    return NextResponse.json(
      { message: "Invalid QR check-in payload." },
      { status: 400, headers: attendanceResponseHeaders },
    );
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(body.text);
  } catch {
    const limit = consumeQrCheckInRateLimit(request);
    if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds);
    return NextResponse.json(
      { message: "Invalid QR check-in payload." },
      { status: 400, headers: attendanceResponseHeaders },
    );
  }

  const sessionReference =
    parsedJson && typeof parsedJson === "object" && !Array.isArray(parsedJson)
      ? (parsedJson as Record<string, unknown>).sessionReference
      : undefined;
  const limit = consumeQrCheckInRateLimit(
    request,
    typeof sessionReference === "string" ? sessionReference : undefined,
  );
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds);

  const services = createAttendanceServiceRoot();
  const outcome = await services.submitQrCheckIn(parsedJson);
  return mapAttendanceOutcomeToResponse(outcome, 201);
}
