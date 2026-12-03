import { NextResponse } from "next/server";
import { z } from "zod";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { activateTechnicalDirectorAsOwner } from "@/modules/td-activation/composition";

export const dynamic = "force-dynamic";
const operationId = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
const bodySchema = z.object({ confirmed: z.literal(true), operationId }).strict();
const noStore = { "cache-control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  try {
    if (!hasTrustedAppOrigin(request))
      return json({ message: "Request could not be accepted." }, 403);
  } catch {
    return json({ message: "Activation is unavailable." }, 503);
  }
  const bounded = await readBoundedRequestBody(request, 4096);
  if (bounded.kind === "too_large") return json({ message: "Request could not be accepted." }, 413);
  if (bounded.kind === "invalid") return json({ message: "Request could not be accepted." }, 400);
  let body: unknown;
  try {
    body = JSON.parse(bounded.text);
  } catch {
    return json({ message: "Request could not be accepted." }, 400);
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return json({ message: "Confirm the appointment and retry." }, 400);

  const outcome = await activateTechnicalDirectorAsOwner(parsed.data.operationId);
  if (outcome.kind === "unauthenticated")
    return json(
      { message: "Sign in with the designated project owner identity, then reopen this page." },
      401,
    );
  if (outcome.kind === "denied")
    return json({ message: "This account cannot initiate the appointment." }, 403);
  if (outcome.kind === "disabled")
    return json({ message: "Owner activation is unavailable in this environment." }, 503);
  if (outcome.kind !== "verified")
    return json({ message: "Activation could not be verified." }, 503);

  return json(
    {
      verified: true,
      accountId: outcome.accountId,
      appointmentId: outcome.appointmentId,
      permissionCodes: outcome.permissionCodes,
      idempotent: outcome.idempotent,
    },
    200,
  );
}

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: noStore });
}
