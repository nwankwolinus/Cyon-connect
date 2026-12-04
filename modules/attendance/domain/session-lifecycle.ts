import type {
  AttendanceSessionStatus,
  AttendanceStatus,
  EffectiveAttendanceStatus,
} from "./contracts";

export type SessionTransitionDecision =
  | { readonly allowed: true; readonly targetStatus: "open" | "closed" | "cancelled" }
  | {
      readonly allowed: false;
      readonly reason:
        | "same_status_noop"
        | "terminal_status"
        | "invalid_transition"
        | "window_elapsed"
        | "cancellation_reason_required";
    };

/** Validates attendance session lifecycle state transitions (`draft -> open -> closed`, or `cancelled`). */
export function evaluateSessionTransition(input: {
  readonly currentStatus: AttendanceSessionStatus;
  readonly targetStatus: "open" | "closed" | "cancelled";
  readonly windowClosesAtMs: number;
  readonly nowMs: number;
  readonly reason?: string | null;
}): SessionTransitionDecision {
  const { currentStatus, targetStatus, windowClosesAtMs, nowMs, reason } = input;
  if (currentStatus === targetStatus) {
    return { allowed: false, reason: "same_status_noop" };
  }
  if (currentStatus === "closed" || currentStatus === "cancelled") {
    return { allowed: false, reason: "terminal_status" };
  }

  const valid =
    (currentStatus === "draft" && (targetStatus === "open" || targetStatus === "cancelled")) ||
    (currentStatus === "open" && (targetStatus === "closed" || targetStatus === "cancelled"));
  if (!valid) {
    return { allowed: false, reason: "invalid_transition" };
  }

  if (targetStatus === "open" && nowMs > windowClosesAtMs) {
    return { allowed: false, reason: "window_elapsed" };
  }
  if (targetStatus === "cancelled" && (!reason || reason.trim().length === 0)) {
    return { allowed: false, reason: "cancellation_reason_required" };
  }
  return { allowed: true, targetStatus };
}

/**
 * Derives an eligible member's effective status for a session, strictly prohibiting premature
 * `absent` derivation before the session is closed or its attendance window closes (FR-ATT-007).
 */
export function deriveEffectiveAttendanceStatus(input: {
  readonly recordedStatus: AttendanceStatus | null;
  readonly sessionStatus: AttendanceSessionStatus;
  readonly windowClosesAtMs: number;
  readonly nowMs: number;
  readonly memberEligibleAtWindowClose: boolean;
}): { readonly effectiveStatus: EffectiveAttendanceStatus; readonly isDerivedAbsent: boolean } {
  if (input.recordedStatus !== null) {
    return { effectiveStatus: input.recordedStatus, isDerivedAbsent: false };
  }
  if (input.sessionStatus === "draft" || input.sessionStatus === "cancelled") {
    return { effectiveStatus: "pending", isDerivedAbsent: false };
  }

  const hasWindowClosed =
    input.sessionStatus === "closed" ||
    (input.sessionStatus === "open" && input.nowMs > input.windowClosesAtMs);

  if (hasWindowClosed && input.memberEligibleAtWindowClose) {
    return { effectiveStatus: "absent", isDerivedAbsent: true };
  }

  return { effectiveStatus: "pending", isDerivedAbsent: false };
}
