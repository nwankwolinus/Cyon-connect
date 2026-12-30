import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  services: {
    getMyCapabilities: vi.fn(),
    listMyAttendanceHistory: vi.fn(),
    listMyAvailableAttendanceSessions: vi.fn(),
    listParishSessions: vi.fn(),
    getSessionReport: vi.fn(),
    getRecordHistory: vi.fn(),
  },
}));

vi.mock("@/modules/attendance/composition", () => ({
  createAttendanceServiceRoot: () => mocks.services,
  hasExecutiveAttendanceAccess: (capabilities: {
    canCreateSession: boolean;
    canReadSession: boolean;
    canManageQr: boolean;
    canManualMark: boolean;
    canCorrectRecord: boolean;
    canReadReport: boolean;
  }) =>
    capabilities.canCreateSession ||
    capabilities.canReadSession ||
    capabilities.canManageQr ||
    capabilities.canManualMark ||
    capabilities.canCorrectRecord ||
    capabilities.canReadReport,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/attendance",
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

import AttendancePage from "@/app/attendance/page";
import AttendanceScanPage from "@/app/attendance/scan/page";
import ExecutiveAttendanceManagePage from "@/app/attendance/manage/page";
import ExecutiveAttendanceSessionDetailPage from "@/app/attendance/manage/[reference]/page";

const sessionReference = "3f1937e0-5f82-44d9-b919-7189649763b2";
const memberCapabilities = {
  accountType: "member" as const,
  memberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
  canMemberAttend: true,
  canCreateSession: false,
  canReadSession: false,
  canManageQr: false,
  canManualMark: false,
  canCorrectRecord: false,
  canReadReport: false,
};
const executiveCapabilities = {
  ...memberCapabilities,
  canMemberAttend: false,
  canCreateSession: true,
  canReadSession: true,
  canManageQr: true,
  canManualMark: true,
  canCorrectRecord: true,
  canReadReport: true,
};

describe("attendance App Router pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated attendance portal callers to sign-in", async () => {
    mocks.services.getMyCapabilities.mockResolvedValueOnce({ kind: "unauthenticated" });
    await expect(AttendancePage()).rejects.toThrow("redirect:/applicant/sign-in");
  });

  it("renders the member portal and preserves the scan page for authenticated members", async () => {
    mocks.services.getMyCapabilities.mockResolvedValue({
      kind: "permitted",
      value: memberCapabilities,
    });
    mocks.services.listMyAttendanceHistory.mockResolvedValue({ kind: "permitted", value: [] });
    mocks.services.listMyAvailableAttendanceSessions.mockResolvedValue({
      kind: "permitted",
      value: [],
    });

    const portal = renderToStaticMarkup(await AttendancePage());
    expect(portal).toContain("Member Attendance");
    expect(portal).toContain('href="/attendance"');
    expect(portal).not.toContain('href="/attendance/manage"');

    const scan = renderToStaticMarkup(await AttendanceScanPage());
    expect(scan).toContain("Preparing secure attendance check-in");
  });

  it("renders executive management only when any executive attendance permission exists", async () => {
    mocks.services.getMyCapabilities.mockResolvedValueOnce({
      kind: "permitted",
      value: executiveCapabilities,
    });
    mocks.services.listParishSessions.mockResolvedValueOnce({ kind: "permitted", value: [] });
    const html = renderToStaticMarkup(await ExecutiveAttendanceManagePage());
    expect(html).toContain("Parish Attendance Management");
    expect(html).toContain('href="/attendance/manage"');
    expect(html).toContain("Attendance Management");

    mocks.services.getMyCapabilities.mockResolvedValueOnce({
      kind: "permitted",
      value: memberCapabilities,
    });
    const denied = renderToStaticMarkup(await ExecutiveAttendanceManagePage());
    expect(denied).toContain("Attendance management denied");
    expect(denied).not.toContain('href="/attendance/manage"');
  });

  it("renders session detail reports and handles unavailable reports", async () => {
    mocks.services.getMyCapabilities.mockResolvedValue({
      kind: "permitted",
      value: executiveCapabilities,
    });
    mocks.services.getSessionReport.mockResolvedValueOnce({
      kind: "permitted",
      value: {
        sessionReference,
        meetingTitle: "December Meeting",
        meetingCategory: "monthly_general_meeting",
        meetingReference: null,
        sessionStatus: "closed",
        windowOpensAt: "2026-12-04T00:00:00Z",
        lateAfterAt: "2026-12-04T00:15:00Z",
        windowClosesAt: "2026-12-04T01:00:00Z",
        closedAt: "2026-12-04T01:00:00Z",
        paperFallbackEnabled: false,
        paperFallbackNote: null,
        entries: [],
      },
    });
    mocks.services.getRecordHistory.mockResolvedValueOnce({ kind: "permitted", value: [] });
    const detail = renderToStaticMarkup(
      await ExecutiveAttendanceSessionDetailPage({
        params: Promise.resolve({ reference: sessionReference }),
      }),
    );
    expect(detail).toContain("December Meeting");

    mocks.services.getSessionReport.mockResolvedValueOnce({ kind: "session_unavailable" });
    const unavailable = renderToStaticMarkup(
      await ExecutiveAttendanceSessionDetailPage({
        params: Promise.resolve({ reference: sessionReference }),
      }),
    );
    expect(unavailable).toContain("Session report unavailable");
  });
});
