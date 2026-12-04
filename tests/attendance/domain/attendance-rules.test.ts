import { describe, expect, it } from "vitest";
import {
  correctAttendanceInputSchema,
  createSessionInputSchema,
  manualMarkInputSchema,
  transitionSessionStatusInputSchema,
} from "@/modules/attendance/domain/contracts";
import {
  deriveEffectiveAttendanceStatus,
  evaluateSessionTransition,
} from "@/modules/attendance/domain/session-lifecycle";
import {
  evaluateCorrectionRequest,
  evaluateManualMarkRequest,
  evaluateQrCheckInAttempt,
} from "@/modules/attendance/domain/attendance-rules";

describe("attendance domain lifecycle, QR rules, manual marking, and derived absence", () => {
  it("validates session schedule/window ordering and cancellation reason requirements", () => {
    const valid = createSessionInputSchema.safeParse({
      meetingTitle: "Monthly General Meeting",
      meetingCategory: "monthly_general_meeting",
      meetingReference: "MGM-2026-12",
      scheduledStartsAt: "2026-12-13T14:00:00.000Z",
      scheduledEndsAt: "2026-12-13T16:00:00.000Z",
      windowOpensAt: "2026-12-13T13:45:00.000Z",
      lateAfterAt: "2026-12-13T14:15:00.000Z",
      windowClosesAt: "2026-12-13T15:30:00.000Z",
      paperFallbackEnabled: false,
    });
    expect(valid.success).toBe(true);

    const badWindow = createSessionInputSchema.safeParse({
      meetingTitle: "Monthly General Meeting",
      meetingCategory: "monthly_general_meeting",
      scheduledStartsAt: "2026-12-13T14:00:00.000Z",
      scheduledEndsAt: "2026-12-13T16:00:00.000Z",
      windowOpensAt: "2026-12-13T14:30:00.000Z",
      lateAfterAt: "2026-12-13T14:15:00.000Z",
      windowClosesAt: "2026-12-13T15:30:00.000Z",
    });
    expect(badWindow.success).toBe(false);

    expect(
      transitionSessionStatusInputSchema.safeParse({
        sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
        targetStatus: "cancelled",
      }).success,
    ).toBe(false);
  });

  it("enforces session transitions and prevents premature absence derivation (FR-ATT-007)", () => {
    const t0 = Date.parse("2026-12-13T14:00:00.000Z");
    const closeAt = Date.parse("2026-12-13T15:30:00.000Z");

    expect(
      evaluateSessionTransition({
        currentStatus: "draft",
        targetStatus: "open",
        windowClosesAtMs: closeAt,
        nowMs: t0,
      }),
    ).toEqual({ allowed: true, targetStatus: "open" });

    expect(
      evaluateSessionTransition({
        currentStatus: "draft",
        targetStatus: "open",
        windowClosesAtMs: closeAt,
        nowMs: closeAt + 1000,
      }),
    ).toEqual({ allowed: false, reason: "window_elapsed" });

    expect(
      evaluateSessionTransition({
        currentStatus: "closed",
        targetStatus: "open",
        windowClosesAtMs: closeAt,
        nowMs: t0,
      }),
    ).toEqual({ allowed: false, reason: "terminal_status" });

    // Open session within window never marks missing member absent
    expect(
      deriveEffectiveAttendanceStatus({
        recordedStatus: null,
        sessionStatus: "open",
        windowClosesAtMs: closeAt,
        nowMs: t0,
        memberEligibleAtWindowClose: true,
      }),
    ).toEqual({ effectiveStatus: "pending", isDerivedAbsent: false });

    // Closed session or past-window open session derives absent only for members eligible at close
    expect(
      deriveEffectiveAttendanceStatus({
        recordedStatus: null,
        sessionStatus: "closed",
        windowClosesAtMs: closeAt,
        nowMs: t0,
        memberEligibleAtWindowClose: true,
      }),
    ).toEqual({ effectiveStatus: "absent", isDerivedAbsent: true });

    expect(
      deriveEffectiveAttendanceStatus({
        recordedStatus: null,
        sessionStatus: "closed",
        windowClosesAtMs: closeAt,
        nowMs: t0,
        memberEligibleAtWindowClose: false,
      }),
    ).toEqual({ effectiveStatus: "pending", isDerivedAbsent: false });

    // Cancelled session never derives absent
    expect(
      deriveEffectiveAttendanceStatus({
        recordedStatus: null,
        sessionStatus: "cancelled",
        windowClosesAtMs: closeAt,
        nowMs: closeAt + 60_000,
        memberEligibleAtWindowClose: true,
      }),
    ).toEqual({ effectiveStatus: "pending", isDerivedAbsent: false });
  });

  it("enforces QR check-in auth, member status, parish, session, validity, timestamp, and replay rules", () => {
    const base = {
      isAuthenticated: true,
      accountStatus: "active" as const,
      accountType: "member" as const,
      membershipStatus: "active" as const,
      memberParishId: "parish-1",
      sessionParishId: "parish-1",
      sessionStatus: "open" as const,
      windowOpensAtMs: 1000,
      lateAfterAtMs: 2000,
      windowClosesAtMs: 3000,
      tokenSessionMatches: true,
      tokenRevoked: false,
      tokenIssuedAtMs: 1000,
      tokenExpiresAtMs: 2500,
      nowMs: 1500,
      hasExistingRecord: false,
    };

    expect(evaluateQrCheckInAttempt(base)).toEqual({ allowed: true, attendanceStatus: "present" });
    expect(evaluateQrCheckInAttempt({ ...base, nowMs: 2200 })).toEqual({
      allowed: true,
      attendanceStatus: "late",
    });
    expect(evaluateQrCheckInAttempt({ ...base, isAuthenticated: false })).toEqual({
      allowed: false,
      reason: "unauthenticated",
    });
    expect(evaluateQrCheckInAttempt({ ...base, accountType: "non_member_executive", memberParishId: null })).toEqual({
      allowed: false,
      reason: "non_member_account",
    });
    expect(evaluateQrCheckInAttempt({ ...base, membershipStatus: "suspended" })).toEqual({
      allowed: false,
      reason: "member_not_active",
    });
    expect(evaluateQrCheckInAttempt({ ...base, memberParishId: "parish-2" })).toEqual({
      allowed: false,
      reason: "parish_scope_mismatch",
    });
    expect(evaluateQrCheckInAttempt({ ...base, tokenSessionMatches: false })).toEqual({
      allowed: false,
      reason: "qr_session_mismatch",
    });
    expect(evaluateQrCheckInAttempt({ ...base, tokenRevoked: true })).toEqual({
      allowed: false,
      reason: "qr_revoked",
    });
    expect(evaluateQrCheckInAttempt({ ...base, nowMs: 2600 })).toEqual({
      allowed: false,
      reason: "qr_expired",
    });
    expect(evaluateQrCheckInAttempt({ ...base, hasExistingRecord: true })).toEqual({
      allowed: false,
      reason: "duplicate_attendance",
    });
  });

  it("enforces manual marking, paper reconciliation evidence, and correction contracts", () => {
    expect(
      manualMarkInputSchema.safeParse({
        sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
        targetMemberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
        attendanceStatus: "present",
        sourceKind: "paper_reconciliation",
        reason: "Physical sheet verified",
      }).success,
    ).toBe(false);

    expect(
      evaluateManualMarkRequest({
        sessionStatus: "closed",
        sessionParishId: "parish-1",
        targetMemberParishId: "parish-1",
        targetMembershipStatus: "active",
        sourceKind: "paper_reconciliation",
        attendanceStatus: "present",
        hasExistingRecord: false,
        reason: "Signed paper register",
        evidenceReference: "SHEET-01",
      }),
    ).toEqual({ allowed: true });

    expect(
      evaluateManualMarkRequest({
        sessionStatus: "open",
        sessionParishId: "parish-1",
        targetMemberParishId: "parish-1",
        targetMembershipStatus: "active",
        sourceKind: "manual_executive",
        attendanceStatus: "present",
        hasExistingRecord: true,
      }),
    ).toEqual({ allowed: false, reason: "existing_record_requires_correction" });

    expect(
      evaluateCorrectionRequest({
        sessionStatus: "closed",
        sessionParishId: "parish-1",
        targetMemberParishId: "parish-1",
        windowClosesAtMs: 1000,
        nowMs: 2000,
        currentEffectiveStatus: "absent",
        newStatus: "excused",
        reason: "Authorized parish errand",
      }),
    ).toEqual({ allowed: true });

    expect(
      correctAttendanceInputSchema.safeParse({
        sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
        targetMemberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
        newStatus: "late",
        reason: "   ",
      }).success,
    ).toBe(false);
  });
});
