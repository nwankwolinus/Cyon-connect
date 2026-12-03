import { NextResponse } from "next/server";
import { diagnoseTechnicalDirectorOwnerIdentity } from "@/modules/td-activation/composition";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store" };

export async function GET(): Promise<Response> {
  const outcome = await diagnoseTechnicalDirectorOwnerIdentity();
  if (outcome.kind === "disabled") return json({ diagnostic_status: "unavailable" }, 404);
  if (outcome.kind === "unauthenticated") return json({ diagnostic_status: "unavailable" }, 401);
  if (outcome.kind === "unavailable") return json({ diagnostic_status: "unavailable" }, 503);
  return json(outcome.result, 200);
}

function json(body: Record<string, boolean | string>, status: number) {
  return NextResponse.json(body, { status, headers });
}
