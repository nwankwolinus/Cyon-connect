import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hasTrustedAppOrigin: vi.fn(() => true),
  services: {
    getMyCapabilities: vi.fn(),
    createSession: vi.fn(),
    transitionSessionStatus: vi.fn(),
    issueQrToken: vi.fn(),
    revokeQrTokens: vi.fn(),
    submitQrCheckIn: vi.fn(),
    recordManualAttendance: vi.fn(),
    correctAttendanceRecord: vi.fn(),
    listMyAttendanceHistory: vi.fn(),
    listParishSessions: vi.fn(),
    getSessionReport: vi.fn(),
    getRecordHistory: vi.fn(),
  },
}));

vi.mock("@/infrastructure/config/public", () => ({
  hasTrustedAppOrigin: mocks.hasTrustedAppOrigin,
}));

vi.mock("@/modules/attendance/composition", () => ({
  createAttendanceServiceRoot: () => mocks.services,
}));

import { GET as getSessions, POST as postSessions } from "@/app/api/attendance/sessions/route";
import { POST as postQrCheckIn } from "@/app/api/attendance/qr-check-in/route";
import { POST as postManualMark, PATCH as patchCorrection } from "@/app/api/attendance/sessions/[reference]/marks/route";
import { GET as getMyHistory } from "@/app/api/attendance/my-history/route";

const sessionRef = "3f1937e0-5f82-44d9-b919-7189649763b2";
const memberId = "5cb21e18-b2db-4729-a981-d080b52f936c";

function postReq(url: string, body: unknown, method = "POST") {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("attendance API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasTrustedAppOrigin.mockReturnValue(true);
  });

  it("blocks untrusted cross-origin mutations with 403 and no-store headers", async () => {
    mocks.hasTrustedAppOrigin.mockReturnValue(false);
    const res = await postQrCheckIn(
      postReq("http://localhost:3000/api/attendance/qr-check-in", {
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(mocks.services.submitQrCheckIn).not.toHaveBeenCalled();
  });

  it("maps unauthenticated, invalid/expired QR, conflict, and permitted check-ins properly", async () => {
    mocks.services.submitQrCheckIn.mockResolvedValueOnce({ kind: "unauthenticated" });
    const unauth = await postQrCheckIn(
      postReq("http://localhost:3000/api/attendance/qr-check-in", {
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    );
    expect(unauth.status).toBe(401);

    mocks.services.submitQrCheckIn.mockResolvedValueOnce({ kind: "qr_invalid_or_expired" });
    const expired = await postQrCheckIn(
      postReq("http://localhost:3000/api/attendance/qr-check-in", {
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    );
    expect(expired.status).toBe(422);

    mocks.services.submitQrCheckIn.mockResolvedValueOnce({ kind: "conflict" });
    const dup = await postQrCheckIn(
      postReq("http://localhost:3000/api/attendance/qr-check-in", {
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    );
    expect(dup.status).toBe(409);

    mocks.services.submitQrCheckIn.mockResolvedValueOnce({
      kind: "permitted",
      value: {
        recordId: "rec-1",
        sessionReference: sessionRef,
        attendanceStatus: "present",
        recordedAt: "2026-12-04T02:00:00Z",
      },
    });
    const ok = await postQrCheckIn(
      postReq("http://localhost:3000/api/attendance/qr-check-in", {
        sessionReference: sessionRef,
        token: "0123456789abcdef0123456789abcdef",
      }),
    );
    expect(ok.status).toBe(201);
  });

  it("routes session creation, manual mark, correction, and history queries cleanly", async () => {
    mocks.services.listParishSessions.mockResolvedValueOnce({ kind: "permitted", value: [] });
    const listRes = await getSessions(new Request("http://localhost:3000/api/attendance/sessions?limit=25"));
    expect(listRes.status).toBe(200);

    mocks.services.createSession.mockResolvedValueOnce({
      kind: "permitted",
      value: { sessionReference: sessionRef, status: "draft", createdAt: "2026-12-04T00:00:00Z" },
    });
    const createRes = await postSessions(postReq("http://localhost:3000/api/attendance/sessions", {}));
    expect(createRes.status).toBe(201);

    mocks.services.recordManualAttendance.mockResolvedValueOnce({
      kind: "permitted",
      value: {
        recordId: "rec-2",
        sessionReference: sessionRef,
        memberId,
        attendanceStatus: "excused",
        sourceKind: "manual_executive",
        recordedAt: "2026-12-04T00:10:00Z",
      },
    });
    const manualRes = await postManualMark(
      postReq(`http://localhost:3000/api/attendance/sessions/${sessionRef}/marks`, {
        targetMemberId: memberId,
        attendanceStatus: "excused",
        reason: "Hospital duty",
      }),
      { params: Promise.resolve({ reference: sessionRef }) },
    );
    expect(manualRes.status).toBe(201);

    mocks.services.correctAttendanceRecord.mockResolvedValueOnce({
      kind: "permitted",
      value: {
        recordId: "rec-2",
        sessionReference: sessionRef,
        memberId,
        previousStatus: "excused",
        resultingStatus: "present",
        updatedAt: "2026-12-04T00:15:00Z",
      },
    });
    const corrRes = await patchCorrection(
      postReq(
        `http://localhost:3000/api/attendance/sessions/${sessionRef}/marks`,
        {
          targetMemberId: memberId,
          newStatus: "present",
          reason: "Arrived later",
        },
        "PATCH",
      ),
      { params: Promise.resolve({ reference: sessionRef }) },
    );
    expect(corrRes.status).toBe(200);

    mocks.services.listMyAttendanceHistory.mockResolvedValueOnce({ kind: "permitted", value: [] });
    const histRes = await getMyHistory(new Request("http://localhost:3000/api/attendance/my-history?limit=10"));
    expect(histRes.status).toBe(200);
  });
});
