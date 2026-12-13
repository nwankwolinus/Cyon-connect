import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
  }),
}));

import { getTechnicalDirectorWorkspaceAccess } from "@/modules/td-workspace/infrastructure/supabase-technical-director-workspace";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";

const permissionCodes = [...TD_PERMISSION_CEILING].sort();

const rpcContext = {
  appointment_id: "2e34b5a5-2db4-4fe5-9c57-eafd4ef976a4",
  appointment_reference: "approved-appointment-reference",
  assigned_at: "2026-12-01T00:00:00.000Z",
  account_type: "non_member_executive",
  account_status: "active",
  member_id: null,
  position_code: "technical_director",
  parish_id: "3f1937e0-5f82-44d9-b919-7189649763b2",
  parish_name: "SS Joachim and Anne Catholic Church, Ijegun",
  permission_codes: permissionCodes,
  has_unapproved_live_permissions: false,
};

afterEach(() => vi.clearAllMocks());

describe("Supabase Technical Admin workspace adapter", () => {
  it("verifies the Auth session and requests caller-bound context without client-supplied parameters", async () => {
    mocks.getUser.mockResolvedValue({
      data: {
        user: { id: "auth-id", email: "owner@example.test", email_confirmed_at: "timestamp" },
      },
      error: null,
    });
    mocks.rpc.mockResolvedValue({ data: rpcContext, error: null });

    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({
      kind: "permitted",
      context: {
        userEmail: "owner@example.test",
        accountType: "non_member_executive",
        accountStatus: "active",
        appointmentReference: rpcContext.appointment_reference,
        assignedAt: rpcContext.assigned_at,
        parishName: rpcContext.parish_name,
        permissionCodes,
      },
    });
    expect(mocks.rpc).toHaveBeenCalledWith("get_current_technical_director_workspace_context");
    expect(mocks.rpc.mock.calls[0]).toHaveLength(1);
  });

  it("supports a valid subset of the approved permission ceiling without rejecting partial grants", async () => {
    mocks.getUser.mockResolvedValue({
      data: {
        user: { id: "auth-id", email: "owner@example.test", email_confirmed_at: "timestamp" },
      },
      error: null,
    });
    mocks.rpc.mockResolvedValue({
      data: {
        ...rpcContext,
        permission_codes: ["executive.role.assign", "membership_review_security_audit.read"],
      },
      error: null,
    });

    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toMatchObject({
      kind: "permitted",
      context: {
        permissionCodes: ["executive.role.assign", "membership_review_security_audit.read"],
      },
    });
  });

  it("rejects unauthenticated or unconfirmed sessions before calling the RPC", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({
      kind: "unauthenticated",
    });

    mocks.getUser.mockResolvedValueOnce({
      data: { user: { id: "auth-id", email: "owner@example.test", email_confirmed_at: null } },
      error: null,
    });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({
      kind: "unauthenticated",
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns not_technical_director for missing/revoked/inactive appointments and fails closed on drift or errors", async () => {
    mocks.getUser.mockResolvedValue({
      data: {
        user: { id: "auth-id", email: "user@example.test", email_confirmed_at: "timestamp" },
      },
      error: null,
    });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({
      kind: "not_technical_director",
    });

    mocks.rpc.mockResolvedValueOnce({
      data: { ...rpcContext, permission_codes: [...permissionCodes, "platform.admin"] },
      error: null,
    });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({ kind: "unavailable" });

    mocks.rpc.mockResolvedValueOnce({
      data: {
        ...rpcContext,
        permission_codes: ["membership_application.queue.read", "platform.admin"],
      },
      error: null,
    });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({ kind: "unavailable" });

    mocks.rpc.mockResolvedValueOnce({
      data: { ...rpcContext, has_unapproved_live_permissions: true },
      error: null,
    });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({ kind: "unavailable" });

    mocks.rpc.mockResolvedValueOnce({
      data: { ...rpcContext, member_id: "11111111-1111-4111-8111-111111111111" },
      error: null,
    });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({ kind: "unavailable" });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "rpc error" },
    });
    await expect(getTechnicalDirectorWorkspaceAccess()).resolves.toEqual({ kind: "unavailable" });
  });
});
