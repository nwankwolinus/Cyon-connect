import { NextResponse } from "next/server";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { runMemberAccountProvisioning } from "@/modules/membership-application/composition-account-provisioning";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const bodyLimitBytes = 1024;

export async function POST(request: Request): Promise<Response> {
  const bodyResult = await readBoundedRequestBody(request, bodyLimitBytes);
  if (bodyResult.kind === "too_large") {
    return json({ message: "Request could not be accepted." }, 413);
  }
  if (bodyResult.kind === "invalid") {
    return json({ message: "Request could not be accepted." }, 400);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    return json({ message: "Request could not be accepted." }, 400);
  }

  const result = await runMemberAccountProvisioning({
    body: JSON.stringify(parsed),
    timestamp: request.headers.get("x-cyon-provisioning-timestamp"),
    requestId: request.headers.get("x-cyon-provisioning-request-id"),
    signature: request.headers.get("x-cyon-provisioning-signature"),
  });
  if (result.kind === "unauthorized") {
    return json({ message: "Request could not be accepted." }, 401);
  }
  if (result.kind === "unavailable") {
    return json({ message: "Provisioning reconciliation is temporarily unavailable." }, 503);
  }
  return json(result.counts, 200);
}

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
