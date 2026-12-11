import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import { mapAttendanceOutcomeToResponse } from "@/modules/attendance/presentation/http-outcomes";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly reference: string }> },
): Promise<Response> {
  const { reference } = await context.params;
  const services = createAttendanceServiceRoot();
  const outcome = await services.getRecordHistory(reference);
  return mapAttendanceOutcomeToResponse(outcome, 200);
}
