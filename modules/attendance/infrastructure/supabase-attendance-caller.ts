import "server-only";
import { createTrustedAuthenticatedUser } from "@/infrastructure/supabase/trusted-authenticated-user";
import type { TrustedAttendanceCaller } from "@/modules/attendance/application/ports";
import type { createServerSupabaseClient } from "@/infrastructure/supabase/server";

type ServerSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;
type ServerClientFactory = () => Promise<ServerSupabaseClient>;

/** Resolves only the session-verified Auth user ID for attendance operations. */
export function createSupabaseAttendanceCaller(
  getClient?: ServerClientFactory,
): TrustedAttendanceCaller {
  const userReader = createTrustedAuthenticatedUser(getClient);
  return {
    async getVerifiedAuthUserId() {
      return userReader.getAuthUserId();
    },
  };
}
