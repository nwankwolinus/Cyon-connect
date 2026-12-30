import {
  ATTENDANCE_SESSION_STATUSES,
  correctAttendanceInputSchema,
  createSessionInputSchema,
  issueQrTokenInputSchema,
  manualMarkInputSchema,
  qrCheckInInputSchema,
  revokeQrTokensInputSchema,
  transitionSessionStatusInputSchema,
} from "@/modules/attendance/domain/contracts";
import type { ZodIssue } from "zod";
import type {
  AttendanceActorCapabilities,
  AttendanceAuditActionCode,
  AttendanceFailureAuditLogger,
  AttendanceFailureCategory,
  AttendanceRecordHistoryEntry,
  AttendanceRepository,
  AttendanceRepositoryErrorKind,
  AttendanceSessionReport,
  AttendanceSessionStatus,
  AttendanceSessionSummary,
  CorrectionReceipt,
  CreatedSessionResult,
  IssuedQrToken,
  ManualMarkReceipt,
  MemberAvailableAttendanceSession,
  MemberAttendanceHistoryItem,
  QrCheckInReceipt,
  TransitionSessionResult,
  TrustedAttendanceCaller,
} from "./ports";

export type AttendanceServiceOutcome<T> =
  | { readonly kind: "permitted"; readonly value: T }
  | {
      readonly kind: "invalid";
      readonly errors?: readonly AttendanceValidationError[];
    }
  | {
      readonly kind:
        | "unauthenticated"
        | "denied"
        | "member_ineligible"
        | "session_unavailable"
        | "qr_invalid_or_expired"
        | "location_attestation_unavailable"
        | "conflict"
        | "unavailable";
    };

export interface AttendanceValidationError {
  readonly field: string;
  readonly message: string;
}

function createSessionValidationErrors(issues: readonly ZodIssue[]) {
  return issues.slice(0, 5).map((issue): AttendanceValidationError => {
    const field = issue.path.map(String).join(".") || "request";
    const message =
      issue.code === "unrecognized_keys"
        ? `Unexpected field(s): ${issue.keys.join(", ")}.`
        : issue.message;
    return { field, message };
  });
}

export interface AttendanceServiceDependencies {
  readonly caller: TrustedAttendanceCaller;
  readonly repository: AttendanceRepository;
  readonly failureAudit: AttendanceFailureAuditLogger;
}

function mapRepositoryError(
  kind: AttendanceRepositoryErrorKind,
): Exclude<AttendanceServiceOutcome<never>["kind"], "permitted" | "unauthenticated"> {
  switch (kind) {
    case "denied":
    case "scope_mismatch":
      return "denied";
    case "member_ineligible":
      return "member_ineligible";
    case "invalid":
      return "invalid";
    case "session_unavailable":
      return "session_unavailable";
    case "qr_invalid_or_expired":
      return "qr_invalid_or_expired";
    case "location_attestation_unavailable":
      return "location_attestation_unavailable";
    case "conflict":
      return "conflict";
    case "unavailable":
      return "unavailable";
  }
}

function mapAuditCategory(kind: AttendanceRepositoryErrorKind): AttendanceFailureCategory {
  switch (kind) {
    case "denied":
      return "unauthorized";
    case "scope_mismatch":
      return "scope_mismatch";
    case "member_ineligible":
      return "member_ineligible";
    case "invalid":
      return "invalid_input";
    case "session_unavailable":
      return "session_unavailable";
    case "qr_invalid_or_expired":
      return "qr_invalid_or_expired";
    case "location_attestation_unavailable":
      return "invalid_input";
    case "conflict":
      return "duplicate_or_conflict";
    case "unavailable":
      return "unavailable";
  }
}

async function safeRecordFailure(
  audit: AttendanceFailureAuditLogger,
  input: {
    readonly actorAuthUserId: string | null;
    readonly sessionReference: string | null;
    readonly actionCode: AttendanceAuditActionCode;
    readonly failureCategory: AttendanceFailureCategory;
  },
) {
  try {
    await audit.recordFailure(input);
  } catch {
    // Bounded failure telemetry is best-effort and must never mask or leak authoritative failures.
  }
}

function transitionActionFor(
  targetStatus: "open" | "closed" | "cancelled",
): AttendanceAuditActionCode {
  if (targetStatus === "open") return "attendance.session.open";
  if (targetStatus === "closed") return "attendance.session.close";
  return "attendance.session.cancel";
}

/**
 * Application-layer use cases for CYON Connect attendance sessions, QR check-in, administrative
 * manual marking, paper reconciliation, audited corrections, member history, and reports.
 */
export function createAttendanceServices(deps: AttendanceServiceDependencies) {
  async function requireAuthUserId(
    auditAction?: AttendanceAuditActionCode,
    sessionReference: string | null = null,
  ): Promise<string | null> {
    const authUserId = await deps.caller.getVerifiedAuthUserId();
    if (!authUserId && auditAction) {
      await safeRecordFailure(deps.failureAudit, {
        actorAuthUserId: null,
        sessionReference,
        actionCode: auditAction,
        failureCategory: "unauthenticated",
      });
    }
    return authUserId;
  }

  return {
    async getMyCapabilities(): Promise<AttendanceServiceOutcome<AttendanceActorCapabilities>> {
      try {
        const authUserId = await requireAuthUserId();
        if (!authUserId) return { kind: "unauthenticated" };
        const res = await deps.repository.getMyCapabilities();
        if (!res.ok) return { kind: mapRepositoryError(res.errorKind) };
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async createSession(input: unknown): Promise<AttendanceServiceOutcome<CreatedSessionResult>> {
      const parsed = createSessionInputSchema.safeParse(input);
      const authUserId = await requireAuthUserId("attendance.session.create");
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference: null,
          actionCode: "attendance.session.create",
          failureCategory: "invalid_input",
        });
        return {
          kind: "invalid",
          errors: createSessionValidationErrors(parsed.error.issues),
        };
      }
      try {
        const res = await deps.repository.createSession(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference: null,
            actionCode: "attendance.session.create",
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async transitionSessionStatus(
      input: unknown,
    ): Promise<AttendanceServiceOutcome<TransitionSessionResult>> {
      const parsed = transitionSessionStatusInputSchema.safeParse(input);
      const actionCode = parsed.success
        ? transitionActionFor(parsed.data.targetStatus)
        : "attendance.session.open";
      const sessionReference = parsed.success ? parsed.data.sessionReference : null;
      const authUserId = await requireAuthUserId(actionCode, sessionReference);
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference,
          actionCode,
          failureCategory: "invalid_input",
        });
        return { kind: "invalid" };
      }
      try {
        const res = await deps.repository.transitionSessionStatus(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference,
            actionCode,
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async issueQrToken(input: unknown): Promise<AttendanceServiceOutcome<IssuedQrToken>> {
      const parsed = issueQrTokenInputSchema.safeParse(input);
      const sessionReference = parsed.success ? parsed.data.sessionReference : null;
      const authUserId = await requireAuthUserId("attendance.qr.issue", sessionReference);
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference,
          actionCode: "attendance.qr.issue",
          failureCategory: "invalid_input",
        });
        return { kind: "invalid" };
      }
      try {
        const res = await deps.repository.issueQrToken(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference,
            actionCode: "attendance.qr.issue",
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async revokeQrTokens(input: unknown): Promise<AttendanceServiceOutcome<number>> {
      const parsed = revokeQrTokensInputSchema.safeParse(input);
      const sessionReference = parsed.success ? parsed.data.sessionReference : null;
      const authUserId = await requireAuthUserId("attendance.qr.revoke", sessionReference);
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference,
          actionCode: "attendance.qr.revoke",
          failureCategory: "invalid_input",
        });
        return { kind: "invalid" };
      }
      try {
        const res = await deps.repository.revokeQrTokens(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference,
            actionCode: "attendance.qr.revoke",
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async submitQrCheckIn(input: unknown): Promise<AttendanceServiceOutcome<QrCheckInReceipt>> {
      const parsed = qrCheckInInputSchema.safeParse(input);
      const sessionReference = parsed.success ? parsed.data.sessionReference : null;
      const authUserId = await requireAuthUserId("attendance.qr.checkin", sessionReference);
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference,
          actionCode: "attendance.qr.checkin",
          failureCategory: "invalid_input",
        });
        return { kind: "invalid" };
      }
      try {
        const res = await deps.repository.recordQrAttendance(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference,
            actionCode: "attendance.qr.checkin",
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async recordManualAttendance(
      input: unknown,
    ): Promise<AttendanceServiceOutcome<ManualMarkReceipt>> {
      const parsed = manualMarkInputSchema.safeParse(input);
      const actionCode: AttendanceAuditActionCode =
        parsed.success && parsed.data.sourceKind === "paper_reconciliation"
          ? "attendance.record.reconcile"
          : "attendance.record.manual_mark";
      const sessionReference = parsed.success ? parsed.data.sessionReference : null;
      const authUserId = await requireAuthUserId(actionCode, sessionReference);
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference,
          actionCode,
          failureCategory: "invalid_input",
        });
        return { kind: "invalid" };
      }
      try {
        const res = await deps.repository.recordManualAttendance(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference,
            actionCode,
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async correctAttendanceRecord(
      input: unknown,
    ): Promise<AttendanceServiceOutcome<CorrectionReceipt>> {
      const parsed = correctAttendanceInputSchema.safeParse(input);
      const sessionReference = parsed.success ? parsed.data.sessionReference : null;
      const authUserId = await requireAuthUserId("attendance.record.correct", sessionReference);
      if (!authUserId) return { kind: "unauthenticated" };
      if (!parsed.success) {
        await safeRecordFailure(deps.failureAudit, {
          actorAuthUserId: authUserId,
          sessionReference,
          actionCode: "attendance.record.correct",
          failureCategory: "invalid_input",
        });
        return { kind: "invalid" };
      }
      try {
        const res = await deps.repository.correctAttendanceRecord(parsed.data);
        if (!res.ok) {
          await safeRecordFailure(deps.failureAudit, {
            actorAuthUserId: authUserId,
            sessionReference,
            actionCode: "attendance.record.correct",
            failureCategory: mapAuditCategory(res.errorKind),
          });
          return { kind: mapRepositoryError(res.errorKind) };
        }
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async listMyAttendanceHistory(
      limit = 50,
    ): Promise<AttendanceServiceOutcome<readonly MemberAttendanceHistoryItem[]>> {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return { kind: "invalid" };
      try {
        const authUserId = await requireAuthUserId();
        if (!authUserId) return { kind: "unauthenticated" };
        const res = await deps.repository.listMyAttendanceHistory(limit);
        if (!res.ok) return { kind: mapRepositoryError(res.errorKind) };
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async listMyAvailableAttendanceSessions(
      limit = 20,
    ): Promise<AttendanceServiceOutcome<readonly MemberAvailableAttendanceSession[]>> {
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return { kind: "invalid" };
      try {
        const authUserId = await requireAuthUserId();
        if (!authUserId) return { kind: "unauthenticated" };
        const res = await deps.repository.listMyAvailableAttendanceSessions(limit);
        if (!res.ok) return { kind: mapRepositoryError(res.errorKind) };
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async listParishSessions(filter?: {
      readonly status?: string | null;
      readonly limit?: number;
    }): Promise<AttendanceServiceOutcome<readonly AttendanceSessionSummary[]>> {
      const limit = filter?.limit ?? 50;
      const status = filter?.status ?? null;
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100 ||
        (status !== null && !(ATTENDANCE_SESSION_STATUSES as readonly string[]).includes(status))
      ) {
        return { kind: "invalid" };
      }
      try {
        const authUserId = await requireAuthUserId();
        if (!authUserId) return { kind: "unauthenticated" };
        const res = await deps.repository.listParishSessions({
          status: status as AttendanceSessionStatus | null,
          limit,
        });
        if (!res.ok) return { kind: mapRepositoryError(res.errorKind) };
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async getSessionReport(
      sessionReference: string,
    ): Promise<AttendanceServiceOutcome<AttendanceSessionReport>> {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionReference)
      ) {
        return { kind: "invalid" };
      }
      try {
        const authUserId = await requireAuthUserId();
        if (!authUserId) return { kind: "unauthenticated" };
        const res = await deps.repository.getSessionReport(sessionReference);
        if (!res.ok) return { kind: mapRepositoryError(res.errorKind) };
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },

    async getRecordHistory(
      sessionReference: string,
      targetMemberId?: string | null,
    ): Promise<AttendanceServiceOutcome<readonly AttendanceRecordHistoryEntry[]>> {
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (
        !uuidPattern.test(sessionReference) ||
        (targetMemberId !== undefined &&
          targetMemberId !== null &&
          !uuidPattern.test(targetMemberId))
      ) {
        return { kind: "invalid" };
      }
      try {
        const authUserId = await requireAuthUserId();
        if (!authUserId) return { kind: "unauthenticated" };
        const res = await deps.repository.getRecordHistory(sessionReference, targetMemberId);
        if (!res.ok) return { kind: mapRepositoryError(res.errorKind) };
        return { kind: "permitted", value: res.value };
      } catch {
        return { kind: "unavailable" };
      }
    },
  };
}
