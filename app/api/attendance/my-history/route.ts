import { createAttendanceServiceRoot } from "@/modules/attendance/composition";
import { mapAttendanceOutcomeToResponse } from "@/modules/attendance/presentation/http-outcomes";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const limitParam = new URL(request.url).searchParams.get("limit");
  const limit = limitParam ? Number(limitParam) : 50;
  const services = createAttendanceServiceRoot();
  const outcome = await services.listMyAttendanceHistory(limit);
  return mapAttendanceOutcomeToResponse(outcome, 200);
}
