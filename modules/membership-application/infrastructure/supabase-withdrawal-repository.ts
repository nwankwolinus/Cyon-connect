import "server-only";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";

export async function withdrawApplication(reference: string, operationId: string) {
  const client = await createServerSupabaseClient();
  return client.rpc("withdraw_my_membership_application", {
    p_application_reference: reference,
    p_operation_id: operationId,
  });
}
