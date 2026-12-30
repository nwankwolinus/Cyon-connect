import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import { TD_PERMISSION_CEILING } from "@/shared/technical-director-permissions";
import {
  EXECUTIVE_PERMISSION_CODES,
  EXECUTIVE_POSITION_CODES,
} from "@/modules/identity/domain/contracts";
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

const memberContextRows = z.array(
  z
    .object({
      account_id: z.string().uuid(),
      account_type: z.literal("member"),
      account_status: z.literal("active"),
      member_id: z.string().uuid(),
      appointment_id: z.string().uuid(),
      position_code: z.enum(EXECUTIVE_POSITION_CODES),
      parish_id: z.string().uuid(),
      parish_name: z.string().min(1),
      permission_codes: z.array(z.enum(EXECUTIVE_PERMISSION_CODES)),
      has_unapproved_live_permissions: z.boolean(),
    })
    .strict(),
);

/**
 * Resolves member and non-member executive authority strictly through caller-authenticated RPCs.
 * Never bypasses RLS or queries private authorization tables directly.
 */
export function createSupabaseExecutiveAuthorityReader(
  getClient: ServerClientFactory = createServerSupabaseClient,
): ExecutiveAuthorityReader {
  return {
    async findExecutiveAuthorityForAccount({
      account,
      authUserId,
    }): Promise<ExecutiveAuthorityLookup> {
      if (account.authUserId !== authUserId || account.accountStatus !== "active") {
        return { kind: "none" };
      }

      if (account.accountType === "member") {
        try {
          const client: SupabaseClient = await getClient();
          const { data, error } = await client.rpc(
            "get_current_member_executive_authority_context",
          );
          if (error) return { kind: "unavailable" };
          if (data === null) return { kind: "none" };

          const parsed = memberContextRows.safeParse(data);
          if (!parsed.success) return { kind: "unavailable" };
          if (parsed.data.length === 0) return { kind: "none" };
          if (
            parsed.data.some(
              (row) =>
                row.account_id !== account.id ||
                row.member_id !== account.memberId ||
                row.account_type !== account.accountType ||
                row.account_status !== account.accountStatus,
            )
          ) {
            return { kind: "unavailable" };
          }

          const appointments = parsed.data.map((row) => ({
            appointmentId: row.appointment_id,
            positionCode: row.position_code,
            scope: { id: row.parish_id, type: "parish" as const },
            active: true,
            permissions: Array.from(new Set(row.permission_codes)).sort(),
          }));
          return {
            kind: "resolved",
            authority: {
              appointments,
              hasUnapprovedPermissions: parsed.data.some(
                (row) => row.has_unapproved_live_permissions,
              ),
            },
          };
        } catch {
          return { kind: "unavailable" };
        }
      }

      if (account.memberId !== null) {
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
