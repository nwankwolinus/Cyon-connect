import { describe, expect, it, vi } from "vitest";
import { createSupabaseTechnicalDirectorGovernanceRepository } from "@/modules/td-workspace/infrastructure/supabase-td-governance-repository";

const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const accountId = "5cb21e18-b2db-4729-a981-d080b52f936c";

function client(rpc: (fn: string, args?: Record<string, unknown>) => unknown) {
  return vi.fn(async () => ({ rpc: vi.fn(async (fn, args) => rpc(fn, args)) }) as never);
}

describe("Technical Director governance repository", () => {
  it("passes the configured parish explicitly and maps target projections", async () => {
    const getClient = client((fn) => {
      if (fn !== "list_technical_director_governance_targets") {
        return { data: null, error: { code: "42501" } };
      }
      return {
        data: [
          {
            account_id: accountId,
            auth_user_id: "11111111-1111-4111-8111-111111111111",
            email: "target@example.test",
            account_type: "member",
            member_id: "22222222-2222-4222-8222-222222222222",
            appointment_id: null,
            position_code: null,
            permission_codes: [],
            permission_grants: [],
          },
        ],
        error: null,
      };
    });
    const repository = createSupabaseTechnicalDirectorGovernanceRepository(getClient, async () => ({
      id: parishId,
    }));
    const result = await repository.listTargets();
    expect(result.kind).toBe("permitted");
    if (result.kind === "permitted") {
      expect(result.value[0]?.accountId).toBe(accountId);
    }
  });

  it("maps denied and invalid RPC failures without exposing database details", async () => {
    const denied = client(() => ({ data: null, error: { code: "42501" } }));
    const deniedRepository = createSupabaseTechnicalDirectorGovernanceRepository(
      denied,
      async () => ({ id: parishId }),
    );
    expect(await deniedRepository.listTargets()).toEqual({ kind: "denied" });

    const invalid = client(() => ({ data: null, error: { code: "22023" } }));
    const invalidRepository = createSupabaseTechnicalDirectorGovernanceRepository(
      invalid,
      async () => ({ id: parishId }),
    );
    expect(
      await invalidRepository.assignRole({
        accountId,
        positionCode: "secretary",
        appointmentReference: "reference",
      }),
    ).toEqual({ kind: "invalid" });
  });
});
