import { NextResponse } from "next/server";
import { createTechnicalDirectorGovernanceServiceRoot } from "@/modules/td-workspace/composition";
import {
  mapGovernanceOutcome,
  tdGovernanceHeaders,
} from "@/modules/td-workspace/presentation/http-outcomes";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const search = new URL(request.url).searchParams.get("search")?.trim() ?? "";
  if (search.length > 200) {
    return NextResponse.json(
      { message: "Search is too long." },
      { status: 400, headers: tdGovernanceHeaders },
    );
  }
  const outcome = await createTechnicalDirectorGovernanceServiceRoot().listTargets(
    search || undefined,
  );
  return mapGovernanceOutcome(outcome, 200);
}
