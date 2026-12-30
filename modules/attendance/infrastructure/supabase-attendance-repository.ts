import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveOperationalParish } from "@/infrastructure/organization/operational-parish";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import {
  ATTENDANCE_SESSION_STATUSES,
  ATTENDANCE_SOURCE_KINDS,
  ATTENDANCE_STATUSES,
  EFFECTIVE_ATTENDANCE_STATUSES,
  MANUAL_ATTENDANCE_STATUSES,
  MANUAL_SOURCE_KINDS,
  MEETING_CATEGORIES,
} from "@/modules/attendance/domain/contracts";
import type {
  AttendanceActorCapabilities,
  AttendanceRecordHistoryEntry,
  AttendanceRepository,
  AttendanceRepositoryErrorKind,
  AttendanceSessionReport,
  AttendanceSessionSummary,
  CorrectAttendanceInput,
  CorrectionReceipt,
  CreateSessionInput,
  CreatedSessionResult,
  IssueQrTokenInput,
  IssuedQrToken,
  ManualMarkInput,
  ManualMarkReceipt,
  MemberAvailableAttendanceSession,
  MemberAttendanceHistoryItem,
  QrCheckInInput,
  QrCheckInReceipt,
  RepositoryResult,
  RevokeQrTokensInput,
  TransitionSessionResult,
  TransitionSessionStatusInput,
} from "@/modules/attendance/application/ports";

type ServerSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;
type ServerClientFactory = () => Promise<ServerSupabaseClient>;
type OperationalParishResolver = () => Promise<{ readonly id: string }>;

interface AttendanceRepositoryDependencies {
  readonly resolveOperationalParish?: OperationalParishResolver;
}

const uuid = z.string().uuid();
const ts = z.string().min(1);

const capabilitiesRowSchema = z.object({
  account_type: z.enum(["member", "non_member_executive"]).nullable(),
  member_id: uuid.nullable(),
  can_member_attend: z.boolean(),
  can_create_session: z.boolean(),
  can_read_session: z.boolean(),
  can_manage_qr: z.boolean(),
  can_manual_mark: z.boolean(),
  can_correct_record: z.boolean(),
  can_read_report: z.boolean(),
});

const createdSessionRowSchema = z.object({
  session_reference: uuid,
  status: z.enum(ATTENDANCE_SESSION_STATUSES),
  created_at: ts,
});

const transitionRowSchema = z.object({
  session_reference: uuid,
  previous_status: z.enum(ATTENDANCE_SESSION_STATUSES),
  resulting_status: z.enum(ATTENDANCE_SESSION_STATUSES),
  closed_at: ts.nullable(),
  cancelled_at: ts.nullable(),
});

const issuedQrRowSchema = z.object({
  session_reference: uuid,
  raw_token: z.string().min(16),
  token_sequence: z.number().int().min(1),
  issued_at: ts,
  expires_at: ts,
});

const qrCheckInRowSchema = z.object({
  result_code: z.enum(["location_not_required", "location_attestation_unavailable"]),
  record_id: uuid.nullable(),
  session_reference: uuid,
  attendance_status: z.enum(["present", "late"]).nullable(),
  recorded_at: ts.nullable(),
});

const manualMarkRowSchema = z.object({
  record_id: uuid,
  session_reference: uuid,
  member_id: uuid,
  attendance_status: z.enum(MANUAL_ATTENDANCE_STATUSES),
  source_kind: z.enum(MANUAL_SOURCE_KINDS),
  recorded_at: ts,
});

const correctionRowSchema = z.object({
  record_id: uuid,
  session_reference: uuid,
  member_id: uuid,
  previous_status: z.enum(ATTENDANCE_STATUSES),
  resulting_status: z.enum(ATTENDANCE_STATUSES),
  updated_at: ts,
});

const myHistoryRowSchema = z.object({
  session_reference: uuid,
  meeting_title: z.string(),
  meeting_category: z.enum(MEETING_CATEGORIES),
  meeting_reference: z.string().nullable(),
  scheduled_starts_at: ts,
  scheduled_ends_at: ts,
  session_status: z.enum(ATTENDANCE_SESSION_STATUSES),
  window_opens_at: ts,
  late_after_at: ts,
  window_closes_at: ts,
  effective_status: z.enum(EFFECTIVE_ATTENDANCE_STATUSES),
  is_derived_absent: z.boolean(),
  source_kind: z.enum(ATTENDANCE_SOURCE_KINDS).nullable(),
  recorded_at: ts.nullable(),
  reason: z.string().nullable(),
});

const myAvailableSessionRowSchema = z.object({
  session_reference: uuid,
  meeting_title: z.string(),
  meeting_category: z.enum(MEETING_CATEGORIES),
  scheduled_starts_at: ts,
  window_opens_at: ts,
  late_after_at: ts,
  window_closes_at: ts,
  check_in_available: z.boolean(),
  location_verification_required: z.boolean(),
});

const parishSessionRowSchema = z.object({
  session_reference: uuid,
  meeting_title: z.string(),
  meeting_category: z.enum(MEETING_CATEGORIES),
  meeting_reference: z.string().nullable(),
  scheduled_starts_at: ts,
  scheduled_ends_at: ts,
  status: z.enum(ATTENDANCE_SESSION_STATUSES),
  window_opens_at: ts,
  late_after_at: ts,
  window_closes_at: ts,
  paper_fallback_enabled: z.boolean(),
  created_at: ts,
  present_count: z.number().int().min(0),
  late_count: z.number().int().min(0),
  excused_count: z.number().int().min(0),
  derived_absent_count: z.number().int().min(0),
});

const sessionHeaderRowSchema = z.object({
  session_reference: uuid,
  meeting_title: z.string(),
  meeting_category: z.enum(MEETING_CATEGORIES),
  meeting_reference: z.string().nullable(),
  session_status: z.enum(ATTENDANCE_SESSION_STATUSES),
  window_opens_at: ts,
  late_after_at: ts,
  window_closes_at: ts,
  closed_at: ts.nullable(),
  paper_fallback_enabled: z.boolean(),
  paper_fallback_note: z.string().nullable(),
});

const reportRowSchema = z.object({
  session_reference: uuid,
  meeting_title: z.string(),
  meeting_category: z.enum(MEETING_CATEGORIES),
  meeting_reference: z.string().nullable(),
  session_status: z.enum(ATTENDANCE_SESSION_STATUSES),
  window_opens_at: ts,
  late_after_at: ts,
  window_closes_at: ts,
  closed_at: ts.nullable(),
  paper_fallback_enabled: z.boolean(),
  paper_fallback_note: z.string().nullable(),
  member_id: uuid,
  membership_status: z.string(),
  effective_status: z.enum(EFFECTIVE_ATTENDANCE_STATUSES),
  is_derived_absent: z.boolean(),
  source_kind: z.enum(ATTENDANCE_SOURCE_KINDS).nullable(),
  recorded_at: ts.nullable(),
  recorded_by_auth_user_id: uuid.nullable(),
  reason: z.string().nullable(),
  evidence_reference: z.string().nullable(),
});

const historyEntryRowSchema = z.object({
  history_id: uuid,
  session_reference: uuid,
  member_id: uuid,
  previous_status: z.enum(ATTENDANCE_STATUSES).nullable(),
  resulting_status: z.enum(ATTENDANCE_STATUSES),
  source_kind: z.enum(ATTENDANCE_SOURCE_KINDS),
  actor_auth_user_id: uuid,
  actor_appointment_id: uuid.nullable(),
  reason: z.string().nullable(),
  evidence_reference: z.string().nullable(),
  occurred_at: ts,
});

function classifyRpcError(error: {
  code?: string;
  message?: string;
}): AttendanceRepositoryErrorKind {
  const msg = error.message ?? "";
  if (error.code === "23505") return "conflict";
  if (error.code === "22023") return "invalid";
  if (error.code === "P0002") return "session_unavailable";
  if (msg.includes("qr_token_invalid") || msg.includes("qr_token_expired_or_revoked")) {
    return "qr_invalid_or_expired";
  }
  if (error.code === "40001") return "session_unavailable";
  if (msg.includes("scope_mismatch")) return "scope_mismatch";
  if (
    msg.includes("member_account_ineligible") ||
    msg.includes("member_status_ineligible") ||
    msg.includes("target_member_ineligible")
  ) {
    return "member_ineligible";
  }
  if (error.code === "42501") return "denied";
  return "unavailable";
}

function fail<T>(errorKind: AttendanceRepositoryErrorKind): RepositoryResult<T> {
  return { ok: false, errorKind };
}

/**
 * Caller-JWT PostgreSQL adapter for all attendance reads and mutations. Never bypasses RLS.
 */
export function createSupabaseAttendanceRepository(
  getClient: ServerClientFactory = createServerSupabaseClient,
  dependencies: AttendanceRepositoryDependencies = {},
): AttendanceRepository {
  const resolveParish = dependencies.resolveOperationalParish ?? resolveOperationalParish;

  async function getConfiguredParishId(): Promise<RepositoryResult<string>> {
    try {
      const parish = await resolveParish();
      return { ok: true, value: parish.id };
    } catch {
      return { ok: false, errorKind: "unavailable" };
    }
  }

  return {
    async getMyCapabilities(): Promise<RepositoryResult<AttendanceActorCapabilities>> {
      const parish = await getConfiguredParishId();
      if (!parish.ok) return parish;
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("get_my_attendance_actor_capabilities", {
        p_parish_id: parish.value,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = capabilitiesRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      return {
        ok: true,
        value: {
          accountType: parsed.data.account_type,
          memberId: parsed.data.member_id,
          canMemberAttend: parsed.data.can_member_attend,
          canCreateSession: parsed.data.can_create_session,
          canReadSession: parsed.data.can_read_session,
          canManageQr: parsed.data.can_manage_qr,
          canManualMark: parsed.data.can_manual_mark,
          canCorrectRecord: parsed.data.can_correct_record,
          canReadReport: parsed.data.can_read_report,
        },
      };
    },

    async createSession(
      input: CreateSessionInput,
    ): Promise<RepositoryResult<CreatedSessionResult>> {
      const parish = await getConfiguredParishId();
      if (!parish.ok) return parish;
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("create_attendance_session", {
        p_meeting_title: input.meetingTitle,
        p_meeting_category: input.meetingCategory,
        p_meeting_reference: input.meetingReference ?? null,
        p_scheduled_starts_at: input.scheduledStartsAt,
        p_scheduled_ends_at: input.scheduledEndsAt,
        p_window_opens_at: input.windowOpensAt,
        p_late_after_at: input.lateAfterAt,
        p_window_closes_at: input.windowClosesAt,
        p_paper_fallback_enabled: input.paperFallbackEnabled,
        p_paper_fallback_note: input.paperFallbackNote ?? null,
        p_parish_id: parish.value,
        p_location_verification_required: input.locationVerificationRequired,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = createdSessionRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      return {
        ok: true,
        value: {
          sessionReference: parsed.data.session_reference,
          status: parsed.data.status,
          createdAt: parsed.data.created_at,
        },
      };
    },

    async transitionSessionStatus(
      input: TransitionSessionStatusInput,
    ): Promise<RepositoryResult<TransitionSessionResult>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("transition_attendance_session_status", {
        p_session_reference: input.sessionReference,
        p_target_status: input.targetStatus,
        p_reason: input.reason ?? null,
        p_paper_fallback_enabled: input.paperFallbackEnabled ?? null,
        p_paper_fallback_note: input.paperFallbackNote ?? null,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = transitionRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      return {
        ok: true,
        value: {
          sessionReference: parsed.data.session_reference,
          previousStatus: parsed.data.previous_status,
          resultingStatus: parsed.data.resulting_status,
          closedAt: parsed.data.closed_at,
          cancelledAt: parsed.data.cancelled_at,
        },
      };
    },

    async issueQrToken(input: IssueQrTokenInput): Promise<RepositoryResult<IssuedQrToken>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("issue_attendance_qr_token", {
        p_session_reference: input.sessionReference,
        p_ttl_seconds: input.ttlSeconds,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = issuedQrRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      return {
        ok: true,
        value: {
          sessionReference: parsed.data.session_reference,
          rawToken: parsed.data.raw_token,
          tokenSequence: parsed.data.token_sequence,
          issuedAt: parsed.data.issued_at,
          expiresAt: parsed.data.expires_at,
        },
      };
    },

    async revokeQrTokens(input: RevokeQrTokensInput): Promise<RepositoryResult<number>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("revoke_attendance_qr_tokens", {
        p_session_reference: input.sessionReference,
        p_reason: input.reason,
      });
      if (error) return fail(classifyRpcError(error));
      if (typeof data !== "number") return fail("unavailable");
      return { ok: true, value: data };
    },

    async recordQrAttendance(input: QrCheckInInput): Promise<RepositoryResult<QrCheckInReceipt>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("record_qr_attendance", {
        p_session_reference: input.sessionReference,
        p_raw_token: input.token,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = qrCheckInRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      if (parsed.data.result_code === "location_attestation_unavailable") {
        return fail("location_attestation_unavailable");
      }
      if (!parsed.data.record_id || !parsed.data.attendance_status || !parsed.data.recorded_at) {
        return fail("unavailable");
      }
      return {
        ok: true,
        value: {
          recordId: parsed.data.record_id,
          sessionReference: parsed.data.session_reference,
          attendanceStatus: parsed.data.attendance_status,
          recordedAt: parsed.data.recorded_at,
        },
      };
    },

    async recordManualAttendance(
      input: ManualMarkInput,
    ): Promise<RepositoryResult<ManualMarkReceipt>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("record_manual_attendance", {
        p_session_reference: input.sessionReference,
        p_target_member_id: input.targetMemberId,
        p_attendance_status: input.attendanceStatus,
        p_source_kind: input.sourceKind,
        p_reason: input.reason ?? null,
        p_evidence_reference: input.evidenceReference ?? null,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = manualMarkRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      return {
        ok: true,
        value: {
          recordId: parsed.data.record_id,
          sessionReference: parsed.data.session_reference,
          memberId: parsed.data.member_id,
          attendanceStatus: parsed.data.attendance_status,
          sourceKind: parsed.data.source_kind,
          recordedAt: parsed.data.recorded_at,
        },
      };
    },

    async correctAttendanceRecord(
      input: CorrectAttendanceInput,
    ): Promise<RepositoryResult<CorrectionReceipt>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("correct_attendance_record", {
        p_session_reference: input.sessionReference,
        p_target_member_id: input.targetMemberId,
        p_new_status: input.newStatus,
        p_reason: input.reason,
        p_evidence_reference: input.evidenceReference ?? null,
      });
      if (error) return fail(classifyRpcError(error));
      const row = Array.isArray(data) ? data[0] : data;
      const parsed = correctionRowSchema.safeParse(row);
      if (!parsed.success) return fail("unavailable");
      return {
        ok: true,
        value: {
          recordId: parsed.data.record_id,
          sessionReference: parsed.data.session_reference,
          memberId: parsed.data.member_id,
          previousStatus: parsed.data.previous_status,
          resultingStatus: parsed.data.resulting_status,
          updatedAt: parsed.data.updated_at,
        },
      };
    },

    async listMyAttendanceHistory(
      limit: number,
    ): Promise<RepositoryResult<readonly MemberAttendanceHistoryItem[]>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("list_my_attendance_history", { p_limit: limit });
      if (error) return fail(classifyRpcError(error));
      if (!Array.isArray(data)) return fail("unavailable");
      const items: MemberAttendanceHistoryItem[] = [];
      for (const row of data) {
        const parsed = myHistoryRowSchema.safeParse(row);
        if (!parsed.success) return fail("unavailable");
        items.push({
          sessionReference: parsed.data.session_reference,
          meetingTitle: parsed.data.meeting_title,
          meetingCategory: parsed.data.meeting_category,
          meetingReference: parsed.data.meeting_reference,
          scheduledStartsAt: parsed.data.scheduled_starts_at,
          scheduledEndsAt: parsed.data.scheduled_ends_at,
          sessionStatus: parsed.data.session_status,
          windowOpensAt: parsed.data.window_opens_at,
          lateAfterAt: parsed.data.late_after_at,
          windowClosesAt: parsed.data.window_closes_at,
          effectiveStatus: parsed.data.effective_status,
          isDerivedAbsent: parsed.data.is_derived_absent,
          sourceKind: parsed.data.source_kind,
          recordedAt: parsed.data.recorded_at,
          reason: parsed.data.reason,
        });
      }
      return { ok: true, value: items };
    },

    async listMyAvailableAttendanceSessions(
      limit: number,
    ): Promise<RepositoryResult<readonly MemberAvailableAttendanceSession[]>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("list_my_available_attendance_sessions", {
        p_limit: limit,
      });
      if (error) return fail(classifyRpcError(error));
      if (!Array.isArray(data)) return fail("unavailable");
      const sessions: MemberAvailableAttendanceSession[] = [];
      for (const row of data) {
        const parsed = myAvailableSessionRowSchema.safeParse(row);
        if (!parsed.success) return fail("unavailable");
        sessions.push({
          sessionReference: parsed.data.session_reference,
          meetingTitle: parsed.data.meeting_title,
          meetingCategory: parsed.data.meeting_category,
          scheduledStartsAt: parsed.data.scheduled_starts_at,
          windowOpensAt: parsed.data.window_opens_at,
          lateAfterAt: parsed.data.late_after_at,
          windowClosesAt: parsed.data.window_closes_at,
          checkInAvailable: parsed.data.check_in_available,
          locationVerificationRequired: parsed.data.location_verification_required,
        });
      }
      return { ok: true, value: sessions };
    },

    async listParishSessions(
      filter,
    ): Promise<RepositoryResult<readonly AttendanceSessionSummary[]>> {
      const parish = await getConfiguredParishId();
      if (!parish.ok) return parish;
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("list_parish_attendance_sessions", {
        p_status: filter.status ?? null,
        p_limit: filter.limit,
        p_parish_id: parish.value,
      });
      if (error) return fail(classifyRpcError(error));
      if (!Array.isArray(data)) return fail("unavailable");
      const items: AttendanceSessionSummary[] = [];
      for (const row of data) {
        const parsed = parishSessionRowSchema.safeParse(row);
        if (!parsed.success) return fail("unavailable");
        items.push({
          sessionReference: parsed.data.session_reference,
          meetingTitle: parsed.data.meeting_title,
          meetingCategory: parsed.data.meeting_category,
          meetingReference: parsed.data.meeting_reference,
          scheduledStartsAt: parsed.data.scheduled_starts_at,
          scheduledEndsAt: parsed.data.scheduled_ends_at,
          status: parsed.data.status,
          windowOpensAt: parsed.data.window_opens_at,
          lateAfterAt: parsed.data.late_after_at,
          windowClosesAt: parsed.data.window_closes_at,
          paperFallbackEnabled: parsed.data.paper_fallback_enabled,
          createdAt: parsed.data.created_at,
          presentCount: parsed.data.present_count,
          lateCount: parsed.data.late_count,
          excusedCount: parsed.data.excused_count,
          derivedAbsentCount: parsed.data.derived_absent_count,
        });
      }
      return { ok: true, value: items };
    },

    async getSessionReport(
      sessionReference: string,
    ): Promise<RepositoryResult<AttendanceSessionReport>> {
      const parish = await getConfiguredParishId();
      if (!parish.ok) return parish;
      const client: SupabaseClient = await getClient();
      const { data: headerData, error: headerError } = await client.rpc(
        "get_attendance_session_header",
        {
          p_session_reference: sessionReference,
          p_parish_id: parish.value,
        },
      );
      if (headerError) return fail(classifyRpcError(headerError));
      const headerRow = Array.isArray(headerData) ? headerData[0] : headerData;
      const header = sessionHeaderRowSchema.safeParse(headerRow);
      if (!header.success) return fail("unavailable");
      if (header.data.session_status === "draft" || header.data.session_status === "cancelled") {
        return fail("session_unavailable");
      }

      const { data, error } = await client.rpc("get_attendance_session_report", {
        p_session_reference: sessionReference,
      });
      if (error) return fail(classifyRpcError(error));
      if (!Array.isArray(data)) return fail("unavailable");
      if (data.length === 0) {
        return {
          ok: true,
          value: {
            sessionReference: header.data.session_reference,
            meetingTitle: header.data.meeting_title,
            meetingCategory: header.data.meeting_category,
            meetingReference: header.data.meeting_reference,
            sessionStatus: header.data.session_status,
            windowOpensAt: header.data.window_opens_at,
            lateAfterAt: header.data.late_after_at,
            windowClosesAt: header.data.window_closes_at,
            closedAt: header.data.closed_at,
            paperFallbackEnabled: header.data.paper_fallback_enabled,
            paperFallbackNote: header.data.paper_fallback_note,
            entries: [],
          },
        };
      }

      const first = reportRowSchema.safeParse(data[0]);
      if (!first.success) return fail("unavailable");
      const entries = [];
      for (const row of data) {
        const parsed = reportRowSchema.safeParse(row);
        if (!parsed.success) return fail("unavailable");
        entries.push({
          memberId: parsed.data.member_id,
          membershipStatus: parsed.data.membership_status,
          effectiveStatus: parsed.data.effective_status,
          isDerivedAbsent: parsed.data.is_derived_absent,
          sourceKind: parsed.data.source_kind,
          recordedAt: parsed.data.recorded_at,
          recordedByAuthUserId: parsed.data.recorded_by_auth_user_id,
          reason: parsed.data.reason,
          evidenceReference: parsed.data.evidence_reference,
        });
      }

      return {
        ok: true,
        value: {
          sessionReference: first.data.session_reference,
          meetingTitle: first.data.meeting_title,
          meetingCategory: first.data.meeting_category,
          meetingReference: first.data.meeting_reference,
          sessionStatus: first.data.session_status,
          windowOpensAt: first.data.window_opens_at,
          lateAfterAt: first.data.late_after_at,
          windowClosesAt: first.data.window_closes_at,
          closedAt: first.data.closed_at,
          paperFallbackEnabled: first.data.paper_fallback_enabled,
          paperFallbackNote: first.data.paper_fallback_note,
          entries,
        },
      };
    },

    async getRecordHistory(
      sessionReference: string,
      targetMemberId?: string | null,
    ): Promise<RepositoryResult<readonly AttendanceRecordHistoryEntry[]>> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client.rpc("get_attendance_record_history", {
        p_session_reference: sessionReference,
        p_target_member_id: targetMemberId ?? null,
      });
      if (error) return fail(classifyRpcError(error));
      if (!Array.isArray(data)) return fail("unavailable");
      const items: AttendanceRecordHistoryEntry[] = [];
      for (const row of data) {
        const parsed = historyEntryRowSchema.safeParse(row);
        if (!parsed.success) return fail("unavailable");
        items.push({
          historyId: parsed.data.history_id,
          sessionReference: parsed.data.session_reference,
          memberId: parsed.data.member_id,
          previousStatus: parsed.data.previous_status,
          resultingStatus: parsed.data.resulting_status,
          sourceKind: parsed.data.source_kind,
          actorAuthUserId: parsed.data.actor_auth_user_id,
          actorAppointmentId: parsed.data.actor_appointment_id,
          reason: parsed.data.reason,
          evidenceReference: parsed.data.evidence_reference,
          occurredAt: parsed.data.occurred_at,
        });
      }
      return { ok: true, value: items };
    },
  };
}
