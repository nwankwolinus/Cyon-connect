import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TD_OWNER_AUTH_UID,
  TD_PERMISSION_CEILING,
  TD_PROJECT_REF,
  TD_TARGET_EMAIL,
} from "@/modules/td-activation/application/owner-activation";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  getSupabaseUrl: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("@/infrastructure/config/public", () => ({ getSupabaseUrl: mocks.getSupabaseUrl }));

import { activateTechnicalDirectorAsOwner } from "@/modules/td-activation/infrastructure/supabase-owner-activation";

const accountId = "00000000-0000-4000-8000-000000000001";
const appointmentId = "00000000-0000-4000-8000-000000000002";
const permissionCodes = [...TD_PERMISSION_CEILING].sort();
const identity = {
  id: TD_OWNER_AUTH_UID,
  email: TD_TARGET_EMAIL,
  email_confirmed_at: "2026-12-01T00:00:00.000Z",
};
const verification = {
  owner_auth_user_id: TD_OWNER_AUTH_UID,
  target_auth_user_id: TD_OWNER_AUTH_UID,
  target_email: TD_TARGET_EMAIL,
  auth_identity_confirmed: true,
  project_ref: TD_PROJECT_REF,
  account_id: accountId,
  account_type: "non_member_executive",
  account_status: "active",
  member_id: null,
  appointment_id: appointmentId,
  position_code: "technical_director",
  scope_id: "3f1937e0-5f82-44d9-b919-7189649763b2",
  permission_codes: permissionCodes,
  bootstrap_consumed: true,
  provisioning_history_present: true,
  activation_history_present: true,
  authority_history_present: true,
  owner_audit_present: true,
};

beforeEach(() => {
  process.env.APP_ENV = "development";
  mocks.getSupabaseUrl.mockReturnValue(`https://${TD_PROJECT_REF}.supabase.co`);
  mocks.getUser.mockResolvedValue({ data: { user: identity }, error: null });
  mocks.rpc.mockImplementation(async (name: string) =>
    name === "activate_initial_technical_director_as_owner"
      ? {
          data: [
            {
              account_id: accountId,
              appointment_id: appointmentId,
              account_type: "non_member_executive",
              account_status: "active",
              member_id: null,
              scope_id: "3f1937e0-5f82-44d9-b919-7189649763b2",
              permission_codes: permissionCodes,
              idempotent: false,
            },
          ],
          error: null,
        }
      : { data: [verification], error: null },
  );
});

afterEach(() => {
  delete process.env.APP_ENV;
  vi.clearAllMocks();
});

describe("server-side designated owner activation adapter", () => {
  it("verifies owner identity, calls only the dedicated RPCs and verifies exact read-back", async () => {
    const result = await activateTechnicalDirectorAsOwner("00000000-0000-4000-8000-000000000003");
    expect(result).toEqual({
      kind: "verified",
      accountId,
      appointmentId,
      permissionCodes,
      idempotent: false,
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "activate_initial_technical_director_as_owner", {
      p_owner_auth_user_id: TD_OWNER_AUTH_UID,
      p_project_ref: TD_PROJECT_REF,
      p_operation_id: "00000000-0000-4000-8000-000000000003",
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(
      2,
      "verify_initial_technical_director_owner_activation",
      {
        p_owner_auth_user_id: TD_OWNER_AUTH_UID,
        p_project_ref: TD_PROJECT_REF,
      },
    );
  });

  it.each([
    { ...identity, id: "another-user" },
    { ...identity, email: "wrong@example.invalid" },
    { ...identity, email_confirmed_at: undefined },
    { ...identity, banned_until: "2099-01-01T00:00:00Z" },
  ])("rejects a non-designated, unconfirmed or blocked caller", async (user) => {
    mocks.getUser.mockResolvedValue({ data: { user }, error: null });
    expect(
      await activateTechnicalDirectorAsOwner("00000000-0000-4000-8000-000000000003"),
    ).toMatchObject({ kind: "denied" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects a wrong project before any service-role RPC", async () => {
    mocks.getSupabaseUrl.mockReturnValue("https://anotherproject123456.supabase.co");
    expect(await activateTechnicalDirectorAsOwner("00000000-0000-4000-8000-000000000003")).toEqual({
      kind: "disabled",
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not return success when the verification read-back has an extra permission", async () => {
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "activate_initial_technical_director_as_owner"
        ? { data: [{ account_id: accountId, appointment_id: appointmentId }], error: null }
        : {
            data: [{ ...verification, permission_codes: [...permissionCodes, "platform.admin"] }],
            error: null,
          },
    );
    expect(await activateTechnicalDirectorAsOwner("00000000-0000-4000-8000-000000000003")).toEqual({
      kind: "unavailable",
    });
  });
});
