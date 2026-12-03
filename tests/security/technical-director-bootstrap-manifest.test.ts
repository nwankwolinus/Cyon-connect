import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  canonicalTdBootstrapManifest,
  parseTdBootstrapManifest,
  signTdBootstrapManifest,
  TD_BOOTSTRAP_FIELD_ORDER,
  TD_BOOTSTRAP_EMAIL,
  TD_BOOTSTRAP_PERMISSION_CEILING,
  verifyTdBootstrapManifest,
  createTdBootstrapManifestSchema,
  type TdBootstrapTarget,
} from "@/scripts/security/technical-director-bootstrap-manifest";
import {
  assertTdBootstrapPreflight,
  executeTdBootstrap,
  type TdBootstrapBackend,
} from "@/scripts/security/technical-director-bootstrap-operator";

const now = new Date("2026-12-01T12:00:00.000Z");
const key = Buffer.from("synthetic test key material 32 bytes!", "utf8");
const target: TdBootstrapTarget = {
  projectRef: "syntheticproject123456",
  authUid: "20000000-0000-4000-8000-000000000001",
  email: "synthetic-td@example.test",
  parishId: "20000000-0000-4000-8000-000000000002",
};
const manifest = parseTdBootstrapManifest(
  {
    version: "cyon-technical-director-bootstrap/v2",
    operation_id: "20000000-0000-4000-8000-000000000003",
    project_ref: target.projectRef,
    target_auth_user_id: target.authUid,
    target_account_id: "20000000-0000-4000-8000-000000000004",
    target_org_unit_id: target.parishId,
    target_account_type: "non_member_executive",
    appointment_reference: "technical_director:synthetic-appointment-approval",
    owner_confirmation_reference: "synthetic-owner-approval",
    identity_verification_reference: "synthetic-identity-check",
    issued_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 300_000).toISOString(),
    permission_ceiling: TD_BOOTSTRAP_PERMISSION_CEILING,
  },
  now,
  target,
);
const preflight = {
  projectRef: target.projectRef,
  appEnv: "development",
  identity: { uid: target.authUid, email: target.email, confirmed: true, blocked: false },
  account: {
    id: manifest.target_account_id,
    type: "non_member_executive",
    status: "active",
    memberId: null,
    parishId: target.parishId,
  },
  migrationsReconciled: true,
  vaultSecretConfigured: true,
  permissionCeiling: TD_BOOTSTRAP_PERMISSION_CEILING,
  operationIdAvailable: true,
  bootstrapUnused: true,
  conflictingAppointmentAbsent: true,
};

describe("Technical Director bootstrap manifest v2", () => {
  it("pins the bootstrap operator to the owner-confirmed TD email", () => {
    expect(TD_BOOTSTRAP_EMAIL).toBe("nwankwolinus9@gmail.com");
  });

  it("matches the database canonical field order and UTF-8 byte-length prefix encoding", () => {
    const sql = readFileSync(
      "supabase/migrations/20261201090000_non_member_executive_identity.sql",
      "utf8",
    );
    const block = sql.match(/foreach v_value in array array\[([\s\S]*?)\]\s*loop/i)?.[1];
    expect([...block!.matchAll(/p_manifest\s*->>\s*'([^']+)'/g)].map((m) => m[1])).toEqual(
      TD_BOOTSTRAP_FIELD_ORDER,
    );
    const bytes = canonicalTdBootstrapManifest(manifest, now, target);
    let offset = 0;
    for (const name of TD_BOOTSTRAP_FIELD_ORDER) {
      const field = Buffer.from(manifest[name], "utf8");
      expect(bytes.subarray(offset, offset + 4).readUInt32BE()).toBe(field.length);
      offset += 4;
      expect(bytes.subarray(offset, offset + field.length)).toEqual(field);
      offset += field.length;
    }
    expect(offset).toBe(bytes.length);
  });
  it("signs and verifies synthetic data and rejects tampering, wrong keys and malformed MACs", () => {
    const mac = signTdBootstrapManifest(manifest, key, now, target);
    expect(verifyTdBootstrapManifest(manifest, mac, key, now, target)).toBe(true);
    expect(
      verifyTdBootstrapManifest(
        { ...manifest, appointment_reference: "altered" },
        mac,
        key,
        now,
        target,
      ),
    ).toBe(false);
    expect(
      verifyTdBootstrapManifest(
        { ...manifest, permission_ceiling: "altered" },
        mac,
        key,
        now,
        target,
      ),
    ).toBe(false);
    expect(verifyTdBootstrapManifest(manifest, mac, Buffer.alloc(32, 7), now, target)).toBe(false);
    expect(verifyTdBootstrapManifest(manifest, undefined, key, now, target)).toBe(false);
    expect(verifyTdBootstrapManifest(manifest, "xyz", key, now, target)).toBe(false);
  });
  it("rejects unknown/missing fields, target drift, bad version, duplicate permissions and timestamps", () => {
    const valid: Record<string, unknown> = { ...manifest };
    for (const bad of [
      { ...valid, extra: true },
      (() => {
        const x = { ...valid } as Record<string, unknown>;
        delete x.operation_id;
        return x;
      })(),
      { ...valid, version: "v3" },
      { ...valid, target_auth_user_id: "20000000-0000-4000-8000-000000000002" },
      { ...valid, project_ref: "aaaaaaaaaaaaaaaaaaaa" },
      { ...valid, target_org_unit_id: "20000000-0000-4000-8000-000000000003" },
      { ...valid, target_account_type: "member" },
      { ...valid, permission_ceiling: "x" },
      { ...valid, issued_at: "2026-12-01T12:00:00Z" },
      { ...valid, expires_at: "2026-12-01T12:30:00.000Z" },
      { ...valid, expires_at: "2026-12-01T11:59:00.000Z" },
      { ...valid, permission_ceiling: "x,x" },
      { ...valid, appointment_reference: "president:synthetic-appointment-approval" },
    ])
      expect(
        () =>
          createTdBootstrapManifestSchema(target).parse(bad) &&
          parseTdBootstrapManifest(bad, now, target),
      ).toThrow();
  });
});

describe("TD bootstrap execution boundary", () => {
  it("fails closed on each unverified precondition", () => {
    assertTdBootstrapPreflight(manifest, preflight, target);
    for (const override of [
      { projectRef: "wrong" },
      { appEnv: "production" },
      { identity: { ...preflight.identity, confirmed: false } },
      { identity: { ...preflight.identity, email: "wrong@example.test" } },
      { identity: { ...preflight.identity, blocked: true } },
      { account: { ...preflight.account, status: "pending_activation" } },
      { account: { ...preflight.account, type: "member" } },
      { account: { ...preflight.account, memberId: "x" } },
      { migrationsReconciled: false },
      { vaultSecretConfigured: false },
      { permissionCeiling: "broader" },
      { operationIdAvailable: false },
      { bootstrapUnused: false },
      { conflictingAppointmentAbsent: false },
    ])
      expect(() =>
        assertTdBootstrapPreflight(
          manifest,
          { ...preflight, ...override } as typeof preflight,
          target,
        ),
      ).toThrow();
  });
  it("requires explicit confirmation and calls only the TD bootstrap backend after preflight", async () => {
    const calls: string[] = [];
    const backend: TdBootstrapBackend = {
      inspect: async () => {
        calls.push("inspect");
        return preflight;
      },
      execute: async () => {
        calls.push("td-bootstrap");
        return "synthetic-appointment-id";
      },
      verifyResult: async () => {
        calls.push("verify-result");
        return true;
      },
    };
    const provider = {
      withKey: async <T>(fn: (value: Buffer) => T | Promise<T>) => fn(Buffer.from(key)),
    };
    await expect(
      executeTdBootstrap(manifest, "yes", backend, provider, now, target),
    ).rejects.toThrow(/confirmation/);
    expect(calls).toEqual(["inspect"]);
    const result = await executeTdBootstrap(
      manifest,
      `EXECUTE TD BOOTSTRAP ${manifest.operation_id}`,
      backend,
      provider,
      now,
      target,
    );
    expect(result.verified).toBe(true);
    expect(calls).toEqual(["inspect", "inspect", "td-bootstrap", "verify-result"]);
    expect(calls).not.toContain("platform-admin");
  });
});
