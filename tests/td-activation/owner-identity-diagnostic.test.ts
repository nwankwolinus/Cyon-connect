import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TD_OWNER_AUTH_UID,
  TD_PROJECT_REF,
  TD_TARGET_EMAIL,
} from "@/modules/td-activation/application/owner-activation";

const mocks = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { getUser: mocks.getUser } }),
}));

import { diagnoseOwnerIdentity } from "@/modules/td-activation/infrastructure/supabase-owner-identity-diagnostic";
import { evaluateOwnerIdentityDiagnostic } from "@/modules/td-activation/application/owner-identity-diagnostic";

const now = new Date("2026-12-02T12:00:00.000Z");
const goodInput = {
  authenticatedUid: TD_OWNER_AUTH_UID,
  authenticatedEmail: TD_TARGET_EMAIL,
  emailConfirmedAt: "2026-12-01T00:00:00.000Z",
  bannedUntil: null,
  supabaseUrl: `https://${TD_PROJECT_REF}.supabase.co`,
  appEnvironment: "development",
  now,
};

beforeEach(() => {
  process.env.APP_ENV = "development";
  process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${TD_PROJECT_REF}.supabase.co`;
  mocks.getUser.mockResolvedValue({
    data: {
      user: {
        id: TD_OWNER_AUTH_UID,
        email: TD_TARGET_EMAIL,
        email_confirmed_at: "2026-12-01T00:00:00.000Z",
        banned_until: null,
      },
    },
    error: null,
  });
});

afterEach(() => {
  delete process.env.APP_ENV;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  vi.clearAllMocks();
});

describe("temporary TD owner identity diagnostic", () => {
  it("returns only independent Boolean checks and a generic status for the authenticated session", async () => {
    const outcome = await diagnoseOwnerIdentity();
    expect(outcome).toEqual({
      kind: "diagnostic",
      result: {
        authenticated_uid_matches: true,
        authenticated_email_matches: true,
        email_confirmed: true,
        account_not_banned: true,
        project_ref_matches: true,
        app_env_is_development: true,
        diagnostic_status: "checks_passed",
      },
    });
    expect(JSON.stringify(outcome)).not.toContain(TD_OWNER_AUTH_UID);
    expect(JSON.stringify(outcome)).not.toContain(TD_TARGET_EMAIL);
  });

  it.each([
    [{ authenticatedUid: "different-uid" }, "authenticated_uid_matches"],
    [{ authenticatedEmail: "different@example.invalid" }, "authenticated_email_matches"],
    [{ emailConfirmedAt: null }, "email_confirmed"],
    [{ emailConfirmedAt: undefined }, "email_confirmed"],
    [{ emailConfirmedAt: "" }, "email_confirmed"],
    [{ emailConfirmedAt: "   " }, "email_confirmed"],
    [{ bannedUntil: "2099-01-01T00:00:00.000Z" }, "account_not_banned"],
    [{ bannedUntil: "not-a-date" }, "account_not_banned"],
    [{ supabaseUrl: "https://anotherproject123456.supabase.co" }, "project_ref_matches"],
    [{ appEnvironment: "production" }, "app_env_is_development"],
  ] as const)("reports a failed identity dimension independently", (override, failedFlag) => {
    const result = evaluateOwnerIdentityDiagnostic({ ...goodInput, ...override });
    expect(result[failedFlag]).toBe(false);
    expect(result.diagnostic_status).toBe("checks_failed");
    for (const [key, value] of Object.entries(result)) {
      if (key !== "diagnostic_status") expect(typeof value).toBe("boolean");
    }
  });

  it("does not expose checks to unauthenticated users or outside development", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: "ignored" } });
    expect(await diagnoseOwnerIdentity()).toEqual({ kind: "unauthenticated" });

    mocks.getUser.mockClear();
    process.env.APP_ENV = "production";
    vi.stubEnv("NODE_ENV", "production");
    expect(await diagnoseOwnerIdentity()).toEqual({ kind: "disabled" });
    expect(mocks.getUser).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
