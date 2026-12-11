import { createTechnicalDirectorGovernanceServiceRoot } from "@/modules/td-workspace/composition";
import { mapGovernanceOutcome } from "@/modules/td-workspace/presentation/http-outcomes";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const outcome = await createTechnicalDirectorGovernanceServiceRoot().getContingencyStatus();
  return mapGovernanceOutcome(outcome, 200);
}
