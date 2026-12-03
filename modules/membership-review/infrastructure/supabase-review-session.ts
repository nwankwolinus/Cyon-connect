import "server-only";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";

export async function hasVerifiedReviewSession(): Promise<boolean> {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.auth.getUser();
  return !error && Boolean(data.user?.id && data.user.email && data.user.email_confirmed_at);
}
