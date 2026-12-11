import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const argsSchema = z
  .object({
    action: z.enum(["activate", "revoke"]),
    targetAccountId: z.string().uuid().optional(),
    scopeId: z.string().uuid().optional(),
    startsAt: z.string().datetime({ offset: true }).optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
    allowedActions: z.string().optional(),
    allowedPermissionCodes: z.string().optional(),
    authorizationReference: z.string().trim().min(1).max(200).optional(),
    identityVerificationReference: z.string().trim().min(1).max(200).optional(),
    delegationId: z.string().uuid().optional(),
    reasonReference: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

function parseArgs(argv: readonly string[]) {
  const values: Record<string, string> = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]?.replace(/^--/, "");
    const value = argv[index + 1];
    if (!key || value === undefined) throw new Error("Invalid command arguments.");
    values[key] = value;
  }
  return argsSchema.parse(values);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const accessToken = process.env.CYON_TD_ACCESS_TOKEN;
  if (!url || !anonKey || !accessToken) {
    throw new Error("Server-controlled contingency configuration is incomplete.");
  }

  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });

  if (args.action === "activate") {
    if (
      !args.targetAccountId ||
      !args.scopeId ||
      !args.startsAt ||
      !args.expiresAt ||
      !args.allowedActions ||
      !args.allowedPermissionCodes ||
      !args.authorizationReference ||
      !args.identityVerificationReference
    ) {
      throw new Error("Activation requires the complete bounded delegation inputs.");
    }
    const allowedActions = args.allowedActions.split(",").map((value) => value.trim());
    const allowedPermissionCodes = args.allowedPermissionCodes
      .split(",")
      .map((value) => value.trim());
    const { data, error } = await client.rpc("activate_platform_admin_contingency", {
      p_target_account_id: args.targetAccountId,
      p_scope_id: args.scopeId,
      p_starts_at: args.startsAt,
      p_expires_at: args.expiresAt,
      p_allowed_actions: allowedActions,
      p_allowed_permission_codes: allowedPermissionCodes,
      p_authorization_reference: args.authorizationReference,
      p_identity_verification_reference: args.identityVerificationReference,
    });
    if (error) throw new Error("Contingency activation was denied.");
    console.log(JSON.stringify({ delegationId: data }));
    return;
  }

  if (!args.delegationId || !args.reasonReference) {
    throw new Error("Revocation requires delegation ID and reason reference.");
  }
  const { error } = await client.rpc("revoke_platform_admin_contingency", {
    p_delegation_id: args.delegationId,
    p_reason_reference: args.reasonReference,
  });
  if (error) throw new Error("Contingency revocation was denied.");
  console.log(JSON.stringify({ revoked: true, delegationId: args.delegationId }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Contingency operation failed.");
  process.exitCode = 1;
});
