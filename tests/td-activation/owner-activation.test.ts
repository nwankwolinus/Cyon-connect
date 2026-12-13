import { describe, expect, it } from "vitest";
import {
  isVerifiedActivationResult,
  ownerActivationAccess,
  projectRefFromSupabaseUrl,
  TD_OWNER_AUTH_UID,
  TD_PARISH_ID,
  TD_PERMISSION_CEILING,
  TD_PROJECT_REF,
  TD_TARGET_EMAIL,
} from "@/modules/td-activation/application/owner-activation";
import { TD_BOOTSTRAP_EMAIL } from "@/scripts/security/technical-director-bootstrap-manifest";
import { evaluateOwnerIdentityDiagnostic } from "@/modules/td-activation/application/owner-identity-diagnostic";

const identity = {
  id: TD_OWNER_AUTH_UID,
  email: TD_TARGET_EMAIL,
  emailConfirmedAt: "2026-12-01T00:00:00.000Z",
  bannedUntil: null,
};

describe("owner-authorised Technical Admin activation policy", () => {
  it("uses the single owner-confirmed email for the fixed Auth UID", () => {
    expect(TD_TARGET_EMAIL).toBe("nwankwolinus9@gmail.com");
    expect(TD_BOOTSTRAP_EMAIL).toBe(TD_TARGET_EMAIL);
  });

  it("allows only the designated, confirmed owner in the exact development project", () => {
    expect(
      ownerActivationAccess({
        appEnvironment: "development",
        projectRef: TD_PROJECT_REF,
        identity,
      }),
    ).toBe("permitted");
  });

  it.each([
    [{ ...identity, id: "another-auth-uid" }, "denied"],
    [{ ...identity, email: "other@example.invalid" }, "denied"],
    [{ ...identity, email: "nwankwolin9@gmail.com" }, "denied"],
    [{ ...identity, emailConfirmedAt: null }, "denied"],
    [{ ...identity, emailConfirmedAt: undefined }, "denied"],
    [{ ...identity, emailConfirmedAt: "" }, "denied"],
    [{ ...identity, emailConfirmedAt: "   " }, "denied"],
    [{ ...identity, bannedUntil: "2026-12-02T00:00:00.000Z" }, "denied"],
    [{ ...identity, bannedUntil: "not-a-date" }, "denied"],
  ] as const)("rejects an ineligible identity", (candidate, expected) => {
    expect(
      ownerActivationAccess({
        appEnvironment: "development",
        projectRef: TD_PROJECT_REF,
        identity: candidate,
        now: new Date("2026-12-01T12:00:00.000Z"),
      }),
    ).toBe(expected);
  });

  it.each([null, undefined, "", "   ", "2026-12-01T00:00:00.000Z"] as const)(
    "applies the diagnostic and activation confirmation rule consistently for %s",
    (emailConfirmedAt) => {
      const diagnostic = evaluateOwnerIdentityDiagnostic({
        authenticatedUid: TD_OWNER_AUTH_UID,
        authenticatedEmail: TD_TARGET_EMAIL,
        emailConfirmedAt,
        bannedUntil: null,
        supabaseUrl: `https://${TD_PROJECT_REF}.supabase.co`,
        appEnvironment: "development",
      });
      const activation = ownerActivationAccess({
        appEnvironment: "development",
        projectRef: TD_PROJECT_REF,
        identity: { ...identity, emailConfirmedAt },
      });

      expect(diagnostic.email_confirmed).toBe(activation === "permitted");
      expect(diagnostic.email_confirmed).toBe(
        typeof emailConfirmedAt === "string" && emailConfirmedAt.trim().length > 0,
      );
    },
  );

  it("fails closed for the wrong project or deployment environment", () => {
    expect(
      ownerActivationAccess({ appEnvironment: "production", projectRef: TD_PROJECT_REF, identity }),
    ).toBe("disabled");
    expect(
      ownerActivationAccess({
        appEnvironment: "development",
        projectRef: "wrong-project",
        identity,
      }),
    ).toBe("disabled");
    expect(
      ownerActivationAccess({
        appEnvironment: "development",
        projectRef: TD_PROJECT_REF,
        identity: null,
      }),
    ).toBe("unauthenticated");
  });

  it("derives a project reference only from a valid hosted Supabase URL", () => {
    expect(projectRefFromSupabaseUrl(`https://${TD_PROJECT_REF}.supabase.co`)).toBe(TD_PROJECT_REF);
    expect(projectRefFromSupabaseUrl("http://localhost:54321")).toBeNull();
    expect(projectRefFromSupabaseUrl("https://wrong.example.invalid")).toBeNull();
    expect(projectRefFromSupabaseUrl("https://evil@crfcglxcsnmeovnipnko.supabase.co")).toBeNull();
  });

  it("accepts read-back only for the active non-member Technical Admin with the exact approved grants", () => {
    const expected = [...TD_PERMISSION_CEILING].sort();
    const valid = {
      accountId: "account-id",
      appointmentId: "appointment-id",
      authIdentityConfirmed: true,
      accountType: "non_member_executive",
      accountStatus: "active",
      memberId: null,
      scopeId: TD_PARISH_ID,
      positionCode: "technical_director",
      bootstrapConsumed: true,
      provisioningHistoryPresent: true,
      activationHistoryPresent: true,
      authorityHistoryPresent: true,
      ownerAuditPresent: true,
      permissionCodes: expected,
      idempotent: false,
    };
    expect(isVerifiedActivationResult(valid)).toBe(true);
    expect(
      isVerifiedActivationResult({ ...valid, permissionCodes: [...expected, "platform.admin"] }),
    ).toBe(false);
    expect(isVerifiedActivationResult({ ...valid, memberId: "member-id" })).toBe(false);
    expect(isVerifiedActivationResult({ ...valid, scopeId: "wrong-parish" })).toBe(false);
  });
});
