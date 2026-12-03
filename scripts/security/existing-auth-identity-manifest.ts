import { z } from "zod";
import {
  assertDevelopmentSupabaseTarget,
  DEVELOPMENT_SUPABASE_PROJECT_REF,
} from "@/infrastructure/config/public";

export const DEVELOPMENT_IDENTITY_PROJECT_REF = "crfcglxcsnmeovnipnko";
export const APPROVED_PARISH_ID = "3f1937e0-5f82-44d9-b919-7189649763b2";

const uuid = z.string().uuid();
const evidenceReference = z.string().trim().min(1).max(200);

export const existingAuthIdentityManifestSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("link"),
      operation_id: uuid,
      project_ref: z.literal(DEVELOPMENT_IDENTITY_PROJECT_REF),
      auth_user_id: uuid,
      expected_email: z.string().trim().email().max(320),
      member_id: uuid,
      scope_id: z.literal(APPROVED_PARISH_ID),
      approval_reference: evidenceReference,
      identity_verification_reference: evidenceReference,
    })
    .strict(),
  z
    .object({
      operation: z.literal("activate"),
      operation_id: uuid,
      project_ref: z.literal(DEVELOPMENT_IDENTITY_PROJECT_REF),
      auth_user_id: uuid,
      account_id: uuid,
      member_id: uuid,
      scope_id: z.literal(APPROVED_PARISH_ID),
      approval_reference: evidenceReference,
      identity_verification_reference: evidenceReference,
    })
    .strict(),
  z
    .object({
      operation: z.literal("provision_non_member_executive"),
      operation_id: uuid,
      project_ref: z.literal(DEVELOPMENT_IDENTITY_PROJECT_REF),
      auth_user_id: uuid,
      expected_email: z.string().trim().email().max(320),
      scope_id: z.literal(APPROVED_PARISH_ID),
      approval_reference: evidenceReference,
      identity_verification_reference: evidenceReference,
    })
    .strict(),
  z
    .object({
      operation: z.literal("activate_non_member_executive"),
      operation_id: uuid,
      project_ref: z.literal(DEVELOPMENT_IDENTITY_PROJECT_REF),
      auth_user_id: uuid,
      account_id: uuid,
      scope_id: z.literal(APPROVED_PARISH_ID),
      approval_reference: evidenceReference,
      identity_verification_reference: evidenceReference,
    })
    .strict(),
]);

export type ExistingAuthIdentityManifest = z.infer<typeof existingAuthIdentityManifestSchema>;

export function assertIdentityProvisioningEnvironment(
  env: Record<string, string | undefined>,
  args: string[],
): URL {
  if (!args.includes("--execute")) {
    throw new Error("Explicit --execute confirmation is required; no operation was performed.");
  }
  if (env.CYON_DEVELOPMENT_IDENTITY_PROVISIONING_ENABLED !== "true") {
    throw new Error("Development identity provisioning is not explicitly enabled.");
  }
  if (env.APP_ENV !== "development") {
    throw new Error("Identity provisioning is restricted to the development environment.");
  }
  if (!env.NEXT_PUBLIC_SUPABASE_URL) throw new Error("Development Supabase target is unavailable.");
  assertDevelopmentSupabaseTarget(env.NEXT_PUBLIC_SUPABASE_URL, "development");
  const url = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
  if (
    url.hostname !== `${DEVELOPMENT_SUPABASE_PROJECT_REF}.supabase.co` ||
    DEVELOPMENT_IDENTITY_PROJECT_REF !== DEVELOPMENT_SUPABASE_PROJECT_REF ||
    env.CYON_ACTIVE_PARISH_ID !== APPROVED_PARISH_ID
  ) {
    throw new Error("Identity provisioning target does not match the approved development scope.");
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error("Server-side operator credentials are unavailable.");
  return url;
}
