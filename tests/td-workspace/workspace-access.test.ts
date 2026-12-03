import { describe, expect, it } from "vitest";
import {
  describeTechnicalDirectorPermissions,
  postLoginDestination,
  type TechnicalDirectorWorkspaceContext,
} from "@/modules/td-workspace/application/workspace-access";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";

const sampleContext: TechnicalDirectorWorkspaceContext = {
  userEmail: "td@example.test",
  accountType: "non_member_executive",
  accountStatus: "active",
  appointmentReference: "approved-reference",
  assignedAt: "2026-12-01T00:00:00.000Z",
  parishName: "SS Joachim and Anne Catholic Church, Ijegun",
  permissionCodes: [...TD_PERMISSION_CEILING],
};

describe("post-login workspace routing", () => {
  it("directs a verified active Technical Director to the TD workspace", () => {
    expect(
      postLoginDestination({
        kind: "permitted",
        context: sampleContext,
      }),
    ).toBe("/technical-director");
  });

  it("preserves applicant/member/executive fallback routing when no active TD appointment exists", () => {
    expect(postLoginDestination({ kind: "not_technical_director" })).toBe("/applicant");
  });

  it("sends unauthenticated users to sign in and leaves verification failures retryable", () => {
    expect(postLoginDestination({ kind: "unauthenticated" })).toBe("/applicant/sign-in");
    expect(postLoginDestination({ kind: "unavailable" })).toBeNull();
  });
});

describe("Technical Director capability projection", () => {
  it("describes only the actually granted permissions within the approved eight-permission ceiling", () => {
    const full = describeTechnicalDirectorPermissions(TD_PERMISSION_CEILING);
    expect(full).toHaveLength(8);
    expect(full.map((item) => item.code)).toEqual([...TD_PERMISSION_CEILING]);

    const subset = describeTechnicalDirectorPermissions([
      "executive.role.assign",
      "membership_review_security_audit.read",
    ]);
    expect(subset.map((item) => item.code)).toEqual([
      "executive.role.assign",
      "membership_review_security_audit.read",
    ]);

    expect(describeTechnicalDirectorPermissions([])).toEqual([]);
  });
});
