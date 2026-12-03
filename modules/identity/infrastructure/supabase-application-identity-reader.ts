import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  MEMBERSHIP_STATUSES,
  ORG_UNIT_TYPES,
  type ApplicationAccountReference,
} from "@/modules/identity/domain/contracts";
import type {
  ApplicationIdentityLookup,
  ApplicationIdentityReader,
} from "@/modules/identity/application/ports";
import { AppError } from "@/shared/errors/app-error";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";

type ServerSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;
type ServerClientFactory = () => Promise<ServerSupabaseClient>;

const organizationProjection = z
  .object({ id: z.string().uuid(), unit_type: z.enum(ORG_UNIT_TYPES) })
  .nullable();

const memberProjection = z
  .object({
    id: z.string().uuid(),
    membership_status: z.enum(MEMBERSHIP_STATUSES),
    org_unit_id: z.string().uuid(),
    org_unit_type: z.enum(ORG_UNIT_TYPES),
    org_units: organizationProjection,
  })
  .nullable();

const applicationIdentityProjection = z.object({
  id: z.string().uuid(),
  auth_user_id: z.string().uuid(),
  account_type: z.enum(ACCOUNT_TYPES),
  member_id: z.string().uuid().nullable(),
  account_status: z.enum(ACCOUNT_STATUSES),
  members: memberProjection,
});

const APPLICATION_IDENTITY_SELECT =
  "id,auth_user_id,account_type,member_id,account_status,members:members!user_accounts_member_fk(id,membership_status,org_unit_id,org_unit_type,org_units:org_units!members_org_unit_fk(id,unit_type))";

function unavailableError(cause: unknown): AppError {
  return new AppError("infrastructure", "Identity context unavailable.", { cause });
}

/**
 * Reads the authenticated user's account and (where active and member-linked) member/parish
 * projection via the cookie-aware server client subject to RLS. Never bypasses RLS.
 */
export function createSupabaseApplicationIdentityReader(
  getClient: ServerClientFactory = createServerSupabaseClient,
): ApplicationIdentityReader {
  return {
    async findApplicationIdentityByAuthUserId(
      authUserId: string,
    ): Promise<ApplicationIdentityLookup> {
      const client: SupabaseClient = await getClient();
      const { data, error } = await client
        .from("user_accounts")
        .select(APPLICATION_IDENTITY_SELECT)
        .eq("auth_user_id", authUserId)
        .maybeSingle();

      if (error) throw unavailableError(error);
      if (data === null) return { kind: "missing_account" };

      const parsed = applicationIdentityProjection.safeParse(data);
      if (!parsed.success) throw unavailableError(parsed.error);

      const row = parsed.data;
      if (row.auth_user_id !== authUserId) return { kind: "inconsistent_links" };

      if (row.account_type === "non_member_executive") {
        if (row.member_id !== null || row.members !== null) {
          return { kind: "inconsistent_links" };
        }
        const account: ApplicationAccountReference = {
          id: row.id,
          authUserId: row.auth_user_id,
          accountType: "non_member_executive",
          memberId: null,
          accountStatus: row.account_status,
        };
        return { kind: "found", account, member: null };
      }

      if (row.member_id === null) return { kind: "inconsistent_links" };
      const account: ApplicationAccountReference = {
        id: row.id,
        authUserId: row.auth_user_id,
        accountType: "member",
        memberId: row.member_id,
        accountStatus: row.account_status,
      };

      // RLS hides public.members and public.org_units when account_status is not 'active'.
      if (row.account_status !== "active") {
        if (row.members !== null && row.members.id !== row.member_id) {
          return { kind: "inconsistent_links" };
        }
        return { kind: "found", account, member: null };
      }

      if (row.members === null) return { kind: "missing_member" };
      if (row.members.id !== row.member_id) return { kind: "inconsistent_links" };
      if (row.members.org_units === null) return { kind: "missing_org_unit" };

      const organization = row.members.org_units;
      if (
        organization.unit_type !== "parish" ||
        row.members.org_unit_id !== organization.id ||
        row.members.org_unit_type !== organization.unit_type
      ) {
        return { kind: "inconsistent_links" };
      }

      return {
        kind: "found",
        account,
        member: {
          id: row.members.id,
          membershipStatus: row.members.membership_status,
          homeParish: { id: organization.id, type: organization.unit_type },
        },
      };
    },
  };
}
