import { NextResponse } from "next/server";
import type { AttendanceServiceOutcome } from "@/modules/attendance/application/attendance-services";

export const attendanceResponseHeaders = {
  "cache-control": "no-store",
  vary: "cookie",
} as const;

export function mapAttendanceOutcomeToResponse<T>(
  outcome: AttendanceServiceOutcome<T>,
  successStatus = 200,
): Response {
  if (outcome.kind === "permitted") {
    return NextResponse.json(outcome.value, {
      status: successStatus,
      headers: attendanceResponseHeaders,
    });
  }
  switch (outcome.kind) {
    case "unauthenticated":
      return NextResponse.json(
        { message: "Sign in to continue." },
        { status: 401, headers: attendanceResponseHeaders },
      );
    case "denied":
      return NextResponse.json(
        { message: "You are not authorised for this attendance action." },
        { status: 403, headers: attendanceResponseHeaders },
      );
    case "member_ineligible":
      return NextResponse.json(
        { message: "An active parish member account is required for attendance check-in." },
        { status: 403, headers: attendanceResponseHeaders },
      );
    case "invalid":
      return NextResponse.json(
        {
          message: outcome.errors?.[0]?.message ?? "Attendance request payload is invalid.",
          ...(outcome.errors ? { errors: outcome.errors } : {}),
        },
        { status: 400, headers: attendanceResponseHeaders },
      );
    case "session_unavailable":
      return NextResponse.json(
        { message: "Attendance session or window is not available for this action." },
        { status: 409, headers: attendanceResponseHeaders },
      );
    case "qr_invalid_or_expired":
      return NextResponse.json(
        { message: "QR code is invalid, revoked, or expired for this session." },
        { status: 422, headers: attendanceResponseHeaders },
      );
    case "location_attestation_unavailable":
      return NextResponse.json(
        {
          code: "location_attestation_unavailable",
          message:
            "QR check-in is disabled for this session because trusted location attestation is unavailable. Ask an authorised attendance executive to record your attendance manually.",
        },
        { status: 422, headers: attendanceResponseHeaders },
      );
    case "conflict":
      return NextResponse.json(
        { message: "Attendance has already been recorded for this session." },
        { status: 409, headers: attendanceResponseHeaders },
      );
    case "unavailable":
      return NextResponse.json(
        { message: "Attendance service is temporarily unavailable." },
        { status: 503, headers: attendanceResponseHeaders },
      );
  }
}
