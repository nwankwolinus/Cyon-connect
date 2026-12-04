import "server-only";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";
import type {
  AttendanceAuditActionCode,
  AttendanceFailureAuditLogger,
  AttendanceFailureCategory,
} from "@/modules/attendance/application/ports";

type AdminClientFactory = () => ReturnType<typeof createAdminSupabaseClient>;

/**
 * Records bounded attendance denial telemetry via the server-only service role after an
 * application/RPC rejection rolls back. Never accepts secrets, tokens, or raw errors.
 */
export function createSupabaseAttendanceFailureAuditLogger(
  getAdminClient: AdminClientFactory = createAdminSupabaseClient,
): AttendanceFailureAuditLogger {
  return {
    async recordFailure(input: {
      readonly actorAuthUserId: string | null;
      readonly sessionReference: string | null;
      readonly actionCode: AttendanceAuditActionCode;
      readonly failureCategory: AttendanceFailureCategory;
    }) {
      await getAdminClient().rpc("record_attendance_failure_audit", {
        p_actor_auth_user_id: input.actorAuthUserId,
        p_session_reference: input.sessionReference,
        p_action_code: input.actionCode,
        p_failure_category: input.failureCategory,
      });
    },
  };
}
