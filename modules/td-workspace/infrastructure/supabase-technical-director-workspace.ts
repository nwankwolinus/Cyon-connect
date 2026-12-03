import "server-only";
import { z } from "zod";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";
import {
  TD_PERMISSION_CEILING,
  type TechnicalDirectorPermissionCode,
} from "@/shared/technical-director-permissions";
import type { TechnicalDirectorWorkspaceAccess } from "../application/workspace-access";

const contextSchema = z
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
    has_unapproved_live_permissions: z.literal(false),
  })
  .strict();

export async function getTechnicalDirectorWorkspaceAccess(): Promise<TechnicalDirectorWorkspaceAccess> {
  try {
    const client = await createServerSupabaseClient();
    const { data: authData, error: authError } = await client.auth.getUser();
    if (
      authError ||
      !authData.user?.id ||
      !authData.user.email ||
      !authData.user.email_confirmed_at
    ) {
      return { kind: "unauthenticated" };
    }

    const { data, error } = await client.rpc("get_current_technical_director_workspace_context");
    if (error) return { kind: "unavailable" };
    if (data === null) return { kind: "not_technical_director" };

    const parsed = contextSchema.safeParse(data);
    if (!parsed.success) return { kind: "unavailable" };

    const permissionCodes: TechnicalDirectorPermissionCode[] = Array.from(
      new Set(parsed.data.permission_codes),
    ).sort();

    return {
      kind: "permitted",
      context: {
        userEmail: authData.user.email,
        accountType: parsed.data.account_type,
        accountStatus: parsed.data.account_status,
        appointmentReference: parsed.data.appointment_reference,
        assignedAt: parsed.data.assigned_at,
        parishName: parsed.data.parish_name,
        permissionCodes,
      },
    };
  } catch {
    return { kind: "unavailable" };
  }
}
