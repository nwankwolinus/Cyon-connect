import type {
  AttendanceActorCapabilities,
  AttendanceAuditActionCode,
  AttendanceFailureCategory,
  AttendanceRecordHistoryEntry,
  AttendanceSessionReport,
  AttendanceSessionStatus,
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
  RevokeQrTokensInput,
  TransitionSessionResult,
  TransitionSessionStatusInput,
} from "@/modules/attendance/domain/contracts";

export { parseAttendanceQrPayload } from "@/modules/attendance/domain/qr-payload";

export type {
  AttendanceActorCapabilities,
  AttendanceAuditActionCode,
  AttendanceFailureCategory,
  AttendanceRecordHistoryEntry,
  AttendanceSessionReport,
  AttendanceSessionStatus,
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
  RevokeQrTokensInput,
  TransitionSessionResult,
  TransitionSessionStatusInput,
};

export type AttendanceRepositoryErrorKind =
  | "denied"
  | "member_ineligible"
  | "scope_mismatch"
  | "invalid"
  | "session_unavailable"
  | "qr_invalid_or_expired"
  | "location_attestation_unavailable"
  | "conflict"
  | "unavailable";

export type RepositoryResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errorKind: AttendanceRepositoryErrorKind };

export interface TrustedAttendanceCaller {
  getVerifiedAuthUserId(): Promise<string | null>;
}

export interface AttendanceRepository {
  getMyCapabilities(): Promise<RepositoryResult<AttendanceActorCapabilities>>;
  createSession(input: CreateSessionInput): Promise<RepositoryResult<CreatedSessionResult>>;
  transitionSessionStatus(
    input: TransitionSessionStatusInput,
  ): Promise<RepositoryResult<TransitionSessionResult>>;
  issueQrToken(input: IssueQrTokenInput): Promise<RepositoryResult<IssuedQrToken>>;
  revokeQrTokens(input: RevokeQrTokensInput): Promise<RepositoryResult<number>>;
  recordQrAttendance(input: QrCheckInInput): Promise<RepositoryResult<QrCheckInReceipt>>;
  recordManualAttendance(input: ManualMarkInput): Promise<RepositoryResult<ManualMarkReceipt>>;
  correctAttendanceRecord(
    input: CorrectAttendanceInput,
  ): Promise<RepositoryResult<CorrectionReceipt>>;
  listMyAttendanceHistory(
    limit: number,
  ): Promise<RepositoryResult<readonly MemberAttendanceHistoryItem[]>>;
  listMyAvailableAttendanceSessions(
    limit: number,
  ): Promise<RepositoryResult<readonly MemberAvailableAttendanceSession[]>>;
  listParishSessions(filter: {
    readonly status?: AttendanceSessionStatus | null;
    readonly limit: number;
  }): Promise<RepositoryResult<readonly AttendanceSessionSummary[]>>;
  getSessionReport(sessionReference: string): Promise<RepositoryResult<AttendanceSessionReport>>;
  getRecordHistory(
    sessionReference: string,
    targetMemberId?: string | null,
  ): Promise<RepositoryResult<readonly AttendanceRecordHistoryEntry[]>>;
}

export interface AttendanceFailureAuditLogger {
  recordFailure(input: {
    readonly actorAuthUserId: string | null;
    readonly sessionReference: string | null;
    readonly actionCode: AttendanceAuditActionCode;
    readonly failureCategory: AttendanceFailureCategory;
  }): Promise<void>;
}
