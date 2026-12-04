import { NextResponse } from "next/server";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import {
  attendanceResponseHeaders,
  mapAttendanceOutcomeToResponse,
} from "@/modules/attendance/presentation/http-outcomes";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 8 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (!hasTrustedAppOrigin(request)) {
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers: attendanceResponseHeaders },
    );
  }
  const body = await readBoundedRequestBody(request, MAX_BODY_BYTES);
  if (body.kind === "too_large") {
    return NextResponse.json(
      { message: "QR check-in payload is too large." },
      { status: 413, headers: attendanceResponseHeaders },
    );
  }
  if (body.kind === "invalid") {
    return NextResponse.json(
      { message: "Invalid QR check-in payload." },
      { status: 400, headers: attendanceResponseHeaders },
    );
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(body.text);
  } catch {
    return NextResponse.json(
      { message: "Invalid QR check-in payload." },
      { status: 400, headers: attendanceResponseHeaders },
    );
  }

  const services = createAttendanceServiceRoot();
  const outcome = await services.submitQrCheckIn(parsedJson);
  return mapAttendanceOutcomeToResponse(outcome, 201);
}
