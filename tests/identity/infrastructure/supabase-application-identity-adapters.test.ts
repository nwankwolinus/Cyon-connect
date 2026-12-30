import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { createSupabaseApplicationIdentityReader } from "@/modules/identity/infrastructure/supabase-application-identity-reader";
import { createSupabaseExecutiveAuthorityReader } from "@/modules/identity/infrastructure/supabase-executive-authority-reader";
import { toPublicError } from "@/shared/errors/app-error";

const authUserId = "00000000-0000-4000-8000-000000000001";
const accountId = "00000000-0000-4000-8000-000000000002";
const memberId = "00000000-0000-4000-8000-000000000003";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const appointmentId = "00000000-0000-4000-8000-000000000004";

type ServerClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

function createClient(options?: {
  row?: unknown;
  queryError?: { message: string } | null;
  rpcData?: unknown;
  rpcError?: { message: string } | null;
}) {
  const maybeSingle = vi.fn().mockResolvedValue({
    data: options?.row === undefined ? activeMemberRow() : options.row,
    error: options?.queryError ?? null,
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  const rpc = vi.fn().mockResolvedValue({
    data: options?.rpcData === undefined ? null : options.rpcData,
    error: options?.rpcError ?? null,
  });
  const client = { from, rpc } as unknown as SupabaseClient;
  const getClient = async () => client as ServerClient;
  return { getClient, from, select, eq, rpc };
}

function activeMemberRow() {
  return {
    id: accountId,
    auth_user_id: authUserId,
    account_type: "member",
    member_id: memberId,
    account_status: "active",
    members: {
      id: memberId,
      membership_status: "active",
      org_unit_id: parishId,
      org_unit_type: "parish",
      org_units: { id: parishId, unit_type: "parish" },
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe("Supabase application identity reader", () => {
  it("reads active member accounts with member and parish context", async () => {
    const { getClient, from, eq } = createClient();
    const reader = createSupabaseApplicationIdentityReader(getClient);
    await expect(reader.findApplicationIdentityByAuthUserId(authUserId)).resolves.toEqual({
      kind: "found",
      account: {
        id: accountId,
        authUserId,
        accountType: "member",
        memberId,
        accountStatus: "active",
      },
      member: {
        id: memberId,
        membershipStatus: "active",
        homeParish: { id: parishId, type: "parish" },
      },
    });
    expect(from).toHaveBeenCalledWith("user_accounts");
    expect(eq).toHaveBeenCalledWith("auth_user_id", authUserId);
  });

  it("preserves pending_activation, suspended, and deactivated statuses when RLS hides member rows", async () => {
    for (const status of ["pending_activation", "suspended", "deactivated"] as const) {
      const { getClient } = createClient({
        row: { ...activeMemberRow(), account_status: status, members: null },
      });
      const reader = createSupabaseApplicationIdentityReader(getClient);
      await expect(reader.findApplicationIdentityByAuthUserId(authUserId)).resolves.toEqual({
        kind: "found",
        account: {
          id: accountId,
          authUserId,
          accountType: "member",
          memberId,
          accountStatus: status,
        },
        member: null,
      });
    }
  });

  it("resolves non_member_executive accounts with null memberId", async () => {
    const { getClient } = createClient({
      row: {
        id: accountId,
        auth_user_id: authUserId,
        account_type: "non_member_executive",
        member_id: null,
        account_status: "active",
        members: null,
      },
    });
    const reader = createSupabaseApplicationIdentityReader(getClient);
    await expect(reader.findApplicationIdentityByAuthUserId(authUserId)).resolves.toEqual({
      kind: "found",
      account: {
        id: accountId,
        authUserId,
        accountType: "non_member_executive",
        memberId: null,
        accountStatus: "active",
      },
      member: null,
    });
  });

  it("fails closed on inconsistent links and hides raw database error details", async () => {
    const badNonMember = createClient({
      row: {
        id: accountId,
        auth_user_id: authUserId,
        account_type: "non_member_executive",
        member_id: memberId,
        account_status: "active",
        members: null,
      },
    });
    await expect(
      createSupabaseApplicationIdentityReader(
        badNonMember.getClient,
      ).findApplicationIdentityByAuthUserId(authUserId),
    ).resolves.toEqual({ kind: "inconsistent_links" });

    const dbErr = createClient({ queryError: { message: "secret constraint detail" } });
    try {
      await createSupabaseApplicationIdentityReader(
        dbErr.getClient,
      ).findApplicationIdentityByAuthUserId(authUserId);
      throw new Error("expected failure");
    } catch (error) {
      expect(toPublicError(error)).toEqual({
        category: "infrastructure",
        message: "Identity context unavailable.",
      });
      expect(JSON.stringify(toPublicError(error))).not.toContain("secret constraint detail");
    }
  });
});

describe("Supabase executive authority reader", () => {
  it("resolves member-linked President authority from the caller-scoped effective-grants RPC", async () => {
    const { getClient, rpc } = createClient({
      rpcData: [
        {
          account_id: accountId,
          account_type: "member",
          account_status: "active",
          member_id: memberId,
          appointment_id: appointmentId,
          position_code: "president",
          parish_id: parishId,
          parish_name: "SS Joachim and Anne Catholic Church, Ijegun",
          permission_codes: ["attendance.manage"],
          has_unapproved_live_permissions: false,
        },
      ],
    });
    const reader = createSupabaseExecutiveAuthorityReader(getClient);

    await expect(
      reader.findExecutiveAuthorityForAccount({
        authUserId,
        account: {
          id: accountId,
          authUserId,
          accountType: "member",
          memberId,
          accountStatus: "active",
        },
      }),
    ).resolves.toEqual({
      kind: "resolved",
      authority: {
        appointments: [
          {
            appointmentId,
            positionCode: "president",
            scope: { id: parishId, type: "parish" },
            active: true,
            permissions: ["attendance.manage"],
          },
        ],
        hasUnapprovedPermissions: false,
      },
    });
    expect(rpc).toHaveBeenCalledWith("get_current_member_executive_authority_context");
  });

  it("returns no member executive authority when the caller-scoped RPC finds no active appointment or grant", async () => {
    const { getClient, rpc } = createClient({ rpcData: [] });
    const reader = createSupabaseExecutiveAuthorityReader(getClient);
    await expect(
      reader.findExecutiveAuthorityForAccount({
        authUserId,
        account: {
          id: accountId,
          authUserId,
          accountType: "member",
          memberId,
          accountStatus: "active",
        },
      }),
    ).resolves.toEqual({ kind: "none" });
    expect(rpc).toHaveBeenCalledWith("get_current_member_executive_authority_context");
  });

  it("resolves Technical Admin authority for active non_member_executive via established RPC", async () => {
    const { getClient, rpc } = createClient({
      rpcData: {
        appointment_id: appointmentId,
        appointment_reference: "td-appt-1",
        assigned_at: "2026-12-02T10:00:00+00:00",
        account_type: "non_member_executive",
        account_status: "active",
        member_id: null,
        position_code: "technical_director",
        parish_id: parishId,
        parish_name: "SS Joachim and Anne Catholic Church, Ijegun",
        permission_codes: ["executive.permission.grant", "executive.role.assign"],
        has_unapproved_live_permissions: false,
      },
    });
    const reader = createSupabaseExecutiveAuthorityReader(getClient);
    await expect(
      reader.findExecutiveAuthorityForAccount({
        authUserId,
        account: {
          id: accountId,
          authUserId,
          accountType: "non_member_executive",
          memberId: null,
          accountStatus: "active",
        },
      }),
    ).resolves.toEqual({
      kind: "resolved",
      authority: {
        appointments: [
          {
            appointmentId,
            positionCode: "technical_director",
            scope: { id: parishId, type: "parish" },
            active: true,
            permissions: ["executive.permission.grant", "executive.role.assign"],
          },
        ],
        hasUnapprovedPermissions: false,
      },
    });
    expect(rpc).toHaveBeenCalledWith("get_current_technical_director_workspace_context");
  });

  it("fails closed on RPC errors or unapproved payload shapes and returns none for inactive/member accounts", async () => {
    const inactive = createClient();
    await expect(
      createSupabaseExecutiveAuthorityReader(inactive.getClient).findExecutiveAuthorityForAccount({
        authUserId,
        account: {
          id: accountId,
          authUserId,
          accountType: "non_member_executive",
          memberId: null,
          accountStatus: "suspended",
        },
      }),
    ).resolves.toEqual({ kind: "none" });
    expect(inactive.rpc).not.toHaveBeenCalled();

    const errored = createClient({ rpcError: { message: "rpc unavailable" } });
    await expect(
      createSupabaseExecutiveAuthorityReader(errored.getClient).findExecutiveAuthorityForAccount({
        authUserId,
        account: {
          id: accountId,
          authUserId,
          accountType: "non_member_executive",
          memberId: null,
          accountStatus: "active",
        },
      }),
    ).resolves.toEqual({ kind: "unavailable" });

    const malformed = createClient({ rpcData: { position_code: "president" } });
    await expect(
      createSupabaseExecutiveAuthorityReader(malformed.getClient).findExecutiveAuthorityForAccount({
        authUserId,
        account: {
          id: accountId,
          authUserId,
          accountType: "non_member_executive",
          memberId: null,
          accountStatus: "active",
        },
      }),
    ).resolves.toEqual({ kind: "unavailable" });
  });
});
