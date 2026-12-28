import { createHash, createHmac, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { as, freshDb, seed, type Db } from "../support/db";

const projectRef = "crfcglxcsnmeovnipnko";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const testHmacKey = Buffer.alloc(32, 0x42);

let db: Db = undefined!;

afterEach(async () => {
  const active = db;
  db = undefined!;
  if (active) await active.close();
});

function parishDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const v = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${v.year}-${v.month}-${v.day}`;
}

async function setup(options: { targetParishId?: string; pinnedProjectRef?: string | null } = {}) {
  const targetParishId = options.targetParishId ?? parishId;
  db = await freshDb();
  await db.query(
    "insert into vault.decrypted_secrets(name, decrypted_secret) values ('cyon-approval-eligibility-hmac-key', $1)",
    [testHmacKey.toString("base64")],
  );
  if (options.pinnedProjectRef) {
    await db.query(
      "insert into vault.decrypted_secrets(name, decrypted_secret) values ('cyon-project-ref', $1)",
      [options.pinnedProjectRef],
    );
  }
  if (targetParishId !== parishId) {
    const parent = await db.query<{ parent_id: string; parent_type: string }>(
      "select parent_id, parent_type from public.org_units where id=$1",
      [parishId],
    );
    await db.query(
      `insert into public.org_units(id, unit_type, name, parent_id, parent_type)
       values ($1, 'parish', 'Synthetic Second Parish', $2, $3)`,
      [targetParishId, parent.rows[0]!.parent_id, parent.rows[0]!.parent_type],
    );
  }
  const reviewer = await seed.person(db, {
    orgUnitId: targetParishId,
    account: "active",
    membership: "active",
  });
  const ap = await db.query<{ id: string }>(
    `insert into authorization_private.executive_appointments
       (account_id, position_code, org_unit_id, appointment_reference,
        assigned_by_auth_user_id, assigned_by_reference)
     values ($1,'secretary',$2,'synthetic-appt',$3,'authenticated-authorized-operation')
     returning id`,
    [reviewer.accountId, targetParishId, reviewer.authUserId],
  );
  for (const perm of [
    "membership_application.details.read",
    "membership_application.approve",
    "membership_application.reject",
  ]) {
    await db.query(
      `insert into authorization_private.executive_permission_grants
         (appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference)
       values ($1,$2,$3,'authenticated-authorized-operation',$4)`,
      [ap.rows[0]!.id, perm, reviewer.authUserId, `synthetic-${perm}`],
    );
  }
  return reviewer;
}

async function submitAndApprove(
  reviewerAuthId: string,
  applicantAuthId: string,
  opts: { email?: string; confirmed?: boolean; targetParishId?: string } = {},
) {
  const targetParishId = opts.targetParishId ?? parishId;
  const email = opts.email ?? `applicant-${randomUUID()}@example.invalid`;
  await db.query(
    `update auth.users set email=$2, email_confirmed_at=${opts.confirmed === false ? "null" : "now()"} where id=$1`,
    [applicantAuthId, email],
  );
  const draftId = (
    await db.query<{ id: string }>(
      `insert into membership_private.application_drafts
         (applicant_auth_id, org_unit_id, applicant_payload, active_step, last_activity_at, expires_at)
       values ($1,$2,'{}'::jsonb,9,now(),now()+interval '30 days') returning id`,
      [applicantAuthId, targetParishId],
    )
  ).rows[0]!.id;
  const photoId = randomUUID();
  await db.query(
    `insert into membership_private.application_photos
       (id, applicant_auth_id, draft_id, object_path, content_type, byte_size, state, verified_at)
     values ($1,$2,$3,$4,'image/jpeg',120,'draft',now())`,
    [photoId, applicantAuthId, draftId, `${applicantAuthId}/${draftId}/${photoId}.jpg`],
  );
  await db.query(
    "update membership_private.application_drafts set passport_photo_id=$2 where id=$1",
    [draftId, photoId],
  );
  const envelope = Buffer.from(
    JSON.stringify({
      v: 1,
      alg: "A256GCM",
      keyId: "test-key-v1",
      wrappedDek: { nonce: "testnonce12", ciphertext: "synthetic", tag: "synthetictag" },
      nonce: "testnonce12",
      ciphertext: "synthetic-ciphertext",
      tag: "synthetictag",
    }),
  );
  const submitted = await as(db, "service_role", null, () =>
    db.query<{ application_id: string }>(
      `select application_id from public.submit_membership_application_with_protected_dob_v2(
         $1,$2,'{"identity":{"firstName":"Auto","surname":"Provision"}}'::jsonb,
         $3,$4,$5,$6,true,false,$7,'test-key-v1',2::smallint
       )`,
      [
        applicantAuthId,
        targetParishId,
        createHash("sha256").update(randomUUID()).digest(),
        createHash("sha256").update(randomUUID()).digest(),
        randomUUID(),
        photoId,
        envelope,
      ],
    ),
  );
  const applicationId = submitted.rows[0]!.application_id;
  await as(db, "authenticated", reviewerAuthId, () =>
    db.query(
      "select public.record_membership_application_screening($1,'not_duplicate','synthetic',null,$2,null)",
      [applicationId, randomUUID()],
    ),
  );
  const decOp = randomUUID();
  const hashes = await db.query<{ dob_sha256: string; consent_sha256: string }>(
    `select encode(extensions.digest(dob_envelope,'sha256'),'hex') dob_sha256,
       membership_private.application_consent_snapshot_sha256($1) consent_sha256
     from membership_private.application_data where application_id=$1`,
    [applicationId],
  );
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      applicationId,
      reviewerAuthId,
      operationId: decOp,
      dobSha256: hashes.rows[0]!.dob_sha256,
      keyVersion: "test-key-v1",
      consentSha256: hashes.rows[0]!.consent_sha256,
      ageBand: "adult",
      evaluatedOn: parishDate(),
      issuedAt: now,
      expiresAt: now + 60,
      nonce: createHash("sha256").update(decOp).digest("hex").slice(0, 32),
    }),
  ).toString("base64url");
  const assertion = `${payload}.${createHmac("sha256", testHmacKey).update(payload, "ascii").digest("base64url")}`;
  const approved = await as(db, "authenticated", reviewerAuthId, () =>
    db.query<{ decision_id: string; member_id: string }>(
      "select * from public.decide_membership_application($1,'approved','new_member',null,'synthetic approval',null,$2,$3)",
      [applicationId, decOp, assertion],
    ),
  );
  return {
    applicationId,
    decisionId: approved.rows[0]!.decision_id,
    memberId: approved.rows[0]!.member_id,
    email,
  };
}

function callProvision(applicationId: string, actorAuthId: string, ref = projectRef) {
  return as(db, "service_role", null, () =>
    db.query<{
      application_id: string;
      account_id: string | null;
      provisioning_status: string;
      account_status: string | null;
      error_code: string | null;
      was_already_active: boolean;
    }>("select * from public.provision_approved_member_account($1,$2,$3)", [
      applicationId,
      actorAuthId,
      ref,
    ]),
  );
}

describe("automatic member account provisioning on approval", () => {
  it("records durable pending intent on approval, links and activates via existing RPCs, records audit/ledger, and grants no executive role", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const { applicationId, memberId } = await submitAndApprove(
      reviewer.authUserId,
      applicantAuthId,
    );

    const intent = await db.query<{ status: string; member_id: string }>(
      "select status, member_id from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    expect(intent.rows).toEqual([{ status: "pending", member_id: memberId }]);

    const res = await callProvision(applicationId, reviewer.authUserId);
    expect(res.rows[0]).toMatchObject({
      application_id: applicationId,
      provisioning_status: "active",
      account_status: "active",
      error_code: null,
      was_already_active: false,
    });
    const accountId = res.rows[0]!.account_id!;
    expect(accountId).toBeTruthy();

    const ops = await db.query<{ operation_type: string; account_status: string }>(
      "select operation_type, account_status from identity_private.application_identity_provisioning_operations where auth_user_id=$1 order by occurred_at",
      [applicantAuthId],
    );
    expect(ops.rows).toEqual([
      { operation_type: "account_linked", account_status: "pending_activation" },
      { operation_type: "account_activated", account_status: "active" },
    ]);

    const roles = await db.query(
      "select 1 from authorization_private.executive_appointments where account_id=$1",
      [accountId],
    );
    expect(roles.rows).toEqual([]);

    const audit = await db.query<{ actor_auth_id: string; outcome: string }>(
      "select actor_auth_id, outcome from membership_private.security_audit_events where target_application_id=$1 and action='membership_application.account_activated'",
      [applicationId],
    );
    expect(audit.rows).toEqual([{ actor_auth_id: reviewer.authUserId, outcome: "succeeded" }]);

    // Idempotent replay produces no duplicates and reports was_already_active = true.
    const replay = await callProvision(applicationId, reviewer.authUserId);
    expect(replay.rows[0]).toMatchObject({
      account_id: accountId,
      provisioning_status: "active",
      account_status: "active",
      was_already_active: true,
    });
    const counts = await db.query<{ accounts: number; ops: number }>(
      `select
         (select count(*)::int from public.user_accounts where auth_user_id=$1) accounts,
         (select count(*)::int from identity_private.application_identity_provisioning_operations where auth_user_id=$1) ops`,
      [applicantAuthId],
    );
    expect(counts.rows[0]).toEqual({ accounts: 1, ops: 2 });
  }, 60_000);

  it("activates an already-linked pending_activation account without duplicate linking", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const { applicationId, memberId, email } = await submitAndApprove(
      reviewer.authUserId,
      applicantAuthId,
    );

    const linked = await as(db, "service_role", null, () =>
      db.query<{ account_id: string }>(
        "select account_id from public.link_existing_auth_user_to_member($1,$2,$3,$4,$5,$6,'pre-link','pre-verify')",
        [applicantAuthId, email, memberId, parishId, projectRef, randomUUID()],
      ),
    );
    const res = await callProvision(applicationId, reviewer.authUserId);
    expect(res.rows[0]).toMatchObject({
      account_id: linked.rows[0]!.account_id,
      provisioning_status: "active",
      account_status: "active",
      was_already_active: false,
    });
    const ops = await db.query<{ operation_type: string }>(
      "select operation_type from identity_private.application_identity_provisioning_operations where auth_user_id=$1 order by occurred_at",
      [applicantAuthId],
    );
    expect(ops.rows).toEqual([
      { operation_type: "account_linked" },
      { operation_type: "account_activated" },
    ]);
  }, 60_000);

  it("blocks conflicting accounts linked to a different member and never reassigns them", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const otherMemberId = await seed.member(db, { orgUnitId: parishId, status: "active" });
    await seed.account(db, applicantAuthId, otherMemberId, "active");

    const { applicationId, memberId } = await submitAndApprove(
      reviewer.authUserId,
      applicantAuthId,
    );
    const res = await callProvision(applicationId, reviewer.authUserId);
    expect(res.rows[0]).toMatchObject({
      provisioning_status: "blocked_account_conflict",
      error_code: "account_conflict",
      account_id: null,
    });
    const acct = await db.query<{ member_id: string }>(
      "select member_id from public.user_accounts where auth_user_id=$1",
      [applicantAuthId],
    );
    expect(acct.rows[0]?.member_id).toBe(otherMemberId);
    expect(acct.rows[0]?.member_id).not.toBe(memberId);
  }, 60_000);

  it("preserves approval when email is unconfirmed, then activates cleanly after confirmation", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId, {
      confirmed: true,
    });
    await db.query("update auth.users set email_confirmed_at=null where id=$1", [applicantAuthId]);

    const blocked = await callProvision(applicationId, reviewer.authUserId);
    expect(blocked.rows[0]).toMatchObject({
      provisioning_status: "blocked_unconfirmed_email",
      error_code: "email_not_confirmed",
      account_id: null,
    });
    const appStatus = await db.query<{ status: string }>(
      "select status from membership_private.applications where id=$1",
      [applicationId],
    );
    expect(appStatus.rows[0]?.status).toBe("approved");

    await db.query("update auth.users set email_confirmed_at=now() where id=$1", [applicantAuthId]);
    const recovered = await callProvision(applicationId, reviewer.authUserId);
    expect(recovered.rows[0]).toMatchObject({
      provisioning_status: "active",
      account_status: "active",
      error_code: null,
    });
  }, 60_000);

  it("recovers cleanly when activation fails after link succeeds", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId);

    await db.exec(`
      create function identity_private.test_fail_once_activate() returns trigger language plpgsql as $$
      begin
        if new.operation_type = 'account_activated' then
          raise exception 'synthetic activation failure';
        end if;
        return new;
      end $$;
      create trigger test_fail_once_activate
        before insert on identity_private.application_identity_provisioning_operations
        for each row execute function identity_private.test_fail_once_activate();
    `);

    const partial = await callProvision(applicationId, reviewer.authUserId);
    expect(partial.rows[0]).toMatchObject({
      provisioning_status: "failed",
      account_status: "pending_activation",
      error_code: "activation_failed",
    });
    const linkedAccountId = partial.rows[0]!.account_id!;
    expect(linkedAccountId).toBeTruthy();

    await db.exec(
      "drop trigger test_fail_once_activate on identity_private.application_identity_provisioning_operations",
    );
    await db.exec("drop function identity_private.test_fail_once_activate()");

    const retry = await callProvision(applicationId, reviewer.authUserId);
    expect(retry.rows[0]).toMatchObject({
      account_id: linkedAccountId,
      provisioning_status: "active",
      account_status: "active",
      error_code: null,
    });
    const ops = await db.query<{ operation_type: string }>(
      "select operation_type from identity_private.application_identity_provisioning_operations where auth_user_id=$1 order by occurred_at",
      [applicantAuthId],
    );
    expect(ops.rows).toEqual([
      { operation_type: "account_linked" },
      { operation_type: "account_activated" },
    ]);
  }, 60_000);

  it("denies client roles, self-provisioning, unauthorized actors, and mismatched project scope", async () => {
    const reviewer = await setup({ pinnedProjectRef: projectRef });
    const unauthorized = await seed.authUser(db);
    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId);

    for (const role of ["anon", "authenticated"] as const) {
      await expect(
        as(db, role, reviewer.authUserId, () =>
          db.query("select * from public.provision_approved_member_account($1,$2,$3)", [
            applicationId,
            reviewer.authUserId,
            projectRef,
          ]),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        as(db, role, reviewer.authUserId, () =>
          db.query("select * from membership_private.application_account_provisioning"),
        ),
      ).rejects.toThrow(/permission denied/i);
      for (const rpc of [
        "select * from public.claim_approved_member_provisioning_jobs(5, 300)",
        "select public.release_approved_member_provisioning_claim($1,$2,null)",
        "select public.reset_exhausted_member_provisioning($1,$2)",
        "select public.consume_account_provisioning_request($1, now() + interval '1 minute')",
        "select public.get_approved_member_provisioning_summary()",
      ]) {
        const params = rpc.includes("$2")
          ? [applicationId, reviewer.authUserId]
          : rpc.includes("$1")
            ? [applicationId]
            : [];
        await expect(
          as(db, role, reviewer.authUserId, () => db.query(rpc, params)),
        ).rejects.toThrow(/permission denied/i);
      }
    }

    await expect(callProvision(applicationId, applicantAuthId)).rejects.toThrow(
      /self_provisioning_denied/,
    );
    await expect(callProvision(applicationId, unauthorized)).rejects.toThrow(
      /account_provisioning_denied/,
    );
    const wrongProject = await callProvision(
      applicationId,
      reviewer.authUserId,
      "bpooqfgadtbyeduapwyi",
    );
    expect(wrongProject.rows[0]).toMatchObject({
      provisioning_status: "failed",
      error_code: "project_scope_mismatch",
      account_id: null,
    });
    const invalidFormat = await callProvision(applicationId, reviewer.authUserId, "BAD!");
    expect(invalidFormat.rows[0]).toMatchObject({
      provisioning_status: "failed",
      error_code: "project_scope_mismatch",
      account_id: null,
    });
  }, 60_000);

  it("supports non-development project refs and a second parish without hardcoded constants", async () => {
    const secondParishId = "99999999-8888-4777-8666-555555555555";
    const nonDevRef = "stagingprojectref1234";
    const reviewer = await setup({ targetParishId: secondParishId, pinnedProjectRef: nonDevRef });
    const applicantAuthId = await seed.authUser(db);
    await db.query("update auth.users set email=$2, email_confirmed_at=now() where id=$1", [
      applicantAuthId,
      `second-parish-${randomUUID()}@example.invalid`,
    ]);
    // Note: submit_membership_application_with_protected_dob_v2 intentionally pins pilot
    // submission to the single operational parish; test the real screening, signed-assertion
    // approval, provisioning, link, and activation RPCs against a second parish.
    const appId = (
      await db.query<{ id: string }>(
        `insert into membership_private.applications(applicant_auth_id, org_unit_id, status, submitted_at)
         values ($1,$2,'submitted',now()) returning id`,
        [applicantAuthId, secondParishId],
      )
    ).rows[0]!.id;
    const envelope = Buffer.from(
      JSON.stringify({
        v: 1,
        alg: "A256GCM",
        keyId: "test-key-v1",
        wrappedDek: { nonce: "testnonce12", ciphertext: "synthetic", tag: "synthetictag" },
        nonce: "testnonce12",
        ciphertext: "synthetic-ciphertext",
        tag: "synthetictag",
      }),
    );
    await db.query(
      `insert into membership_private.application_data(application_id, applicant_payload, dob_envelope, kms_key_version)
       values ($1,'{"identity":{"firstName":"Second","surname":"Parish"}}'::jsonb,$2,'test-key-v1')`,
      [appId, envelope],
    );
    const photoId = randomUUID();
    await db.query(
      `insert into membership_private.application_photos
         (id, applicant_auth_id, application_id, object_path, content_type, byte_size, state, verified_at)
       values ($1,$2,$3,$4,'image/jpeg',120,'attached',now())`,
      [photoId, applicantAuthId, appId, `${applicantAuthId}/${appId}/${photoId}.jpg`],
    );
    await as(db, "authenticated", reviewer.authUserId, () =>
      db.query(
        "select public.record_membership_application_screening($1,'not_duplicate','synthetic',null,$2,null)",
        [appId, randomUUID()],
      ),
    );
    const decOp = randomUUID();
    const hashes = await db.query<{ dob_sha256: string; consent_sha256: string }>(
      `select encode(extensions.digest(dob_envelope,'sha256'),'hex') dob_sha256,
         membership_private.application_consent_snapshot_sha256($1) consent_sha256
       from membership_private.application_data where application_id=$1`,
      [appId],
    );
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        v: 1,
        applicationId: appId,
        reviewerAuthId: reviewer.authUserId,
        operationId: decOp,
        dobSha256: hashes.rows[0]!.dob_sha256,
        keyVersion: "test-key-v1",
        consentSha256: hashes.rows[0]!.consent_sha256,
        ageBand: "adult",
        evaluatedOn: parishDate(),
        issuedAt: now,
        expiresAt: now + 60,
        nonce: createHash("sha256").update(decOp).digest("hex").slice(0, 32),
      }),
    ).toString("base64url");
    const assertion = `${payload}.${createHmac("sha256", testHmacKey).update(payload, "ascii").digest("base64url")}`;
    await as(db, "authenticated", reviewer.authUserId, () =>
      db.query(
        "select * from public.decide_membership_application($1,'approved','new_member',null,'synthetic second parish',null,$2,$3)",
        [appId, decOp, assertion],
      ),
    );

    const res = await callProvision(appId, reviewer.authUserId, nonDevRef);
    expect(res.rows[0]).toMatchObject({
      application_id: appId,
      provisioning_status: "active",
      account_status: "active",
      error_code: null,
      was_already_active: false,
    });
    const ledger = await db.query<{ org_unit_id: string; project_ref: string }>(
      "select org_unit_id, project_ref from identity_private.application_identity_provisioning_operations where auth_user_id=$1",
      [applicantAuthId],
    );
    expect(ledger.rows).toEqual([
      { org_unit_id: secondParishId, project_ref: nonDevRef },
      { org_unit_id: secondParishId, project_ref: nonDevRef },
    ]);
  }, 60_000);

  it("claims only due approved retryable rows, honors leases, supports release and expiry recovery", async () => {
    const reviewer = await setup();
    const applicantA = await seed.authUser(db);
    const applicantB = await seed.authUser(db);
    const { applicationId: appA } = await submitAndApprove(reviewer.authUserId, applicantA);
    const { applicationId: appB } = await submitAndApprove(reviewer.authUserId, applicantB);

    // Move appB into permanent blocker; ensure it is excluded from claims.
    await db.query("update auth.users set email_confirmed_at=null where id=$1", [applicantB]);
    const blocked = await callProvision(appB, reviewer.authUserId);
    expect(blocked.rows[0]?.provisioning_status).toBe("blocked_unconfirmed_email");

    // Insert an unapproved application row into provisioning table (defensive check).
    const unapprovedAuth = await seed.authUser(db);
    const rejectedApp = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id, org_unit_id, status, submitted_at)
       values ($1,$2,'rejected',now()) returning id`,
      [unapprovedAuth, parishId],
    );
    const rejectedMember = await seed.member(db, { orgUnitId: parishId, status: "active" });
    await db
      .query(
        `insert into membership_private.application_account_provisioning
         (application_id, applicant_auth_id, member_id, org_unit_id, decision_id, decision_operation_id, approved_by_auth_id, status)
       values ($1,$2,$3,$4,$5,$6,$7,'pending')`,
        [
          rejectedApp.rows[0]!.id,
          unapprovedAuth,
          rejectedMember,
          parishId,
          randomUUID(),
          randomUUID(),
          reviewer.authUserId,
        ],
      )
      .catch(() => undefined); // FK on decision_id prevents orphan rows in normal operation.

    // First claim grabs only appA.
    const claimed = await as(db, "service_role", null, () =>
      db.query<{ application_id: string; claim_token: string }>(
        "select application_id, claim_token from public.claim_approved_member_provisioning_jobs(10, 300)",
      ),
    );
    expect(claimed.rows.map((r) => r.application_id)).toEqual([appA]);

    // While leased, a second claim returns empty.
    const second = await as(db, "service_role", null, () =>
      db.query("select * from public.claim_approved_member_provisioning_jobs(10, 300)"),
    );
    expect(second.rows).toEqual([]);

    // Release with transient error schedules exponential backoff in the future.
    const released = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>(
        "select public.release_approved_member_provisioning_claim($1,$2,'activation_failed') ok",
        [appA, claimed.rows[0]!.claim_token],
      ),
    );
    expect(released.rows[0]?.ok).toBe(true);
    const afterRelease = await db.query<{
      status: string;
      attempt_count: number;
      next_future: boolean;
      claim_token: string | null;
    }>(
      "select status, attempt_count, (next_attempt_at > clock_timestamp()) next_future, claim_token from membership_private.application_account_provisioning where application_id=$1",
      [appA],
    );
    expect(afterRelease.rows[0]).toEqual({
      status: "failed",
      attempt_count: 1,
      next_future: true,
      claim_token: null,
    });

    // Backoff prevents immediate reclaim.
    const blockedByBackoff = await as(db, "service_role", null, () =>
      db.query("select * from public.claim_approved_member_provisioning_jobs(10, 300)"),
    );
    expect(blockedByBackoff.rows).toEqual([]);

    // Simulate expired lease and verify reclaim works.
    await db.query(
      "update membership_private.application_account_provisioning set next_attempt_at=clock_timestamp()-interval '1 minute', claim_token=gen_random_uuid(), claimed_until=clock_timestamp()-interval '10 seconds' where application_id=$1",
      [appA],
    );
    const reclaimed = await as(db, "service_role", null, () =>
      db.query<{ application_id: string }>(
        "select application_id from public.claim_approved_member_provisioning_jobs(10, 300)",
      ),
    );
    expect(reclaimed.rows.map((r) => r.application_id)).toEqual([appA]);
  }, 60_000);

  it("exhausts transient failures at attempt 8 and supports authorized audited reset", async () => {
    const reviewer = await setup();
    const unauthorized = await seed.authUser(db);
    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId);

    await db.query(
      "update membership_private.application_account_provisioning set attempt_count=7 where application_id=$1",
      [applicationId],
    );
    await db.query(
      "insert into vault.decrypted_secrets(name, decrypted_secret) values ('cyon-project-ref', $1)",
      [projectRef],
    );
    const exhausted = await callProvision(
      applicationId,
      reviewer.authUserId,
      "bpooqfgadtbyeduapwyi",
    );
    expect(exhausted.rows[0]).toMatchObject({
      provisioning_status: "exhausted",
      error_code: "project_scope_mismatch",
    });

    // Excluded from claims while exhausted.
    const claimAttempt = await as(db, "service_role", null, () =>
      db.query("select * from public.claim_approved_member_provisioning_jobs(10, 300)"),
    );
    expect(claimAttempt.rows).toEqual([]);

    // Unauthorized and self resets are denied.
    await expect(
      as(db, "service_role", null, () =>
        db.query("select public.reset_exhausted_member_provisioning($1,$2)", [
          applicationId,
          unauthorized,
        ]),
      ),
    ).rejects.toThrow(/account_provisioning_denied/);
    await expect(
      as(db, "service_role", null, () =>
        db.query("select public.reset_exhausted_member_provisioning($1,$2)", [
          applicationId,
          applicantAuthId,
        ]),
      ),
    ).rejects.toThrow(/account_provisioning_denied/);

    // Authorized reviewer can reset and an audit event is recorded.
    const reset = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>("select public.reset_exhausted_member_provisioning($1,$2) ok", [
        applicationId,
        reviewer.authUserId,
      ]),
    );
    expect(reset.rows[0]?.ok).toBe(true);
    const audit = await db.query<{ action: string; outcome: string }>(
      "select action, outcome from membership_private.security_audit_events where target_application_id=$1 and action='membership_application.account_provisioning_reset'",
      [applicationId],
    );
    expect(audit.rows).toEqual([
      { action: "membership_application.account_provisioning_reset", outcome: "succeeded" },
    ]);

    // After reset, valid provisioning succeeds immediately.
    const recovered = await callProvision(applicationId, reviewer.authUserId, projectRef);
    expect(recovered.rows[0]).toMatchObject({
      provisioning_status: "active",
      account_status: "active",
    });
  }, 60_000);

  it("enforces worker replay protection and exposes aggregate non-PII summary only to service_role", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    await submitAndApprove(reviewer.authUserId, applicantAuthId);

    const reqId = randomUUID();
    const acceptedUntil = new Date(Date.now() + 5 * 60_000).toISOString();
    const first = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>("select public.consume_account_provisioning_request($1,$2) ok", [
        reqId,
        acceptedUntil,
      ]),
    );
    expect(first.rows[0]?.ok).toBe(true);
    const replay = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>("select public.consume_account_provisioning_request($1,$2) ok", [
        reqId,
        acceptedUntil,
      ]),
    );
    expect(replay.rows[0]?.ok).toBe(false);

    const expired = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>("select public.consume_account_provisioning_request($1,$2) ok", [
        randomUUID(),
        new Date(Date.now() - 10_000).toISOString(),
      ]),
    );
    expect(expired.rows[0]?.ok).toBe(false);

    const summary = await as(db, "service_role", null, () =>
      db.query<{
        s: {
          counts: Record<string, number>;
          expiredLeases: number;
          oldestIncompleteAt: string | null;
        };
      }>("select public.get_approved_member_provisioning_summary() s"),
    );
    expect(summary.rows[0]?.s.counts.pending).toBe(1);
    expect(summary.rows[0]?.s.expiredLeases).toBe(0);
    expect(summary.rows[0]?.s.oldestIncompleteAt).toBeTruthy();
    expect(JSON.stringify(summary.rows[0]?.s)).not.toContain("@");
  }, 60_000);

  it("prevents stale workers from completing, failing, or releasing a newer worker's claim", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId);

    // Worker A claims the row.
    const claimA = await as(db, "service_role", null, () =>
      db.query<{ application_id: string; claim_token: string }>(
        "select application_id, claim_token from public.claim_approved_member_provisioning_jobs(1, 300)",
      ),
    );
    const staleToken = claimA.rows[0]!.claim_token;

    // Simulate lease expiry and Worker B reclaiming the row with a new token.
    await db.query(
      "update membership_private.application_account_provisioning set claimed_until=clock_timestamp()-interval '5 seconds' where application_id=$1",
      [applicationId],
    );
    const claimB = await as(db, "service_role", null, () =>
      db.query<{ application_id: string; claim_token: string }>(
        "select application_id, claim_token from public.claim_approved_member_provisioning_jobs(1, 300)",
      ),
    );
    const activeToken = claimB.rows[0]!.claim_token;
    expect(activeToken).not.toBe(staleToken);

    const before = await db.query<{
      status: string;
      attempt_count: number;
      claim_token: string;
      claimed_until: Date;
      last_error_code: string | null;
    }>(
      "select status, attempt_count, claim_token, claimed_until, last_error_code from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );

    // Stale Worker A tries to complete the claim -> rejected as claim_lost, zero mutations.
    const staleComplete = await as(db, "service_role", null, () =>
      db.query<{
        provisioning_status: string;
        error_code: string | null;
        account_id: string | null;
      }>("select * from public.provision_claimed_member_account($1,$2,$3,$4)", [
        applicationId,
        reviewer.authUserId,
        projectRef,
        staleToken,
      ]),
    );
    expect(staleComplete.rows[0]).toMatchObject({
      error_code: "claim_lost",
      provisioning_status: "pending",
      account_id: null,
    });

    // Stale Worker A tries to release the claim -> returns false, zero mutations.
    const staleRelease = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>(
        "select public.release_approved_member_provisioning_claim($1,$2,'activation_failed') ok",
        [applicationId, staleToken],
      ),
    );
    expect(staleRelease.rows[0]?.ok).toBe(false);

    // Confirm Worker B's claim and row state are completely untouched.
    const afterStale = await db.query<{
      status: string;
      attempt_count: number;
      claim_token: string;
      claimed_until: Date;
      last_error_code: string | null;
    }>(
      "select status, attempt_count, claim_token, claimed_until, last_error_code from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    expect(afterStale.rows[0]).toEqual(before.rows[0]);
    const accountCount = await db.query<{ n: number }>(
      "select count(*)::int n from public.user_accounts where auth_user_id=$1",
      [applicantAuthId],
    );
    expect(accountCount.rows[0]?.n).toBe(0);

    // Null claim token is rejected by worker entrypoint.
    await expect(
      as(db, "service_role", null, () =>
        db.query("select * from public.provision_claimed_member_account($1,$2,$3,null)", [
          applicationId,
          reviewer.authUserId,
          projectRef,
        ]),
      ),
    ).rejects.toThrow(/provisioning_claim_token_required/);

    // Client roles cannot execute provision_claimed_member_account.
    for (const role of ["anon", "authenticated"] as const) {
      await expect(
        as(db, role, reviewer.authUserId, () =>
          db.query("select * from public.provision_claimed_member_account($1,$2,$3,$4)", [
            applicationId,
            reviewer.authUserId,
            projectRef,
            activeToken,
          ]),
        ),
      ).rejects.toThrow(/permission denied/i);
    }

    // Active Worker B succeeds and clears its own claim token.
    const winner = await as(db, "service_role", null, () =>
      db.query<{ provisioning_status: string; account_status: string; error_code: string | null }>(
        "select * from public.provision_claimed_member_account($1,$2,$3,$4)",
        [applicationId, reviewer.authUserId, projectRef, activeToken],
      ),
    );
    expect(winner.rows[0]).toMatchObject({
      provisioning_status: "active",
      account_status: "active",
      error_code: null,
    });
    const finalRow = await db.query<{ status: string; claim_token: string | null }>(
      "select status, claim_token from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    expect(finalRow.rows[0]).toEqual({ status: "active", claim_token: null });
  }, 60_000);

  it("denies inline 3-arg calls from clearing an active worker claim token", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId);

    const claim = await as(db, "service_role", null, () =>
      db.query<{ claim_token: string }>(
        "select claim_token from public.claim_approved_member_provisioning_jobs(1, 300)",
      ),
    );
    const activeToken = claim.rows[0]!.claim_token;

    const inline = await callProvision(applicationId, reviewer.authUserId, projectRef);
    expect(inline.rows[0]).toMatchObject({
      provisioning_status: "active",
      account_status: "active",
    });

    const row = await db.query<{ status: string; claim_token: string | null }>(
      "select status, claim_token from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    expect(row.rows[0]).toEqual({ status: "active", claim_token: activeToken });
  }, 60_000);

  it("denies recused actors from resetting exhausted provisioning while permitting non-recused authorised actors", async () => {
    const reviewer = await setup();
    const nonRecused = await seed.person(db, {
      orgUnitId: parishId,
      account: "active",
      membership: "active",
    });
    const ap2 = await db.query<{ id: string }>(
      `insert into authorization_private.executive_appointments
         (account_id, position_code, org_unit_id, appointment_reference,
          assigned_by_auth_user_id, assigned_by_reference)
       values ($1,'president',$2,'synthetic-appt-2',$3,'authenticated-authorized-operation')
       returning id`,
      [nonRecused.accountId, parishId, nonRecused.authUserId],
    );
    await db.query(
      `insert into authorization_private.executive_permission_grants
         (appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference)
       values ($1,'membership_application.approve',$2,'authenticated-authorized-operation','synthetic-president-approve')`,
      [ap2.rows[0]!.id, nonRecused.authUserId],
    );

    const applicantAuthId = await seed.authUser(db);
    const { applicationId } = await submitAndApprove(reviewer.authUserId, applicantAuthId);

    // Move intent into exhausted state.
    await db.query(
      "update membership_private.application_account_provisioning set status='exhausted', attempt_count=8, exhausted_at=clock_timestamp(), last_error_code='activation_failed' where application_id=$1",
      [applicationId],
    );

    // Recuse the original reviewer from this application.
    await db.query(
      `insert into membership_private.application_review_recusals
         (application_id, reviewer_auth_id, org_unit_id, rationale, operation_id, payload_digest)
       values ($1,$2,$3,'synthetic conflict of interest',$4,$5)`,
      [applicationId, reviewer.authUserId, parishId, randomUUID(), Buffer.alloc(32, 0x22)],
    );

    // Recused actor must be denied even though they hold membership_application.approve.
    await expect(
      as(db, "service_role", null, () =>
        db.query("select public.reset_exhausted_member_provisioning($1,$2)", [
          applicationId,
          reviewer.authUserId,
        ]),
      ),
    ).rejects.toThrow(/reviewer_recused_from_application/);

    const stillExhausted = await db.query<{ status: string; attempt_count: number }>(
      "select status, attempt_count from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    expect(stillExhausted.rows[0]).toEqual({ status: "exhausted", attempt_count: 8 });

    // Non-recused authorised actor succeeds and records the audit event.
    const reset = await as(db, "service_role", null, () =>
      db.query<{ ok: boolean }>("select public.reset_exhausted_member_provisioning($1,$2) ok", [
        applicationId,
        nonRecused.authUserId,
      ]),
    );
    expect(reset.rows[0]?.ok).toBe(true);

    const afterReset = await db.query<{ status: string; attempt_count: number }>(
      "select status, attempt_count from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    expect(afterReset.rows[0]).toEqual({ status: "pending", attempt_count: 0 });
  }, 60_000);

  it("creates no provisioning intent when an application is rejected", async () => {
    const reviewer = await setup();
    const applicantAuthId = await seed.authUser(db);
    const app = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id, org_unit_id, status, submitted_at)
       values ($1,$2,'submitted',now()) returning id`,
      [applicantAuthId, parishId],
    );
    await as(db, "authenticated", reviewer.authUserId, () =>
      db.query(
        "select * from public.decide_membership_application($1,'rejected',null,null,'synthetic reject',null,$2,null)",
        [app.rows[0]!.id, randomUUID()],
      ),
    );
    const intents = await db.query(
      "select 1 from membership_private.application_account_provisioning where application_id=$1",
      [app.rows[0]!.id],
    );
    expect(intents.rows).toEqual([]);
  }, 60_000);
});
