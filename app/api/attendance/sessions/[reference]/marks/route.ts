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

async function parseJsonObject(request: Request) {
  const body = await readBoundedRequestBody(request, MAX_BODY_BYTES);
  if (body.kind === "too_large") return { ok: false as const, status: 413 };
  if (body.kind === "invalid") return { ok: false as const, status: 400 };
  try {
    const raw = JSON.parse(body.text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false as const, status: 400 };
    }
    return { ok: true as const, value: raw as Record<string, unknown> };
  } catch {
    return { ok: false as const, status: 400 };
  }
}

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
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { message: "Invalid manual attendance request." },
      { status: parsed.status, headers: attendanceResponseHeaders },
    );
  }
  const { reference } = await context.params;
  const services = createAttendanceServiceRoot();
  const outcome = await services.recordManualAttendance({
    ...parsed.value,
    sessionReference: reference,
  });
  return mapAttendanceOutcomeToResponse(outcome, 201);
}

export async function PATCH(
  request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  if (!hasTrustedAppOrigin(request)) {
    return NextResponse.json(
      { message: "Request could not be accepted." },
      { status: 403, headers: attendanceResponseHeaders },
    );
  }
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { message: "Invalid attendance correction request." },
      { status: parsed.status, headers: attendanceResponseHeaders },
    );
  }
  const { reference } = await context.params;
  const services = createAttendanceServiceRoot();
  const outcome = await services.correctAttendanceRecord({
    ...parsed.value,
    sessionReference: reference,
  });
  return mapAttendanceOutcomeToResponse(outcome, 200);
}
