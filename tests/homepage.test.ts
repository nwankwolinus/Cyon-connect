import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMyCapabilities: vi.fn(),
}));

vi.mock("@/modules/attendance/composition", () => ({
  createAttendanceServiceRoot: () => ({
    getMyCapabilities: mocks.getMyCapabilities,
  }),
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
  usePathname: () => "/",
}));

import HomePage from "@/app/page";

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

describe("public homepage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("presents community, announcements, activities, and the main platform navigation", async () => {
    mocks.getMyCapabilities.mockResolvedValue({
      kind: "permitted",
      value: memberCapabilities,
    });
    const markup = renderToStaticMarkup(await HomePage());

    expect(markup).toContain("CYON Connect");
    expect(markup).toContain("SS Joachim and Anne Parish, Ijegun");
    expect(markup).toContain("Community feed");
    expect(markup).toContain("Parish announcements");
    expect(markup).toContain("Activities &amp; attendance");
    expect(markup).toContain('aria-label="Main navigation"');
    expect(markup).toContain('href="/#community"');
    expect(markup).toContain('href="/#activities"');
    expect(markup).toContain('href="/attendance"');
    expect(markup).toContain('href="/"');
    expect(markup).toContain("Profile");
    expect(markup).not.toContain("Attendance Management");
  });

  it("shows attendance management only when effective executive capabilities permit it", async () => {
    mocks.getMyCapabilities.mockResolvedValue({
      kind: "permitted",
      value: { ...memberCapabilities, canReadSession: true },
    });
    const authorized = renderToStaticMarkup(await HomePage());
    expect(authorized).toContain('href="/attendance/manage"');
    expect(authorized).toContain("Attendance Management");

    mocks.getMyCapabilities.mockResolvedValue({
      kind: "permitted",
      value: memberCapabilities,
    });
    const member = renderToStaticMarkup(await HomePage());
    expect(member).not.toContain("Attendance Management");
    expect(member).not.toContain('href="/attendance/manage"');
  });
});
