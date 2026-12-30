import { NextResponse } from "next/server";
import { z } from "zod";
import { hasTrustedAppOrigin } from "@/infrastructure/config/public";
import { readBoundedRequestBody } from "@/infrastructure/http/read-bounded-request-body";
import { EXECUTIVE_GRANTABLE_PERMISSION_CODES } from "@/shared/technical-director-permissions";
import { createTechnicalDirectorGovernanceServiceRoot } from "@/modules/td-workspace/composition";
import {
  mapGovernanceOutcome,
  tdGovernanceHeaders,
} from "@/modules/td-workspace/presentation/http-outcomes";

export const dynamic = "force-dynamic";
const grantSchema = z
  .object({
    accountId: z.string().uuid(),
    permissionCode: z.enum(EXECUTIVE_GRANTABLE_PERMISSION_CODES),
    grantReference: z.string().trim().min(1).max(200),
    expiresAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
const revokeSchema = z
  .object({
    grantId: z.string().uuid(),
    reasonReference: z.string().trim().min(1).max(200),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  if (!hasTrustedAppOrigin(request)) return forbidden();
  const parsed = await parseBody(request, grantSchema);
  if (!parsed.success) return parsed.response;
  const outcome = await createTechnicalDirectorGovernanceServiceRoot().grantPermission(parsed.data);
  return mapGovernanceOutcome(outcome, 201);
}

export async function DELETE(request: Request): Promise<Response> {
  if (!hasTrustedAppOrigin(request)) return forbidden();
  const parsed = await parseBody(request, revokeSchema);
  if (!parsed.success) return parsed.response;
  const outcome = await createTechnicalDirectorGovernanceServiceRoot().revokePermission(
    parsed.data,
  );
  return mapGovernanceOutcome(outcome, 200);
}

async function parseBody<T>(
  request: Request,
  schema: z.ZodSchema<T>,
): Promise<{ success: true; data: T } | { success: false; response: Response }> {
  const body = await readBoundedRequestBody(request, 8 * 1024);
  if (body.kind !== "ok") return { success: false, response: invalid() };
  try {
    const parsed = schema.safeParse(JSON.parse(body.text));
    return parsed.success
      ? { success: true, data: parsed.data }
      : { success: false, response: invalid() };
  } catch {
    return { success: false, response: invalid() };
  }
}

function forbidden(): Response {
  return NextResponse.json(
    { message: "Request could not be accepted." },
    { status: 403, headers: tdGovernanceHeaders },
  );
}

function invalid(): Response {
  return NextResponse.json(
    { message: "Invalid governance request." },
    { status: 400, headers: tdGovernanceHeaders },
  );
}
