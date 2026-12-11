import { NextResponse } from "next/server";
import { z } from "zod";
import { createTechnicalDirectorGovernanceServiceRoot } from "@/modules/td-workspace/composition";
import {
  mapGovernanceOutcome,
  tdGovernanceHeaders,
} from "@/modules/td-workspace/presentation/http-outcomes";

export const dynamic = "force-dynamic";
const querySchema = z.object({
  applicationId: z.string().uuid(),
  kind: z.enum(["consent", "safeguarding"]),
});

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({
    applicationId: params.get("applicationId"),
    kind: params.get("kind"),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { message: "Invalid protected-information request." },
      { status: 400, headers: tdGovernanceHeaders },
    );
  }
  const services = createTechnicalDirectorGovernanceServiceRoot();
  const outcome =
    parsed.data.kind === "consent"
      ? await services.readConsentEvidence(parsed.data.applicationId)
      : await services.readSafeguarding(parsed.data.applicationId);
  return mapGovernanceOutcome(outcome, 200);
}
