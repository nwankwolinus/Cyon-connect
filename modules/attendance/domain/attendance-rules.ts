import type {
  AttendanceSessionStatus,
  AttendanceStatus,
  ManualAttendanceStatus,
  ManualSourceKind,
} from "./contracts";

export type QrCheckInDomainDecision =
  | { readonly allowed: true; readonly attendanceStatus: "present" | "late" }
  | {
      readonly allowed: false;
      readonly reason:
        | "unauthenticated"
        | "account_not_active"
        | "non_member_account"
        | "member_not_active"
        | "parish_scope_mismatch"
        | "session_not_open"
        | "window_not_open"
        | "qr_session_mismatch"
        | "qr_revoked"
        | "qr_expired"
        | "duplicate_attendance";
    };

/**
 * Enforces pure domain invariants for session-scoped QR attendance (FR-ATT-002/003/004, FR-SEC-019):
 * QR tokens never replace member authentication or parish/session/window checks.
 */
export function evaluateQrCheckInAttempt(input: {
  readonly isAuthenticated: boolean;
  readonly accountStatus: "pending_activation" | "active" | "suspended" | "deactivated";
  readonly accountType: "member" | "non_member_executive";
  readonly membershipStatus: "pending" | "active" | "inactive" | "suspended" | "archived" | null;
  readonly memberParishId: string | null;
  readonly sessionParishId: string;
  readonly sessionStatus: AttendanceSessionStatus;
  readonly windowOpensAtMs: number;
  readonly lateAfterAtMs: number;
  readonly windowClosesAtMs: number;
  readonly tokenSessionMatches: boolean;
  readonly tokenRevoked: boolean;
  readonly tokenIssuedAtMs: number;
  readonly tokenExpiresAtMs: number;
  readonly nowMs: number;
  readonly hasExistingRecord: boolean;
}): QrCheckInDomainDecision {
  if (!input.isAuthenticated) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (input.accountStatus !== "active") {
    return { allowed: false, reason: "account_not_active" };
  }
  if (input.accountType !== "member" || input.memberParishId === null) {
    return { allowed: false, reason: "non_member_account" };
  }
  if (input.membershipStatus !== "active") {
    return { allowed: false, reason: "member_not_active" };
  }
  if (input.memberParishId !== input.sessionParishId) {
    return { allowed: false, reason: "parish_scope_mismatch" };
  }
  if (input.sessionStatus !== "open") {
    return { allowed: false, reason: "session_not_open" };
  }
  if (input.nowMs < input.windowOpensAtMs || input.nowMs > input.windowClosesAtMs) {
    return { allowed: false, reason: "window_not_open" };
  }
  if (!input.tokenSessionMatches) {
    return { allowed: false, reason: "qr_session_mismatch" };
  }
  if (input.tokenRevoked) {
    return { allowed: false, reason: "qr_revoked" };
  }
  if (input.nowMs < input.tokenIssuedAtMs || input.nowMs > input.tokenExpiresAtMs) {
    return { allowed: false, reason: "qr_expired" };
  }
  if (input.hasExistingRecord) {
    return { allowed: false, reason: "duplicate_attendance" };
  }

  return {
    allowed: true,
    attendanceStatus: input.nowMs <= input.lateAfterAtMs ? "present" : "late",
  };
}

export type ManualMarkDomainDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason:
        | "session_not_eligible"
        | "target_member_ineligible"
        | "parish_scope_mismatch"
        | "existing_record_requires_correction"
        | "reason_required"
        | "evidence_reference_required";
    };

/** Evaluates domain rules for administrative manual marking and paper reconciliation (FR-ATT-005/006/010). */
export function evaluateManualMarkRequest(input: {
  readonly sessionStatus: AttendanceSessionStatus;
  readonly sessionParishId: string;
  readonly targetMemberParishId: string;
  readonly targetMembershipStatus: "pending" | "active" | "inactive" | "suspended" | "archived";
  readonly sourceKind: ManualSourceKind;
  readonly attendanceStatus: ManualAttendanceStatus;
  readonly hasExistingRecord: boolean;
  readonly reason?: string | null;
  readonly evidenceReference?: string | null;
}): ManualMarkDomainDecision {
  if (input.sourceKind === "manual_executive" && input.sessionStatus !== "open") {
    return { allowed: false, reason: "session_not_eligible" };
  }
  if (
    input.sourceKind === "paper_reconciliation" &&
    input.sessionStatus !== "open" &&
    input.sessionStatus !== "closed"
  ) {
    return { allowed: false, reason: "session_not_eligible" };
  }
  if (input.targetMemberParishId !== input.sessionParishId) {
    return { allowed: false, reason: "parish_scope_mismatch" };
  }
  if (input.targetMembershipStatus !== "active") {
    return { allowed: false, reason: "target_member_ineligible" };
  }
  if (input.hasExistingRecord) {
    return { allowed: false, reason: "existing_record_requires_correction" };
  }
  if (
    (input.attendanceStatus === "excused" || input.sourceKind === "paper_reconciliation") &&
    (!input.reason || input.reason.trim().length === 0)
  ) {
    return { allowed: false, reason: "reason_required" };
  }
  if (
    input.sourceKind === "paper_reconciliation" &&
    (!input.evidenceReference || input.evidenceReference.trim().length === 0)
  ) {
    return { allowed: false, reason: "evidence_reference_required" };
  }
  return { allowed: true };
}

export type CorrectionDomainDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason:
        | "session_not_correctable"
        | "parish_scope_mismatch"
        | "no_record_before_window_close"
        | "same_status_noop"
        | "reason_required";
    };

/** Evaluates domain rules for audited attendance corrections (FR-ATT-011). */
export function evaluateCorrectionRequest(input: {
  readonly sessionStatus: AttendanceSessionStatus;
  readonly sessionParishId: string;
  readonly targetMemberParishId: string;
  readonly windowClosesAtMs: number;
  readonly nowMs: number;
  readonly currentEffectiveStatus: AttendanceStatus | "pending";
  readonly newStatus: AttendanceStatus;
  readonly reason?: string | null;
}): CorrectionDomainDecision {
  if (input.sessionStatus !== "open" && input.sessionStatus !== "closed") {
    return { allowed: false, reason: "session_not_correctable" };
  }
  if (input.targetMemberParishId !== input.sessionParishId) {
    return { allowed: false, reason: "parish_scope_mismatch" };
  }
  if (input.currentEffectiveStatus === "pending") {
    return { allowed: false, reason: "no_record_before_window_close" };
  }
  if (input.currentEffectiveStatus === input.newStatus) {
    return { allowed: false, reason: "same_status_noop" };
  }
  if (!input.reason || input.reason.trim().length === 0) {
    return { allowed: false, reason: "reason_required" };
  }
  return { allowed: true };
}
