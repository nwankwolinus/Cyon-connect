import "server-only";
import { createAttendanceServices } from "./application/attendance-services";
import { createSupabaseAttendanceFailureAuditLogger } from "./infrastructure/supabase-attendance-audit";
import { createSupabaseAttendanceCaller } from "./infrastructure/supabase-attendance-caller";
import { createSupabaseAttendanceRepository } from "./infrastructure/supabase-attendance-repository";

export { hasExecutiveAttendanceAccess } from "./domain/attendance-access";
export type {
  AttendanceActorCapabilities,
  AttendanceRecordHistoryEntry,
  AttendanceSessionReport,
  AttendanceSessionStatus,
  AttendanceSessionSummary,
  IssuedQrToken,
  MemberAttendanceHistoryItem,
} from "./application/ports";

/** Composition root for CYON Connect attendance workflows. */
export function createAttendanceServiceRoot() {
  return createAttendanceServices({
    caller: createSupabaseAttendanceCaller(),
    repository: createSupabaseAttendanceRepository(),
    failureAudit: createSupabaseAttendanceFailureAuditLogger(),
  });
}
