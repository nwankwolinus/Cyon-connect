import { describe, expect, it } from "vitest";
import {
  APPROVED_PARISH_ID,
  DEVELOPMENT_IDENTITY_PROJECT_REF,
  assertIdentityProvisioningEnvironment,
  existingAuthIdentityManifestSchema,
} from "../../scripts/security/existing-auth-identity-manifest";

const validEnvironment = {
  APP_ENV: "development",
  CYON_DEVELOPMENT_IDENTITY_PROVISIONING_ENABLED: "true",
  NEXT_PUBLIC_SUPABASE_URL: `https://${DEVELOPMENT_IDENTITY_PROJECT_REF}.supabase.co`,
  CYON_ACTIVE_PARISH_ID: APPROVED_PARISH_ID,
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-test-only",
};

describe("existing Auth identity provisioning safeguards", () => {
  it("requires explicit execution, development environment, exact project, parish, and server credential presence", () => {
    expect(assertIdentityProvisioningEnvironment(validEnvironment, ["--execute"]).hostname).toBe(
      `${DEVELOPMENT_IDENTITY_PROJECT_REF}.supabase.co`,
    );
    for (const [env, args] of [
      [validEnvironment, []],
      [{ ...validEnvironment, APP_ENV: "production" }, ["--execute"]],
      [
        {
          ...validEnvironment,
          NEXT_PUBLIC_SUPABASE_URL: "https://bpooqfgadtbyeduapwyi.supabase.co",
        },
        ["--execute"],
      ],
      [
        { ...validEnvironment, CYON_ACTIVE_PARISH_ID: "00000000-0000-0000-0000-000000000001" },
        ["--execute"],
      ],
      [{ ...validEnvironment, SUPABASE_SERVICE_ROLE_KEY: undefined }, ["--execute"]],
    ] as const) {
      expect(() => assertIdentityProvisioningEnvironment(env, [...args])).toThrow();
    }
  });

  it("accepts only exact link or activation manifest shapes within the approved parish", () => {
    const base = {
      operation_id: "5cb21e18-b2db-4729-a981-d080b52f936c",
      project_ref: DEVELOPMENT_IDENTITY_PROJECT_REF,
      auth_user_id: "5cb21e18-b2db-4729-a981-d080b52f936c",
      member_id: "5cb21e18-b2db-4729-a981-d080b52f936c",
      scope_id: APPROVED_PARISH_ID,
      approval_reference: "synthetic-approval",
      identity_verification_reference: "synthetic-verification",
    };
    expect(
      existingAuthIdentityManifestSchema.parse({
        ...base,
        operation: "link",
        expected_email: "synthetic@example.invalid",
      }).operation,
    ).toBe("link");
    expect(() =>
      existingAuthIdentityManifestSchema.parse({
        ...base,
        operation: "activate",
        account_id: base.member_id,
        scope_id: "00000000-0000-0000-0000-000000000001",
      }),
    ).toThrow();
    expect(
      existingAuthIdentityManifestSchema.parse({
        operation: "provision_non_member_executive",
        operation_id: base.operation_id,
        project_ref: base.project_ref,
        auth_user_id: base.auth_user_id,
        expected_email: "synthetic@example.invalid",
        scope_id: base.scope_id,
        approval_reference: base.approval_reference,
        identity_verification_reference: base.identity_verification_reference,
      }).operation,
    ).toBe("provision_non_member_executive");
    expect(
      existingAuthIdentityManifestSchema.parse({
        operation: "activate_non_member_executive",
        operation_id: base.operation_id,
        project_ref: base.project_ref,
        auth_user_id: base.auth_user_id,
        account_id: base.auth_user_id,
        scope_id: base.scope_id,
        approval_reference: base.approval_reference,
        identity_verification_reference: base.identity_verification_reference,
      }).operation,
    ).toBe("activate_non_member_executive");
    expect(() =>
      existingAuthIdentityManifestSchema.parse({
        ...base,
        operation: "link",
        expected_email: "synthetic@example.invalid",
        extra_authority: true,
      }),
    ).toThrow();
  });
});
