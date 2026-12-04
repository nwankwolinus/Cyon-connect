import { z } from "zod";

export const MEETING_CATEGORIES = [
  "monthly_general_meeting",
  "executive_meeting",
  "faith_formation",
  "special_meeting",
  "other_meeting",
] as const;
export type MeetingCategory = (typeof MEETING_CATEGORIES)[number];

export const ATTENDANCE_SESSION_STATUSES = ["draft", "open", "closed", "cancelled"] as const;
export type AttendanceSessionStatus = (typeof ATTENDANCE_SESSION_STATUSES)[number];

export const ATTENDANCE_STATUSES = ["present", "late", "excused", "absent"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const MANUAL_ATTENDANCE_STATUSES = ["present", "late", "excused"] as const;
export type ManualAttendanceStatus = (typeof MANUAL_ATTENDANCE_STATUSES)[number];

export const EFFECTIVE_ATTENDANCE_STATUSES = [
  "present",
  "late",
  "excused",
  "absent",
  "pending",
] as const;
export type EffectiveAttendanceStatus = (typeof EFFECTIVE_ATTENDANCE_STATUSES)[number];

export const ATTENDANCE_SOURCE_KINDS = [
  "qr_self_checkin",
  "manual_executive",
  "paper_reconciliation",
  "administrative_correction",
] as const;
export type AttendanceSourceKind = (typeof ATTENDANCE_SOURCE_KINDS)[number];

export const MANUAL_SOURCE_KINDS = ["manual_executive", "paper_reconciliation"] as const;
export type ManualSourceKind = (typeof MANUAL_SOURCE_KINDS)[number];

export const ATTENDANCE_PERMISSION_CODES = [
  "attendance.session.create",
  "attendance.session.read",
  "attendance.qr.manage",
  "attendance.record.manual_mark",
  "attendance.record.correct",
  "attendance.report.read",
] as const;
export type AttendancePermissionCode = (typeof ATTENDANCE_PERMISSION_CODES)[number];

export const ATTENDANCE_ACTION_CODES = [
  "attendance.session.create",
  "attendance.session.open",
  "attendance.session.close",
  "attendance.session.cancel",
  "attendance.qr.issue",
  "attendance.qr.revoke",
  "attendance.qr.checkin",
  "attendance.record.manual_mark",
  "attendance.record.reconcile",
  "attendance.record.correct",
] as const;
export type AttendanceAuditActionCode = (typeof ATTENDANCE_ACTION_CODES)[number];

export const ATTENDANCE_FAILURE_CATEGORIES = [
  "unauthenticated",
  "unauthorized",
  "member_ineligible",
  "scope_mismatch",
  "invalid_input",
  "session_unavailable",
  "qr_invalid_or_expired",
  "duplicate_or_conflict",
  "unavailable",
] as const;
export type AttendanceFailureCategory = (typeof ATTENDANCE_FAILURE_CATEGORIES)[number];

const isoTimestamp = z.string().datetime({ offset: true });
const uuid = z.string().uuid();

export const createSessionInputSchema = z
  .object({
    meetingTitle: z.string().trim().min(1).max(200),
    meetingCategory: z.enum(MEETING_CATEGORIES),
    meetingReference: z.string().trim().min(1).max(200).nullable().optional(),
    scheduledStartsAt: isoTimestamp,
    scheduledEndsAt: isoTimestamp,
    windowOpensAt: isoTimestamp,
    lateAfterAt: isoTimestamp,
    windowClosesAt: isoTimestamp,
    paperFallbackEnabled: z.boolean().default(false),
    paperFallbackNote: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const schedStart = Date.parse(val.scheduledStartsAt);
    const schedEnd = Date.parse(val.scheduledEndsAt);
    const winOpen = Date.parse(val.windowOpensAt);
    const lateAt = Date.parse(val.lateAfterAt);
    const winClose = Date.parse(val.windowClosesAt);
    if (schedEnd <= schedStart) {
      ctx.addIssue({
        code: "custom",
        message: "Scheduled end time must be after scheduled start time.",
      });
    }
    if (winOpen > lateAt || lateAt > winClose) {
      ctx.addIssue({
        code: "custom",
        message: "Attendance window timestamps must satisfy opens <= lateAfter <= closes.",
      });
    }
  });
export type CreateSessionInput = z.infer<typeof createSessionInputSchema>;

export const transitionSessionStatusInputSchema = z
  .object({
    sessionReference: uuid,
    targetStatus: z.enum(["open", "closed", "cancelled"]),
    reason: z.string().trim().min(1).max(500).nullable().optional(),
    paperFallbackEnabled: z.boolean().nullable().optional(),
    paperFallbackNote: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.targetStatus === "cancelled" && !val.reason) {
      ctx.addIssue({
        code: "custom",
        message: "Cancelling an attendance session requires a reason.",
      });
    }
  });
export type TransitionSessionStatusInput = z.infer<typeof transitionSessionStatusInputSchema>;

export const issueQrTokenInputSchema = z
  .object({
    sessionReference: uuid,
    ttlSeconds: z.number().int().min(60).max(3600).default(900),
  })
  .strict();
export type IssueQrTokenInput = z.infer<typeof issueQrTokenInputSchema>;

export const revokeQrTokensInputSchema = z
  .object({
    sessionReference: uuid,
    reason: z.string().trim().min(1).max(200).default("manual_revocation"),
  })
  .strict();
export type RevokeQrTokensInput = z.infer<typeof revokeQrTokensInputSchema>;

export const qrCheckInInputSchema = z
  .object({
    sessionReference: uuid,
    token: z.string().trim().min(16).max(256),
  })
  .strict();
export type QrCheckInInput = z.infer<typeof qrCheckInInputSchema>;

export const manualMarkInputSchema = z
  .object({
    sessionReference: uuid,
    targetMemberId: uuid,
    attendanceStatus: z.enum(MANUAL_ATTENDANCE_STATUSES),
    sourceKind: z.enum(MANUAL_SOURCE_KINDS).default("manual_executive"),
    reason: z.string().trim().min(1).max(1000).nullable().optional(),
    evidenceReference: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.attendanceStatus === "excused" && !val.reason) {
      ctx.addIssue({ code: "custom", message: "Excused attendance requires a reason." });
    }
    if (val.sourceKind === "paper_reconciliation") {
      if (!val.reason) {
        ctx.addIssue({
          code: "custom",
          message: "Paper reconciliation requires a reason.",
        });
      }
      if (!val.evidenceReference) {
        ctx.addIssue({
          code: "custom",
          message: "Paper reconciliation requires an evidence reference.",
        });
      }
    }
  });
export type ManualMarkInput = z.infer<typeof manualMarkInputSchema>;

export const correctAttendanceInputSchema = z
  .object({
    sessionReference: uuid,
    targetMemberId: uuid,
    newStatus: z.enum(ATTENDANCE_STATUSES),
    reason: z.string().trim().min(1).max(1000),
    evidenceReference: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict();
export type CorrectAttendanceInput = z.infer<typeof correctAttendanceInputSchema>;

export interface AttendanceActorCapabilities {
  readonly accountType: "member" | "non_member_executive" | null;
  readonly memberId: string | null;
  readonly canMemberAttend: boolean;
  readonly canCreateSession: boolean;
  readonly canReadSession: boolean;
  readonly canManageQr: boolean;
  readonly canManualMark: boolean;
  readonly canCorrectRecord: boolean;
  readonly canReadReport: boolean;
}

export interface AttendanceSessionSummary {
  readonly sessionReference: string;
  readonly meetingTitle: string;
  readonly meetingCategory: MeetingCategory;
  readonly meetingReference: string | null;
  readonly scheduledStartsAt: string;
  readonly scheduledEndsAt: string;
  readonly status: AttendanceSessionStatus;
  readonly windowOpensAt: string;
  readonly lateAfterAt: string;
  readonly windowClosesAt: string;
  readonly paperFallbackEnabled: boolean;
  readonly createdAt: string;
  readonly presentCount: number;
  readonly lateCount: number;
  readonly excusedCount: number;
  readonly derivedAbsentCount: number;
}

export interface CreatedSessionResult {
  readonly sessionReference: string;
  readonly status: AttendanceSessionStatus;
  readonly createdAt: string;
}

export interface TransitionSessionResult {
  readonly sessionReference: string;
  readonly previousStatus: AttendanceSessionStatus;
  readonly resultingStatus: AttendanceSessionStatus;
  readonly closedAt: string | null;
  readonly cancelledAt: string | null;
}

export interface IssuedQrToken {
  readonly sessionReference: string;
  readonly rawToken: string;
  readonly tokenSequence: number;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface QrCheckInReceipt {
  readonly recordId: string;
  readonly sessionReference: string;
  readonly attendanceStatus: "present" | "late";
  readonly recordedAt: string;
}

export interface ManualMarkReceipt {
  readonly recordId: string;
  readonly sessionReference: string;
  readonly memberId: string;
  readonly attendanceStatus: ManualAttendanceStatus;
  readonly sourceKind: ManualSourceKind;
  readonly recordedAt: string;
}

export interface CorrectionReceipt {
  readonly recordId: string;
  readonly sessionReference: string;
  readonly memberId: string;
  readonly previousStatus: AttendanceStatus;
  readonly resultingStatus: AttendanceStatus;
  readonly updatedAt: string;
}

export interface MemberAttendanceHistoryItem {
  readonly sessionReference: string;
  readonly meetingTitle: string;
  readonly meetingCategory: MeetingCategory;
  readonly meetingReference: string | null;
  readonly scheduledStartsAt: string;
  readonly scheduledEndsAt: string;
  readonly sessionStatus: AttendanceSessionStatus;
  readonly windowOpensAt: string;
  readonly lateAfterAt: string;
  readonly windowClosesAt: string;
  readonly effectiveStatus: EffectiveAttendanceStatus;
  readonly isDerivedAbsent: boolean;
  readonly sourceKind: AttendanceSourceKind | null;
  readonly recordedAt: string | null;
  readonly reason: string | null;
}

export interface AttendanceReportEntry {
  readonly memberId: string;
  readonly membershipStatus: string;
  readonly effectiveStatus: EffectiveAttendanceStatus;
  readonly isDerivedAbsent: boolean;
  readonly sourceKind: AttendanceSourceKind | null;
  readonly recordedAt: string | null;
  readonly recordedByAuthUserId: string | null;
  readonly reason: string | null;
  readonly evidenceReference: string | null;
}

export interface AttendanceSessionReport {
  readonly sessionReference: string;
  readonly meetingTitle: string;
  readonly meetingCategory: MeetingCategory;
  readonly meetingReference: string | null;
  readonly sessionStatus: AttendanceSessionStatus;
  readonly windowOpensAt: string;
  readonly lateAfterAt: string;
  readonly windowClosesAt: string;
  readonly closedAt: string | null;
  readonly paperFallbackEnabled: boolean;
  readonly paperFallbackNote: string | null;
  readonly entries: readonly AttendanceReportEntry[];
}

export interface AttendanceRecordHistoryEntry {
  readonly historyId: string;
  readonly sessionReference: string;
  readonly memberId: string;
  readonly previousStatus: AttendanceStatus | null;
  readonly resultingStatus: AttendanceStatus;
  readonly sourceKind: AttendanceSourceKind;
  readonly actorAuthUserId: string;
  readonly actorAppointmentId: string | null;
  readonly reason: string | null;
  readonly evidenceReference: string | null;
  readonly occurredAt: string;
}
