import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, type Db, freshDb } from "../support/db";

const ownerUid = "5cb21e18-b2db-4729-a981-d080b52f936c";
const email = "nwankwolinus9@gmail.com";
const projectRef = "crfcglxcsnmeovnipnko";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const permissionCeiling = [
  "executive.contingency.activate",
  "executive.permission.grant",
  "executive.permission.revoke",
  "executive.role.assign",
  "executive.role.revoke",
  "membership_application.approve",
  "membership_application.details.read",
  "membership_application.guidance_consent.evidence.read",
  "membership_application.queue.read",
  "membership_application.reject",
  "membership_application.safeguarding.read",
  "membership_review_security_audit.read",
];
let db: Db;

async function activate(actorUid = ownerUid, operationId = randomUUID()) {
  return as(db, "service_role", null, () =>
    db.query<{
      account_id: string;
      appointment_id: string;
      account_type: string;
      account_status: string;
      member_id: string | null;
      scope_id: string;
      permission_codes: string[];
      idempotent: boolean;
    }>(`select * from public.activate_initial_technical_director_as_owner($1,$2,$3)`, [
      actorUid,
      projectRef,
      operationId,
    ]),
  );
}

beforeAll(async () => {
  db = await freshDb();
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) values ($1,$2,clock_timestamp())",
    [ownerUid, email],
  );
}, 60_000);

afterAll(async () => db.close());

describe("owner-authorised Technical Admin activation", () => {
  it("rejects direct browser invocation and a mismatched designated owner", async () => {
    await expect(
      as(db, "authenticated", ownerUid, () =>
        db.query("select * from public.activate_initial_technical_director_as_owner($1,$2,$3)", [
          ownerUid,
          projectRef,
          randomUUID(),
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      as(db, "authenticated", ownerUid, () =>
        db.query(
          "select owner_auth_user_id from identity_private.technical_director_bootstrap_subject",
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(activate("00000000-0000-4000-8000-000000000000")).rejects.toThrow(
      "Technical Director owner activation rejected.",
    );
    await expect(
      as(db, "authenticated", ownerUid, () =>
        db.query("select * from public.verify_initial_technical_director_owner_activation($1,$2)", [
          ownerUid,
          projectRef,
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      as(db, "service_role", null, () =>
        db.query("select * from public.activate_initial_technical_director_as_owner($1,$2,$3)", [
          ownerUid,
          "wrong-project-reference",
          randomUUID(),
        ]),
      ),
    ).rejects.toThrow("Technical Director owner activation rejected.");
  });

  it("rolls provisioning and activation back when Vault signing material is unavailable", async () => {
    await expect(activate()).rejects.toThrow("Technical Director owner activation rejected.");
    expect(
      (await db.query("select id from public.user_accounts where auth_user_id=$1", [ownerUid]))
        .rows,
    ).toEqual([]);
    expect(
      (
        await db.query<{ count: number }>(
          "select operation_id from identity_private.application_identity_provisioning_operations where auth_user_id=$1",
          [ownerUid],
        )
      ).rows,
    ).toEqual([]);
    expect((await db.query("select id from public.members")).rows).toEqual([]);
  });

  it("provisions, activates, bootstraps and verifies exactly twelve parish grants", async () => {
    const testKey = Buffer.from("synthetic-owner-activation-key-32-bytes", "utf8");
    await db.query("insert into vault.decrypted_secrets(name,decrypted_secret) values ($1,$2)", [
      "cyon-technical-director-bootstrap-v1",
      JSON.stringify({ project_ref: projectRef, hmac_key_base64: testKey.toString("base64") }),
    ]);

    const operationId = randomUUID();
    const application = await db.query<{ id: string }>(
      `insert into membership_private.applications
       (applicant_auth_id, org_unit_id, status, submitted_at)
       values ($1,$2,'submitted',now()) returning id`,
      [ownerUid, parishId],
    );
    const result = await activate(ownerUid, operationId);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      account_type: "non_member_executive",
      account_status: "active",
      member_id: null,
      scope_id: parishId,
      permission_codes: permissionCeiling,
      idempotent: false,
    });

    const repeated = await activate(ownerUid, operationId);
    expect(repeated.rows).toHaveLength(1);
    expect(repeated.rows[0]).toMatchObject({
      account_id: result.rows[0]!.account_id,
      appointment_id: result.rows[0]!.appointment_id,
      permission_codes: permissionCeiling,
      idempotent: true,
    });

    const account = await db.query(
      "select account_type,account_status,member_id from public.user_accounts where auth_user_id=$1",
      [ownerUid],
    );
    expect(account.rows).toEqual([
      { account_type: "non_member_executive", account_status: "active", member_id: null },
    ]);
    expect((await db.query("select id from public.members")).rows).toEqual([]);
    expect(
      (
        await db.query<{ status: string }>(
          "select status from membership_private.applications where id=$1",
          [application.rows[0]!.id],
        )
      ).rows,
    ).toEqual([{ status: "submitted" }]);
    expect(
      (
        await db.query<{ count: number }>(
          `select count(*)::int as count from authorization_private.platform_role_assignments pra
           join public.user_accounts ua on ua.id=pra.account_id
           where ua.auth_user_id=$1 and pra.role_code='PLATFORM_ADMIN' and pra.revoked_at is null`,
          [ownerUid],
        )
      ).rows[0]?.count,
    ).toBe(0);
    expect(
      (
        await as(db, "authenticated", ownerUid, () =>
          db.query<{ current_user_is_platform_admin: boolean }>(
            "select public.current_user_is_platform_admin()",
          ),
        )
      ).rows[0]?.current_user_is_platform_admin,
    ).toBe(false);
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int as count from authorization_private.executive_appointments where account_id=$1 and position_code='technical_director' and org_unit_id=$2 and revoked_at is null",
          [result.rows[0]!.account_id, parishId],
        )
      ).rows[0]?.count,
    ).toBe(1);
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int as count from authorization_private.executive_permission_grants where appointment_id=$1 and revoked_at is null",
          [result.rows[0]!.appointment_id],
        )
      ).rows[0]?.count,
    ).toBe(12);
    await expect(
      db.query(
        "delete from authorization_private.executive_position_permission_ceiling where position_code='technical_director'",
      ),
    ).rejects.toThrow("Technical Director permission ceiling is immutable");

    const verified = await as(db, "service_role", null, () =>
      db.query("select * from public.verify_initial_technical_director_owner_activation($1,$2)", [
        ownerUid,
        projectRef,
      ]),
    );
    expect(verified.rows[0]).toMatchObject({
      owner_auth_user_id: ownerUid,
      target_auth_user_id: ownerUid,
      target_email: email,
      auth_identity_confirmed: true,
      account_type: "non_member_executive",
      account_status: "active",
      member_id: null,
      position_code: "technical_director",
      scope_id: parishId,
      permission_codes: permissionCeiling,
      bootstrap_consumed: true,
      provisioning_history_present: true,
      activation_history_present: true,
      authority_history_present: true,
      owner_audit_present: true,
    });
  });
});
