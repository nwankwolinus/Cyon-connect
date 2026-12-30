import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberAttendancePortal } from "@/modules/attendance/presentation/member-attendance-portal";
import { ExecutiveAttendanceWorkspace } from "@/modules/attendance/presentation/executive-attendance-workspace";
import { SessionReportAndMarkingPanel } from "@/modules/attendance/presentation/session-report-panel";

describe("attendance presentation components", () => {
  it("renders member QR check-in and derived-absence history without exposing executive workspace links to ordinary members", () => {
    const html = renderToStaticMarkup(
      React.createElement(MemberAttendancePortal, {
        capabilities: {
          accountType: "member",
          memberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
          canMemberAttend: true,
          canCreateSession: false,
          canReadSession: false,
          canManageQr: false,
          canManualMark: false,
          canCorrectRecord: false,
          canReadReport: false,
        },
        initialHistory: [
          {
            sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
            meetingTitle: "November General Meeting",
            meetingCategory: "monthly_general_meeting",
            meetingReference: "MGM-2026-11",
            scheduledStartsAt: "2026-11-08T14:00:00Z",
            scheduledEndsAt: "2026-11-08T16:00:00Z",
            sessionStatus: "closed",
            windowOpensAt: "2026-11-08T13:45:00Z",
            lateAfterAt: "2026-11-08T14:15:00Z",
            windowClosesAt: "2026-11-08T15:30:00Z",
            effectiveStatus: "absent",
            isDerivedAbsent: true,
            sourceKind: null,
            recordedAt: null,
            reason: null,
          },
        ],
      }),
    );
    expect(html).toContain("QR Session Check-In");
    expect(html).toContain("Start camera");
    expect(html).toContain("Manual check-in fallback");
    expect(html).toContain("November General Meeting");
    expect(html).toContain("absent (derived)");
    expect(html).not.toContain("Executive Attendance Workspace");
  });

  it("renders executive attendance workspace and session report panels according to capabilities", () => {
    const caps = {
      accountType: "member" as const,
      memberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
      canMemberAttend: true,
      canCreateSession: true,
      canReadSession: true,
      canManageQr: true,
      canManualMark: true,
      canCorrectRecord: true,
      canReadReport: true,
    };

    const workspaceHtml = renderToStaticMarkup(
      React.createElement(ExecutiveAttendanceWorkspace, {
        capabilities: caps,
        initialSessions: [
          {
            sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
            meetingTitle: "December Meeting",
            meetingCategory: "monthly_general_meeting",
            meetingReference: "MGM-2026-12",
            scheduledStartsAt: "2026-12-13T14:00:00Z",
            scheduledEndsAt: "2026-12-13T16:00:00Z",
            status: "open",
            windowOpensAt: "2026-12-13T13:45:00Z",
            lateAfterAt: "2026-12-13T14:15:00Z",
            windowClosesAt: "2026-12-13T15:30:00Z",
            paperFallbackEnabled: false,
            createdAt: "2026-12-13T13:00:00Z",
            presentCount: 12,
            lateCount: 2,
            excusedCount: 1,
            derivedAbsentCount: 0,
          },
        ],
      }),
    );
    expect(workspaceHtml).toContain("Create Attendance Session");
    expect(workspaceHtml).toContain("Issue QR");
    expect(workspaceHtml).toContain("December Meeting");

    const reportHtml = renderToStaticMarkup(
      React.createElement(SessionReportAndMarkingPanel, {
        capabilities: caps,
        initialReport: {
          sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
          meetingTitle: "December Meeting",
          meetingCategory: "monthly_general_meeting",
          meetingReference: "MGM-2026-12",
          sessionStatus: "closed",
          windowOpensAt: "2026-12-13T13:45:00Z",
          lateAfterAt: "2026-12-13T14:15:00Z",
          windowClosesAt: "2026-12-13T15:30:00Z",
          closedAt: "2026-12-13T15:30:00Z",
          paperFallbackEnabled: true,
          paperFallbackNote: "Paper register kept",
          entries: [
            {
              memberId: "11111111-1111-4111-8111-111111111111",
              membershipStatus: "active",
              effectiveStatus: "absent",
              isDerivedAbsent: true,
              sourceKind: null,
              recordedAt: null,
              recordedByAuthUserId: null,
              reason: null,
              evidenceReference: null,
            },
          ],
        },
        initialHistory: [],
      }),
    );
    expect(reportHtml).toContain("Session Roster Report");
    expect(reportHtml).toContain("absent (derived)");
  });
});
