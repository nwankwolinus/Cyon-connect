import { describe, expect, it, vi } from "vitest";
import { createSupabaseAttendanceRepository } from "@/modules/attendance/infrastructure/supabase-attendance-repository";

const sessionRef = "3f1937e0-5f82-44d9-b919-7189649763b2";
const memberId = "5cb21e18-b2db-4729-a981-d080b52f936c";

function mockClient(rpcImpl: (fn: string, args?: Record<string, unknown>) => unknown) {
  const rpc = vi.fn(async (fn: string, args?: Record<string, unknown>) => rpcImpl(fn, args));
  const getClient = vi.fn(async () => ({ rpc }) as never);
  return { getClient, rpc };
}

describe("Supabase attendance repository adapter", () => {
  it("maps SQL errors cleanly without leaking internal database details", async () => {
    const { getClient } = mockClient(() => ({
      data: null,
      error: { code: "40001", message: "attendance_qr_token_expired_or_revoked" },
    }));
    const repo = createSupabaseAttendanceRepository(getClient);
    expect(
      await repo.recordQrAttendance({
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    ).toEqual({ ok: false, errorKind: "qr_invalid_or_expired" });

    const { getClient: conflictClient } = mockClient(() => ({
      data: null,
      error: { code: "23505", message: "attendance_duplicate_record" },
    }));
    expect(
      await createSupabaseAttendanceRepository(conflictClient).recordQrAttendance({
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    ).toEqual({ ok: false, errorKind: "conflict" });

    const { getClient: deniedClient } = mockClient(() => ({
      data: null,
      error: { code: "42501", message: "attendance_parish_scope_mismatch" },
    }));
    expect(
      await createSupabaseAttendanceRepository(deniedClient).recordQrAttendance({
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    ).toEqual({ ok: false, errorKind: "scope_mismatch" });
  });

  it("parses validated QR check-in and report projections via caller RPCs", async () => {
    const { getClient, rpc } = mockClient((fn) => {
      if (fn === "record_qr_attendance") {
        return {
          data: [
            {
              record_id: "11111111-1111-4111-8111-111111111111",
              session_reference: sessionRef,
              attendance_status: "late",
              recorded_at: "2026-12-04T02:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_attendance_session_report") {
        return {
          data: [
            {
              session_reference: sessionRef,
              meeting_title: "Monthly Meeting",
              meeting_category: "monthly_general_meeting",
              meeting_reference: "MGM-1",
              session_status: "closed",
              window_opens_at: "2026-12-04T00:00:00Z",
              late_after_at: "2026-12-04T00:15:00Z",
              window_closes_at: "2026-12-04T01:00:00Z",
              closed_at: "2026-12-04T01:00:00Z",
              paper_fallback_enabled: false,
              paper_fallback_note: null,
              member_id: memberId,
              membership_status: "active",
              effective_status: "absent",
              is_derived_absent: true,
              source_kind: null,
              recorded_at: null,
              recorded_by_auth_user_id: null,
              reason: null,
              evidence_reference: null,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: { code: "42501", message: "denied" } };
    });

    const repo = createSupabaseAttendanceRepository(getClient);
    const checkIn = await repo.recordQrAttendance({
      sessionReference: sessionRef,
      token: "0123456789abcdef0123456789abcdef",
    });
    expect(checkIn).toEqual({
      ok: true,
      value: {
        recordId: "11111111-1111-4111-8111-111111111111",
        sessionReference: sessionRef,
        attendanceStatus: "late",
        recordedAt: "2026-12-04T02:00:00Z",
      },
    });
    expect(rpc).toHaveBeenCalledWith("record_qr_attendance", {
      p_session_reference: sessionRef,
      p_raw_token: "0123456789abcdef0123456789abcdef",
    });

    const report = await repo.getSessionReport(sessionRef);
    expect(report.ok).toBe(true);
    if (report.ok) {
      expect(report.value.entries).toHaveLength(1);
      expect(report.value.entries[0]!.isDerivedAbsent).toBe(true);
      expect(report.value.entries[0]!.effectiveStatus).toBe("absent");
    }
  });
});
