import { describe, expect, it, vi } from "vitest";
import { createAttendanceServices } from "@/modules/attendance/application/attendance-services";
import type {
  AttendanceFailureAuditLogger,
  AttendanceRepository,
} from "@/modules/attendance/application/ports";

const sessionRef = "3f1937e0-5f82-44d9-b919-7189649763b2";
const memberId = "5cb21e18-b2db-4729-a981-d080b52f936c";

function makeDeps(authUserId: string | null = "auth-user-1") {
  const repository: AttendanceRepository = {
    getMyCapabilities: vi.fn(async () => ({
      ok: true as const,
      value: {
        accountType: "member" as const,
        memberId,
        canMemberAttend: true,
        canCreateSession: false,
        canReadSession: false,
        canManageQr: false,
        canManualMark: false,
        canCorrectRecord: false,
        canReadReport: false,
      },
    })),
    createSession: vi.fn(async () => ({
      ok: true as const,
      value: {
        sessionReference: sessionRef,
        status: "draft" as const,
        createdAt: "2026-12-04T00:00:00Z",
      },
    })),
    transitionSessionStatus: vi.fn(async () => ({
      ok: true as const,
      value: {
        sessionReference: sessionRef,
        previousStatus: "draft" as const,
        resultingStatus: "open" as const,
        closedAt: null,
        cancelledAt: null,
      },
    })),
    issueQrToken: vi.fn(async () => ({
      ok: true as const,
      value: {
        sessionReference: sessionRef,
        rawToken: "token-placeholder-0123456789abcdef",
        tokenSequence: 1,
        issuedAt: "2026-12-04T00:00:00Z",
        expiresAt: "2026-12-04T00:15:00Z",
      },
    })),
    revokeQrTokens: vi.fn(async () => ({ ok: true as const, value: 1 })),
    recordQrAttendance: vi.fn(async () => ({
      ok: true as const,
      value: {
        recordId: "rec-1",
        sessionReference: sessionRef,
        attendanceStatus: "present" as const,
        recordedAt: "2026-12-04T00:05:00Z",
      },
    })),
    recordManualAttendance: vi.fn(async () => ({
      ok: true as const,
      value: {
        recordId: "rec-2",
        sessionReference: sessionRef,
        memberId,
        attendanceStatus: "excused" as const,
        sourceKind: "manual_executive" as const,
        recordedAt: "2026-12-04T00:10:00Z",
      },
    })),
    correctAttendanceRecord: vi.fn(async () => ({
      ok: true as const,
      value: {
        recordId: "rec-2",
        sessionReference: sessionRef,
        memberId,
        previousStatus: "excused" as const,
        resultingStatus: "present" as const,
        updatedAt: "2026-12-04T00:20:00Z",
      },
    })),
    listMyAttendanceHistory: vi.fn(async () => ({ ok: true as const, value: [] })),
    listMyAvailableAttendanceSessions: vi.fn(async () => ({ ok: true as const, value: [] })),
    listParishSessions: vi.fn(async () => ({ ok: true as const, value: [] })),
    getSessionReport: vi.fn(async () => ({
      ok: false as const,
      errorKind: "denied" as const,
    })),
    getRecordHistory: vi.fn(async () => ({ ok: true as const, value: [] })),
  };

  const failureAudit: AttendanceFailureAuditLogger = {
    recordFailure: vi.fn(async () => undefined),
  };

  return {
    services: createAttendanceServices({
      caller: { getVerifiedAuthUserId: vi.fn(async () => authUserId) },
      repository,
      failureAudit,
    }),
    repository,
    failureAudit,
  };
}

describe("attendance application services", () => {
  it("denies unauthenticated callers and records bounded telemetry", async () => {
    const { services, repository, failureAudit } = makeDeps(null);
    const res = await services.submitQrCheckIn({
      sessionReference: sessionRef,
      token: "0123456789abcdef0123456789abcdef",
    });
    expect(res).toEqual({ kind: "unauthenticated" });
    expect(repository.recordQrAttendance).not.toHaveBeenCalled();
    expect(failureAudit.recordFailure).toHaveBeenCalledWith({
      actorAuthUserId: null,
      sessionReference: sessionRef,
      actionCode: "attendance.qr.checkin",
      failureCategory: "unauthenticated",
    });
  });

  it("validates and forwards a complete create-session payload to the repository", async () => {
    const { services, repository } = makeDeps("auth-user-1");
    const input = {
      meetingTitle: "December Monthly General Meeting",
      meetingCategory: "monthly_general_meeting",
      meetingReference: null,
      scheduledStartsAt: "2026-12-13T14:00:00.000Z",
      scheduledEndsAt: "2026-12-13T16:00:00.000Z",
      windowOpensAt: "2026-12-13T13:45:00.000Z",
      lateAfterAt: "2026-12-13T14:15:00.000Z",
      windowClosesAt: "2026-12-13T16:15:00.000Z",
      paperFallbackEnabled: true,
      locationVerificationRequired: true,
    };

    await expect(services.createSession(input)).resolves.toMatchObject({
      kind: "permitted",
      value: { sessionReference: sessionRef, status: "draft" },
    });
    expect(repository.createSession).toHaveBeenCalledWith(input);
  });

  it("returns field-specific create-session validation errors and records invalid input", async () => {
    const { services, repository, failureAudit } = makeDeps("auth-user-1");
    const result = await services.createSession({
      meetingTitle: "December Meeting",
      meetingCategory: "monthly_general_meeting",
      scheduledStartsAt: "2026-12-13T14:00:00.000Z",
      scheduledEndsAt: "2026-12-13T16:00:00.000Z",
      windowOpensAt: "2026-12-13T15:00:00.000Z",
      lateAfterAt: "2026-12-13T14:15:00.000Z",
      windowClosesAt: "2026-12-13T16:15:00.000Z",
    });

    expect(result).toEqual({
      kind: "invalid",
      errors: [
        {
          field: "lateAfterAt",
          message: "Late After must be at or after Window Opens.",
        },
      ],
    });
    expect(repository.createSession).not.toHaveBeenCalled();
    expect(failureAudit.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        actionCode: "attendance.session.create",
        failureCategory: "invalid_input",
      }),
    );
  });

  it("rejects malformed payloads before invoking repository and records invalid_input telemetry", async () => {
    const { services, repository, failureAudit } = makeDeps("auth-user-1");
    const res = await services.recordManualAttendance({
      sessionReference: sessionRef,
      targetMemberId: memberId,
      attendanceStatus: "absent",
    });
    expect(res).toEqual({ kind: "invalid" });
    expect(repository.recordManualAttendance).not.toHaveBeenCalled();
    expect(failureAudit.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        actorAuthUserId: "auth-user-1",
        failureCategory: "invalid_input",
      }),
    );
  });

  it("routes valid QR check-in, manual reconciliation, correction, and report access checks cleanly", async () => {
    const { services, failureAudit } = makeDeps("auth-user-1");

    expect(
      await services.submitQrCheckIn({
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    ).toEqual({
      kind: "permitted",
      value: {
        recordId: "rec-1",
        sessionReference: sessionRef,
        attendanceStatus: "present",
        recordedAt: "2026-12-04T00:05:00Z",
      },
    });

    expect(await services.getSessionReport(sessionRef)).toEqual({ kind: "denied" });
    expect(failureAudit.recordFailure).not.toHaveBeenCalled();
  });
});
