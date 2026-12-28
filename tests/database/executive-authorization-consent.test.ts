import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, type Db, freshDb, seed } from "../support/db";

const bootstrapKey = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");
const projectRef = "crfcglxcsnmeovnipnko";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const tdPermissionCeiling =
  "executive.role.assign,executive.role.revoke,executive.permission.grant,executive.permission.revoke,executive.contingency.activate,membership_application.guidance_consent.evidence.read,membership_application.safeguarding.read,membership_review_security_audit.read";

type Person = Awaited<ReturnType<typeof seed.person>>;
type ExecutiveIdentity = { authUserId: string; accountId: string };
let db: Db;
let td: ExecutiveIdentity;
let secretary: Person;
let president: Person;
let pro: Person;
let secretaryConsentGrantId: string;

function manifestFor(person: ExecutiveIdentity) {
  const issuedAt = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  return {
    version: "cyon-technical-director-bootstrap/v2",
    project_ref: projectRef,
    operation_id: randomUUID(),
    target_auth_user_id: person.authUserId,
    target_account_id: person.accountId,
    target_account_type: "non_member_executive",
    target_org_unit_id: parishId,
    appointment_reference: "synthetic-appointed-technical-director",
    owner_confirmation_reference: "synthetic-owner-confirmation",
    identity_verification_reference: "synthetic-identity-verification",
    issued_at: issuedAt,
    expires_at: new Date(Date.parse(issuedAt) + 5 * 60_000).toISOString(),
    permission_ceiling: tdPermissionCeiling,
  };
}

function manifestBytes(manifest: ReturnType<typeof manifestFor>) {
  const keys = [
    "version",
    "project_ref",
    "operation_id",
    "target_auth_user_id",
    "target_account_id",
    "target_account_type",
    "target_org_unit_id",
    "appointment_reference",
    "owner_confirmation_reference",
    "identity_verification_reference",
    "issued_at",
    "expires_at",
    "permission_ceiling",
  ] as const;
  const parts: Buffer[] = [];
  for (const key of keys) {
    const value = Buffer.from(manifest[key], "utf8");
    const length = Buffer.alloc(4);
    length.writeInt32BE(value.byteLength);
    parts.push(length, value);
  }
  return Buffer.concat(parts);
}

async function bootstrap(person: ExecutiveIdentity, mac?: string) {
  const manifest = manifestFor(person);
  const signature =
    mac ?? createHmac("sha256", bootstrapKey).update(manifestBytes(manifest)).digest("hex");
  expect(
    (
      await db.query<{ kind: string }>("select jsonb_typeof($1::jsonb) as kind", [
        JSON.stringify(manifest),
      ])
    ).rows[0]?.kind,
  ).toBe("object");
  const sqlBytes = await db.query<{ bytes: string }>(
    "select encode(authorization_private.bootstrap_manifest_bytes($1::jsonb),'hex') as bytes",
    [JSON.stringify(manifest)],
  );
  expect(sqlBytes.rows[0]?.bytes).toBe(manifestBytes(manifest).toString("hex"));
  return as(db, "service_role", null, () =>
    db.query<{ bootstrap_initial_technical_director: string }>(
      "select public.bootstrap_initial_technical_director($1::jsonb,$2) as bootstrap_initial_technical_director",
      [JSON.stringify(manifest), signature],
    ),
  );
}

async function assignAndGrant(
  actor: Pick<Person, "authUserId" | "accountId">,
  target: Person,
  position: string,
  permissions: string[],
) {
  await as(db, "authenticated", actor.authUserId, async () => {
    await db.query("select public.assign_cyon_executive_role($1,$2,$3,$4)", [
      target.accountId,
      position,
      parishId,
      `synthetic-appointment-${position}`,
    ]);
    for (const permission of permissions) {
      const result = await db.query<{ grant_cyon_executive_permission: string }>(
        "select public.grant_cyon_executive_permission($1,$2,$3,$4,null) as grant_cyon_executive_permission",
        [target.accountId, permission, parishId, `synthetic-grant-${permission}`],
      );
      if (permission === "membership_application.guidance_consent.verify") {
        secretaryConsentGrantId = result.rows[0]!.grant_cyon_executive_permission;
      }
    }
  });
}

beforeAll(async () => {
  db = await freshDb();
  await db.query("insert into vault.decrypted_secrets(name,decrypted_secret) values ($1,$2)", [
    "cyon-technical-director-bootstrap-v1",
    JSON.stringify({ project_ref: projectRef, hmac_key_base64: bootstrapKey.toString("base64") }),
  ]);
  expect(
    (
      await db.query<{ kind: string }>(
        "select jsonb_typeof(decrypted_secret::jsonb) as kind from vault.decrypted_secrets where name=$1",
        ["cyon-technical-director-bootstrap-v1"],
      )
    ).rows[0]?.kind,
  ).toBe("object");
  const parish = await db.query<{ id: string; unit_type: string; name: string }>(
    "select id, unit_type, name from public.org_units where id=$1",
    [parishId],
  );
  expect(parish.rows).toEqual([
    { id: parishId, unit_type: "parish", name: "SS Joachim and Anne Catholic Church, Ijegun" },
  ]);

  const tdAuthUserId = "5cb21e18-b2db-4729-a981-d080b52f936c";
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) values ($1,$2,clock_timestamp())",
    [tdAuthUserId, "nwankwolinus9@gmail.com"],
  );
  const provisionedTd = await as(db, "service_role", null, () =>
    db.query<{ account_id: string }>(
      "select account_id from public.provision_non_member_executive_account($1,$2,$3,$4,$5,$6,$7)",
      [
        tdAuthUserId,
        "nwankwolinus9@gmail.com",
        parishId,
        projectRef,
        randomUUID(),
        "synthetic-owner-approval",
        "synthetic-identity-verification",
      ],
    ),
  );
  const tdAccountId = provisionedTd.rows[0]!.account_id;
  await as(db, "service_role", null, () =>
    db.query("select * from public.activate_non_member_executive_account($1,$2,$3,$4,$5,$6,$7)", [
      tdAuthUserId,
      tdAccountId,
      parishId,
      projectRef,
      randomUUID(),
      "synthetic-activation-approval",
      "synthetic-identity-verification",
    ]),
  );
  td = { authUserId: tdAuthUserId, accountId: tdAccountId };
  secretary = await seed.person(db, { account: "active", membership: "active" });
  president = await seed.person(db, { account: "active", membership: "active" });
  pro = await seed.person(db, { account: "active", membership: "active" });

  await expect(bootstrap(td, "0".repeat(64))).rejects.toThrow(
    "Technical Director bootstrap rejected.",
  );
  const nullMacManifest = manifestFor(td);
  await expect(
    as(db, "service_role", null, () =>
      db.query("select public.bootstrap_initial_technical_director($1::jsonb,null)", [
        JSON.stringify(nullMacManifest),
      ]),
    ),
  ).rejects.toThrow("Technical Director bootstrap rejected.");
  const wrongBootstrapSubject = await seed.person(db, { account: "active", membership: "active" });
  await expect(bootstrap(wrongBootstrapSubject)).rejects.toThrow(
    "Technical Director bootstrap rejected.",
  );
  await bootstrap(td);
  await assignAndGrant(td, secretary, "secretary", [
    "membership_application.guidance_consent.verify",
    "membership_application.guidance_consent.evidence.read",
    "membership_application.guidance_consent.status.read",
  ]);
  await assignAndGrant(td, president, "president", [
    "executive.permission.grant",
    "executive.permission.revoke",
    "membership_application.guidance_consent.evidence.read",
    "membership_application.guidance_consent.status.read",
    "membership_review_security_audit.read",
  ]);
  await assignAndGrant(td, pro, "pro", ["membership_application.guidance_consent.status.read"]);
}, 60_000);

afterAll(async () => db.close());

describe("parish-scoped CYON executive authorization and consent access", () => {
  it("binds the canonical parish and bootstrap to an existing identity without creating it", async () => {
    const rows = await db.query<{
      account_count: number;
      member_count: number;
      role_count: number;
    }>(
      `
      select
        (select count(*)::int from public.user_accounts where auth_user_id=$1) as account_count,
        (select count(*)::int from public.members where id=$2) as member_count,
        (select count(*)::int from authorization_private.executive_appointments where position_code='technical_director' and revoked_at is null) as role_count
    `,
      [td.authUserId, "00000000-0000-4000-8000-000000000000"],
    );
    expect(rows.rows[0]).toEqual({ account_count: 1, member_count: 0, role_count: 1 });
    expect(
      (
        await as(db, "authenticated", td.authUserId, () =>
          db.query<{ allowed: boolean }>(
            "select public.can_read_membership_application_review_queue() as allowed",
          ),
        )
      ).rows[0]?.allowed,
    ).toBe(true);
    const bootstrapRecord = await db.query<{
      target_auth_user_id: string;
      target_account_id: string;
      scope_id: string;
      project_ref: string;
      owner_confirmation_reference: string;
      identity_verification_reference: string;
    }>(
      `select target_auth_user_id, target_account_id, scope_id, project_ref,
              owner_confirmation_reference, identity_verification_reference
       from authorization_private.technical_director_bootstrap_operations`,
    );
    expect(bootstrapRecord.rows).toEqual([
      {
        target_auth_user_id: td.authUserId,
        target_account_id: td.accountId,
        scope_id: parishId,
        project_ref: projectRef,
        owner_confirmation_reference: "synthetic-owner-confirmation",
        identity_verification_reference: "synthetic-identity-verification",
      },
    ]);
    await expect(bootstrap(td)).rejects.toThrow("Technical Director bootstrap rejected.");
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query("select public.bootstrap_initial_technical_director('{}'::jsonb,'')"),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("rejects unauthenticated, self-grant, and unappointed permission escalation", async () => {
    await expect(
      as(db, "authenticated", null, () =>
        db.query("select public.assign_cyon_executive_role($1,'secretary',$2,'test')", [
          secretary.accountId,
          parishId,
        ]),
      ),
    ).rejects.toThrow(/denied/i);
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select public.grant_cyon_executive_permission($1,'membership_application.approve',$2,'self-grant',null)",
          [secretary.accountId, parishId],
        ),
      ),
    ).rejects.toThrow(/denied/i);
    const unassigned = await seed.person(db, { account: "active", membership: "active" });
    await expect(
      as(db, "authenticated", unassigned.authUserId, () =>
        db.query("select public.get_application_guidance_consent_gate(gen_random_uuid())"),
      ),
    ).rejects.toThrow(/denied/i);
  });

  it("limits President delegation and blocks cross-parish access", async () => {
    const otherParish = await seed.orgUnit(db, "parish", "Synthetic Other Parish");
    const otherPerson = await seed.person(db, {
      orgUnitId: otherParish,
      account: "active",
      membership: "active",
    });
    await expect(
      as(db, "authenticated", president.authUserId, () =>
        db.query(
          "select public.grant_cyon_executive_permission($1,'membership_application.approve',$2,'cross-parish',null)",
          [secretary.accountId, otherParish],
        ),
      ),
    ).rejects.toThrow(/denied/i);
    await expect(
      as(db, "authenticated", president.authUserId, () =>
        db.query(
          "select public.grant_cyon_executive_permission($1,'executive.permission.grant',$2,'transitive-delegation',null)",
          [secretary.accountId, parishId],
        ),
      ),
    ).rejects.toThrow(/denied/i);
    const app = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id,org_unit_id,status,submitted_at,guidance_consent_required)
       values ($1,$2,'submitted',now(),true) returning id`,
      [otherPerson.authUserId, otherParish],
    );
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select public.verify_application_guidance_consent($1,'verified','opaque-ref',$2)",
          [app.rows[0]!.id, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/denied/i);
  });

  it("allows only a parish-authorized Secretary to verify consent and safely replays identical operations", async () => {
    const applicant = await seed.authUser(db);
    const app = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id,org_unit_id,status,submitted_at,guidance_consent_required)
       values ($1,$2,'submitted',now(),true) returning id`,
      [applicant, parishId],
    );
    const applicationId = app.rows[0]!.id;
    const operationId = randomUUID();

    await expect(
      as(db, "authenticated", pro.authUserId, () =>
        db.query(
          "select * from public.verify_application_guidance_consent($1,'verified','synthetic-ref',$2)",
          [applicationId, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/denied/i);

    const verified = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{ status: string; verified_at: string }>(
        "select * from public.verify_application_guidance_consent($1,'verified','synthetic-evidence-ref',$2)",
        [applicationId, operationId],
      ),
    );
    expect(verified.rows[0]?.status).toBe("verified");
    expect(Date.parse(verified.rows[0]!.verified_at)).toBeGreaterThan(0);

    const replay = await as(db, "authenticated", secretary.authUserId, () =>
      db.query(
        "select * from public.verify_application_guidance_consent($1,'verified','synthetic-evidence-ref',$2)",
        [applicationId, operationId],
      ),
    );
    expect(replay.rows).toEqual(verified.rows);
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select * from public.verify_application_guidance_consent($1,'rejected','different-ref',$2)",
          [applicationId, operationId],
        ),
      ),
    ).rejects.toThrow(/conflict/i);

    const evidence = await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.read_application_guidance_consent_evidence($1)", [
        applicationId,
      ]),
    );
    expect(evidence.rows).toHaveLength(1);
    expect(evidence.rows[0]).toMatchObject({
      evidence_reference: "synthetic-evidence-ref",
      recorded_by_auth_user_id: secretary.authUserId,
    });
    await expect(
      as(db, "authenticated", pro.authUserId, () =>
        db.query("select * from public.read_application_guidance_consent_evidence($1)", [
          applicationId,
        ]),
      ),
    ).rejects.toThrow(/denied/i);

    const gate = await as(db, "authenticated", pro.authUserId, () =>
      db.query<{ get_application_guidance_consent_gate: string }>(
        "select public.get_application_guidance_consent_gate($1)",
        [applicationId],
      ),
    );
    expect(gate.rows[0]?.get_application_guidance_consent_gate).toBe("clear");
  });

  it("keeps approval fail-closed and immediately applies grant revocation", async () => {
    const applicant = await seed.authUser(db);
    const app = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id,org_unit_id,status,submitted_at,guidance_consent_required)
       values ($1,$2,'submitted',now(),true) returning id`,
      [applicant, parishId],
    );
    await expect(
      db.query(
        "update membership_private.applications set status='approved',screening_outcome='not_duplicate' where id=$1",
        [app.rows[0]!.id],
      ),
    ).rejects.toThrow("eligibility_assertion_unavailable");

    await as(db, "authenticated", td.authUserId, () =>
      db.query("select public.revoke_cyon_executive_permission($1,'synthetic-revocation')", [
        secretaryConsentGrantId,
      ]),
    );
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select * from public.verify_application_guidance_consent($1,'verified','synthetic-ref',$2)",
          [app.rows[0]!.id, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/denied/i);
    const history = await db.query<{ event_type: string }>(
      "select event_type from authorization_private.executive_authority_history where permission_grant_id=$1 order by occurred_at,id",
      [secretaryConsentGrantId],
    );
    expect(history.rows.map((row) => row.event_type)).toEqual([
      "permission_granted",
      "permission_revoked",
    ]);
  });

  it("denies direct authority and audit table access to application roles", async () => {
    for (const role of ["anon", "authenticated", "service_role"] as const) {
      await expect(
        as(db, role, secretary.authUserId, () =>
          db.query("select * from authorization_private.executive_permission_grants"),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        as(db, role, secretary.authUserId, () =>
          db.query("select * from authorization_private.authorization_audit"),
        ),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("grants the renamed Technical Admin membership review and decision authority", async () => {
    const activeTd = await db.query<{ account_id: string }>(
      `select account_id from authorization_private.executive_appointments
       where position_code='technical_director' and revoked_at is null`,
    );
    expect(activeTd.rows).toHaveLength(1);
    const required = [
      "membership_application.queue.read",
      "membership_application.details.read",
      "membership_application.approve",
      "membership_application.reject",
    ];
    const grants = await db.query<{ permission_code: string }>(
      `select g.permission_code
       from authorization_private.executive_permission_grants g
       where g.appointment_id=(select id from authorization_private.executive_appointments
                               where position_code='technical_director' and revoked_at is null)
         and g.revoked_at is null
         and g.permission_code=any($1::text[])`,
      [required],
    );
    expect(grants.rows.map((row) => row.permission_code).sort()).toEqual(required.sort());

    const applicant = await seed.authUser(db);
    const application = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id,org_unit_id,status,submitted_at)
       values ($1,$2,'submitted',now()) returning id`,
      [applicant, parishId],
    );
    const applicationId = application.rows[0]!.id;
    expect(
      (
        await as(db, "authenticated", td.authUserId, () =>
          db.query<{ can_read: boolean }>(
            "select public.can_read_membership_application_review_queue() as can_read",
          ),
        )
      ).rows[0]?.can_read,
    ).toBe(true);

    const rejected = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ decision_id: string }>(
        "select * from public.decide_membership_application($1,'rejected',null,null,'Not eligible in current parish review','synthetic-evidence',$2,null)",
        [applicationId, randomUUID()],
      ),
    );
    expect(rejected.rows).toHaveLength(1);
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query(
          "select * from public.decide_membership_application($1,'rejected',null,null,'Duplicate rejection','synthetic-evidence',$2,null)",
          [applicationId, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/application_not_decidable/i);
  });

  it("executes TD governance projections and role/permission lifecycle through existing audited RPCs", async () => {
    const emailCol = await db.query<{ data_type: string; character_maximum_length: number }>(
      `select data_type, character_maximum_length
       from information_schema.columns
       where table_schema='auth' and table_name='users' and column_name='email'`,
    );
    expect(emailCol.rows[0]).toEqual({
      data_type: "character varying",
      character_maximum_length: 255,
    });

    const target = await seed.person(db, { account: "active", membership: "active" });
    const targets = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ account_id: string; email: string; email_pg_type: string }>(
        "select account_id, email, pg_typeof(email)::text as email_pg_type from public.list_technical_director_governance_targets($1,null,50)",
        [parishId],
      ),
    );
    expect(targets.rows).toContainEqual(
      expect.objectContaining({
        account_id: target.accountId,
        email: expect.any(String),
        email_pg_type: "text",
      }),
    );
    await expect(
      as(db, "authenticated", pro.authUserId, () =>
        db.query("select * from public.list_technical_director_governance_targets($1,null,50)", [
          parishId,
        ]),
      ),
    ).rejects.toThrow(/denied/i);
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query(
          "select * from public.list_technical_director_governance_targets('00000000-0000-4000-8000-000000000099'::uuid,null,50)",
        ),
      ),
    ).rejects.toThrow(/denied/i);
    for (const invalidLimit of [null, 0, 101]) {
      await expect(
        as(db, "authenticated", td.authUserId, () =>
          db.query("select * from public.list_technical_director_governance_targets($1,null,$2)", [
            parishId,
            invalidLimit,
          ]),
        ),
      ).rejects.toThrow(/denied/i);
    }
    const minLimit = await as(db, "authenticated", td.authUserId, () =>
      db.query("select * from public.list_technical_director_governance_targets($1,null,1)", [
        parishId,
      ]),
    );
    expect(minLimit.rows.length).toBe(1);
    const maxLimit = await as(db, "authenticated", td.authUserId, () =>
      db.query("select * from public.list_technical_director_governance_targets($1,null,100)", [
        parishId,
      ]),
    );
    expect(maxLimit.rows.length).toBeGreaterThanOrEqual(1);
    expect(maxLimit.rows.length).toBeLessThanOrEqual(100);
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query(
          "select public.assign_cyon_executive_role($1,'president',$2,'synthetic-self-assignment')",
          [td.accountId, parishId],
        ),
      ),
    ).rejects.toThrow(/denied/i);
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query(
          "select public.assign_cyon_executive_role($1,'technical_director',$2,'synthetic-prohibited-td')",
          [target.accountId, parishId],
        ),
      ),
    ).rejects.toThrow(/denied/i);

    const appointment = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ assign_cyon_executive_role: string }>(
        "select public.assign_cyon_executive_role($1,'secretary',$2,'synthetic-governance-role') as assign_cyon_executive_role",
        [target.accountId, parishId],
      ),
    );
    const appointmentId = appointment.rows[0]!.assign_cyon_executive_role;
    const grant = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ grant_cyon_executive_permission: string }>(
        "select public.grant_cyon_executive_permission($1,'membership_application.guidance_consent.evidence.read',$2,'synthetic-governance-grant',null) as grant_cyon_executive_permission",
        [target.accountId, parishId],
      ),
    );
    const grantId = grant.rows[0]!.grant_cyon_executive_permission;

    const liveTarget = await as(db, "authenticated", td.authUserId, () =>
      db.query<{
        account_id: string;
        position_code: string;
        permission_grants: Array<{ permission_code: string }>;
      }>(
        "select account_id, position_code, permission_grants from public.list_technical_director_governance_targets($1,$2,50)",
        [parishId, null],
      ),
    );
    const live = liveTarget.rows.find((row) => row.account_id === target.accountId);
    expect(live?.position_code).toBe("secretary");
    expect(live?.permission_grants).toContainEqual(
      expect.objectContaining({
        permission_code: "membership_application.guidance_consent.evidence.read",
      }),
    );

    await as(db, "authenticated", td.authUserId, () =>
      db.query("select public.revoke_cyon_executive_permission($1,'synthetic-governance-revoke')", [
        grantId,
      ]),
    );
    await as(db, "authenticated", td.authUserId, () =>
      db.query("select public.revoke_cyon_executive_role($1,'synthetic-governance-role-revoke')", [
        appointmentId,
      ]),
    );
    const revokedTarget = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ account_id: string; position_code: string | null; permission_grants: unknown[] }>(
        "select account_id, position_code, permission_grants from public.list_technical_director_governance_targets($1,$2,50)",
        [parishId, null],
      ),
    );
    const revoked = revokedTarget.rows.find((row) => row.account_id === target.accountId);
    expect(revoked).toBeDefined();
    expect(revoked?.permission_grants).toEqual([]);
  });

  it("isolates protected safeguarding reads and paginates read-only authorization audit", async () => {
    const applicant = await seed.authUser(db);
    const application = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id,org_unit_id,status,submitted_at)
       values ($1,$2,'submitted',now()) returning id`,
      [applicant, parishId],
    );
    const applicationId = application.rows[0]!.id;
    await db.query(
      `insert into membership_private.safeguarding_records(
         application_id, org_unit_id, category, summary, recorded_by_auth_user_id
       ) values ($1,$2,'minor_protection','Synthetic purpose-limited safeguarding metadata',$3)`,
      [applicationId, parishId, td.authUserId],
    );

    const safeguarding = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ category: string; summary: string }>(
        "select category, summary from public.read_membership_application_safeguarding($1,50)",
        [applicationId],
      ),
    );
    expect(safeguarding.rows).toEqual([
      {
        category: "minor_protection",
        summary: "Synthetic purpose-limited safeguarding metadata",
      },
    ]);
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query("select * from public.read_membership_application_safeguarding($1,50)", [
          applicationId,
        ]),
      ),
    ).rejects.toThrow(/denied/i);

    const audit = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ action_code: string }>(
        "select action_code from public.read_membership_authorization_audit_page($1,null,null,10)",
        [parishId],
      ),
    );
    expect(audit.rows.length).toBeGreaterThan(0);
    expect(
      audit.rows.every((row) => row.action_code !== "membership_review_security_audit.read"),
    ).toBe(true);
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query("select * from public.read_membership_authorization_audit_page($1,null,null,10)", [
          parishId,
        ]),
      ),
    ).rejects.toThrow(/denied/i);
  });

  it("activates and revokes bounded platform contingency only for the TD", async () => {
    const platformAdmin = await seed.person(db, { account: "active", membership: "active" });
    await db.query(
      `insert into authorization_private.platform_role_assignments(
         account_id, role_code, scope_type, scope_id
       ) values ($1,'PLATFORM_ADMIN','platform',null)`,
      [platformAdmin.accountId],
    );
    const delegation = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ activate_platform_admin_contingency: string }>(
        `select public.activate_platform_admin_contingency(
           $1,$2,now(),now()+interval '1 hour',
           array['executive.permission.grant','executive.permission.revoke']::text[],
           array['membership_application.guidance_consent.evidence.read']::text[],
           'synthetic-owner-authorization','synthetic-platform-identity-verification'
         ) as activate_platform_admin_contingency`,
        [platformAdmin.accountId, parishId],
      ),
    );
    const delegationId = delegation.rows[0]!.activate_platform_admin_contingency;

    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query("select public.revoke_platform_admin_contingency($1,'unauthorized')", [
          delegationId,
        ]),
      ),
    ).rejects.toThrow(/denied/i);
    await as(db, "authenticated", td.authUserId, () =>
      db.query("select public.revoke_platform_admin_contingency($1,'synthetic-revocation')", [
        delegationId,
      ]),
    );
    const status = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ delegation_id: string; revoked_at: Date }>(
        "select delegation_id, revoked_at from public.get_platform_admin_contingency_status($1)",
        [parishId],
      ),
    );
    expect(status.rows[0]).toMatchObject({
      delegation_id: delegationId,
    });
    expect(status.rows[0]?.revoked_at).toBeInstanceOf(Date);
  });

  it("transfers Technical Admin authority only through predecessor-first atomic handover", async () => {
    const successor = await seed.person(db, { account: "active", membership: "active" });
    const transferred = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ transfer_technical_director: string }>(
        "select public.transfer_technical_director($1,$2,$3,$4,$5) as transfer_technical_director",
        [
          successor.accountId,
          parishId,
          "synthetic-successor-appointment",
          "synthetic-handover",
          "synthetic-identity-check",
        ],
      ),
    );
    const successorAppointment = transferred.rows[0]!.transfer_technical_director;
    const active = await db.query<{ account_id: string; id: string }>(
      "select account_id,id from authorization_private.executive_appointments where position_code='technical_director' and revoked_at is null",
    );
    expect(active.rows).toEqual([{ account_id: successor.accountId, id: successorAppointment }]);
    const history = await db.query<{ event_type: string; subject_account_id: string }>(
      `select event_type,subject_account_id from authorization_private.executive_authority_history
       where position_code='technical_director' and event_type in ('role_revoked','role_assigned') order by occurred_at,id`,
    );
    expect(history.rows.slice(-2)).toEqual([
      { event_type: "role_revoked", subject_account_id: td.accountId },
      { event_type: "role_assigned", subject_account_id: successor.accountId },
    ]);
    const target = await seed.person(db, { account: "active", membership: "active" });
    await as(db, "authenticated", successor.authUserId, () =>
      db.query(
        "select public.assign_cyon_executive_role($1,'other_executive',$2,'synthetic-successor-grant')",
        [target.accountId, parishId],
      ),
    );
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query(
          "select public.assign_cyon_executive_role($1,'other_executive',$2,'stale-authority')",
          [target.accountId, parishId],
        ),
      ),
    ).rejects.toThrow(/denied/i);
  });
});
