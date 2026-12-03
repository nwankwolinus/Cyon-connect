import { describe, expect, it, vi } from "vitest";
import {
  TD_OWNER_AUTH_UID,
  TD_TARGET_EMAIL,
} from "@/modules/td-activation/application/owner-activation";

const mocks = vi.hoisted(() => ({ diagnose: vi.fn() }));
vi.mock("@/modules/td-activation/composition", () => ({
  diagnoseTechnicalDirectorOwnerIdentity: mocks.diagnose,
}));

import { GET } from "@/app/api/technical-director/activation/diagnostic/route";

describe("GET /api/technical-director/activation/diagnostic", () => {
  it("returns only diagnostic booleans and a generic status with no identity values", async () => {
    mocks.diagnose.mockResolvedValue({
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

    const response = await GET();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({
      authenticated_uid_matches: true,
      authenticated_email_matches: true,
      email_confirmed: true,
      account_not_banned: true,
      project_ref_matches: true,
      app_env_is_development: true,
      diagnostic_status: "checks_passed",
    });
    expect(JSON.stringify(body)).not.toContain(TD_OWNER_AUTH_UID);
    expect(JSON.stringify(body)).not.toContain(TD_TARGET_EMAIL);
  });

  it.each([
    [{ kind: "unauthenticated" }, 401],
    [{ kind: "disabled" }, 404],
    [{ kind: "unavailable" }, 503],
  ] as const)(
    "returns only a generic status for a non-diagnostic outcome",
    async (outcome, status) => {
      mocks.diagnose.mockResolvedValue(outcome);
      const response = await GET();
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ diagnostic_status: "unavailable" });
    },
  );
});
