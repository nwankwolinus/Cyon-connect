// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MemberAvailableAttendanceSession } from "@/modules/attendance/application/ports";
import { MemberAttendancePortal } from "@/modules/attendance/presentation/member-attendance-portal";

const sessionReference = "3f1937e0-5f82-44d9-b919-7189649763b2";
const activeSession: MemberAvailableAttendanceSession = {
  sessionReference,
  meetingTitle: "Test Parish Meeting",
  meetingCategory: "monthly_general_meeting",
  scheduledStartsAt: "2026-12-13T14:00:00.000Z",
  windowOpensAt: "2026-12-13T13:45:00.000Z",
  lateAfterAt: "2026-12-13T14:15:00.000Z",
  windowClosesAt: "2026-12-13T16:15:00.000Z",
  checkInAvailable: true,
  locationVerificationRequired: true,
};
const capabilities = {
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

function enterManualQrAndSubmit() {
  fireEvent.change(screen.getByLabelText("Session Reference (UUID)"), {
    target: { value: sessionReference },
  });
  fireEvent.change(screen.getByLabelText("Session QR Token"), {
    target: { value: "0123456789abcdef0123456789abcdef" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Submit Check-In" }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("member attendance location-required session flow", () => {
  it("does not request GPS or send a QR request, and explains the executive manual fallback", async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    render(
      React.createElement(MemberAttendancePortal, {
        capabilities,
        initialHistory: [],
        initialAvailableSessions: [activeSession],
      }),
    );

    expect(
      screen.getByText(/QR check-in disabled; executive manual attendance required/i),
    ).toBeTruthy();
    enterManualQrAndSubmit();

    expect(
      await screen.findByText(
        /trusted location attestation is unavailable.*record your attendance manually/i,
      ),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("submits non-location-required check-in without location evidence", async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ attendanceStatus: "present" }), {
          status: 201,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(
      React.createElement(MemberAttendancePortal, {
        capabilities,
        initialHistory: [],
        initialAvailableSessions: [{ ...activeSession, locationVerificationRequired: false }],
      }),
    );

    enterManualQrAndSubmit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      sessionReference,
      token: "0123456789abcdef0123456789abcdef",
    });
  });
});
