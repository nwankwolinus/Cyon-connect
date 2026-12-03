import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";
import type {
  ExecutiveAuthorityLookup,
  ExecutiveAuthorityReader,
} from "@/modules/identity/application/ports";

type ServerSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;
type ServerClientFactory = () => Promise<ServerSupabaseClient>;

const tdContextProjection = z
  .object({
    appointment_id: z.string().uuid(),
    appointment_reference: z.string().min(1).max(200),
    assigned_at: z.string().datetime({ offset: true }),
    account_type: z.literal("non_member_executive"),
    account_status: z.literal("active"),
    member_id: z.null(),
    position_code: z.literal("technical_director"),
    parish_id: z.string().uuid(),
    parish_name: z.string().min(1),
    permission_codes: z.array(z.enum(TD_PERMISSION_CEILING)),
    has_unapproved_live_permissions: z.boolean(),
  })
  .strict();

/**
 * Resolves executive authority strictly through established caller-authenticated database RPCs.
 * Never bypasses RLS, never queries private authorization tables directly, and never infers
 * member executive appointments where no caller-scoped DB introspection RPC exists.
 */
export function createSupabaseExecutiveAuthorityReader(
  getClient: ServerClientFactory = createServerSupabaseClient,
): ExecutiveAuthorityReader {
  return {
    async findExecutiveAuthorityForAccount({ account }): Promise<ExecutiveAuthorityLookup> {
      if (account.accountStatus !== "active") {
        return { kind: "none" };
      }

      if (account.accountType !== "non_member_executive") {
        // Member executive permissions are enforced per operation by dedicated DB RPCs; no
        // general caller-scoped appointment projection RPC exists in the current schema.
        return { kind: "none" };
      }

      try {
        const client: SupabaseClient = await getClient();
        const { data, error } = await client.rpc(
          "get_current_technical_director_workspace_context",
        );
        if (error) return { kind: "unavailable" };
        if (data === null) return { kind: "none" };

        const parsed = tdContextProjection.safeParse(data);
        if (!parsed.success) return { kind: "unavailable" };

        const permissions = Array.from(new Set(parsed.data.permission_codes)).sort();
        return {
          kind: "resolved",
          authority: {
            appointments: [
              {
                appointmentId: parsed.data.appointment_id,
                positionCode: parsed.data.position_code,
                scope: { id: parsed.data.parish_id, type: "parish" },
                active: true,
                permissions,
              },
            ],
            hasUnapprovedPermissions: parsed.data.has_unapproved_live_permissions,
          },
        };
      } catch {
        return { kind: "unavailable" };
      }
    },
  };
}
