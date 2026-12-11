import { NextResponse } from "next/server";
import { z } from "zod";
import { createTechnicalDirectorGovernanceServiceRoot } from "@/modules/td-workspace/composition";
import {
  mapGovernanceOutcome,
  tdGovernanceHeaders,
} from "@/modules/td-workspace/presentation/http-outcomes";

export const dynamic = "force-dynamic";
const querySchema = z.object({
  actionCode: z.string().trim().min(1).max(200).optional(),
  before: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({
    actionCode: params.get("actionCode") ?? undefined,
    before: params.get("before") ?? undefined,
    limit: params.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { message: "Invalid audit filter." },
      { status: 400, headers: tdGovernanceHeaders },
    );
  }
  const outcome = await createTechnicalDirectorGovernanceServiceRoot().readAudit(parsed.data);
  return mapGovernanceOutcome(outcome, 200);
}
