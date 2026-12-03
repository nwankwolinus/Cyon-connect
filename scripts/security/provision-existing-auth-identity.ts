import { readFileSync } from "node:fs";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";
import {
  assertIdentityProvisioningEnvironment,
  APPROVED_PARISH_ID,
  DEVELOPMENT_IDENTITY_PROJECT_REF,
  existingAuthIdentityManifestSchema,
} from "./existing-auth-identity-manifest";

async function main(): Promise<void> {
  assertIdentityProvisioningEnvironment(process.env, process.argv.slice(2));

  const cliArgs = process.argv.slice(2).filter((argument) => argument !== "--");
  const manifestPath = cliArgs.find((argument) => !argument.startsWith("--"));
  if (!manifestPath || cliArgs.filter((argument) => !argument.startsWith("--")).length !== 1) {
    throw new Error("Usage: npm run identity:provision -- --execute <manifest.json>");
  }
  const manifest = existingAuthIdentityManifestSchema.parse(
    JSON.parse(readFileSync(manifestPath, "utf8")),
  );
  if (
    manifest.project_ref !== DEVELOPMENT_IDENTITY_PROJECT_REF ||
    manifest.scope_id !== APPROVED_PARISH_ID
  ) {
    throw new Error("Identity provisioning manifest is outside the approved development scope.");
  }

  // This client is server-side and service-role backed. Never log its configuration or errors.
  const client = createAdminSupabaseClient();
  const result =
    manifest.operation === "link"
      ? await client.rpc("link_existing_auth_user_to_member", {
          p_auth_user_id: manifest.auth_user_id,
          p_expected_email: manifest.expected_email,
          p_member_id: manifest.member_id,
          p_scope_id: manifest.scope_id,
          p_project_ref: manifest.project_ref,
          p_operation_id: manifest.operation_id,
          p_approval_reference: manifest.approval_reference,
          p_identity_verification_reference: manifest.identity_verification_reference,
        })
      : manifest.operation === "activate"
        ? await client.rpc("activate_existing_auth_application_account", {
            p_auth_user_id: manifest.auth_user_id,
            p_account_id: manifest.account_id,
            p_member_id: manifest.member_id,
            p_scope_id: manifest.scope_id,
            p_project_ref: manifest.project_ref,
            p_operation_id: manifest.operation_id,
            p_approval_reference: manifest.approval_reference,
            p_identity_verification_reference: manifest.identity_verification_reference,
          })
        : manifest.operation === "provision_non_member_executive"
          ? await client.rpc("provision_non_member_executive_account", {
              p_auth_user_id: manifest.auth_user_id,
              p_expected_email: manifest.expected_email,
              p_scope_id: manifest.scope_id,
              p_project_ref: manifest.project_ref,
              p_operation_id: manifest.operation_id,
              p_approval_reference: manifest.approval_reference,
              p_identity_verification_reference: manifest.identity_verification_reference,
            })
          : await client.rpc("activate_non_member_executive_account", {
              p_auth_user_id: manifest.auth_user_id,
              p_account_id: manifest.account_id,
              p_scope_id: manifest.scope_id,
              p_project_ref: manifest.project_ref,
              p_operation_id: manifest.operation_id,
              p_approval_reference: manifest.approval_reference,
              p_identity_verification_reference: manifest.identity_verification_reference,
            });
  if (result.error || !Array.isArray(result.data) || result.data.length !== 1) {
    throw new Error("Identity provisioning operation was rejected.");
  }
  process.stdout.write(
    `Development application identity ${manifest.operation} operation completed.\n`,
  );
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Operation failed.";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
