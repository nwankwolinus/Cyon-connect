import "server-only";
import { evaluateOwnerIdentityDiagnostic } from "../application/owner-identity-diagnostic";
import type { OwnerIdentityDiagnostic } from "../application/owner-identity-diagnostic";
import { createServerSupabaseClient } from "@/infrastructure/supabase/server";

export type OwnerIdentityDiagnosticOutcome =
  | { readonly kind: "diagnostic"; readonly result: OwnerIdentityDiagnostic }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "disabled" };

/** Temporary, read-only diagnostics. No admin client or database RPC is used. */
export async function diagnoseOwnerIdentity(): Promise<OwnerIdentityDiagnosticOutcome> {
  // APP_ENV supports hosted development deployments built with NODE_ENV=production;
  // NODE_ENV supports local development when APP_ENV itself is the mismatch being diagnosed.
  if (process.env.APP_ENV !== "development" && process.env.NODE_ENV !== "development")
    return { kind: "disabled" };

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return { kind: "unauthenticated" };

    return {
      kind: "diagnostic",
      result: evaluateOwnerIdentityDiagnostic({
        authenticatedUid: data.user.id,
        authenticatedEmail: data.user.email ?? null,
        emailConfirmedAt: data.user.email_confirmed_at ?? null,
        bannedUntil: data.user.banned_until ?? null,
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
        appEnvironment: process.env.APP_ENV,
      }),
    };
  } catch {
    return { kind: "unavailable" };
  }
}
