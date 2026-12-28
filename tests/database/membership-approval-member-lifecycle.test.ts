import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { as, type Db, freshDb, seed } from "../support/db";

let db: Db;
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const projectRef = "crfcglxcsnmeovnipnko";
const testHmacKey = Buffer.alloc(32, 0x42);
const assertionTokens = new Map<string, string>();

function parishDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function eligibilityAssertion(
  applicationId: string,
  reviewerId: string,
  operationId: string,
  ageBand: "adult" | "minor" | "under16",
) {
  const cached = assertionTokens.get(operationId);
  if (cached) return cached;
  const envelope = Buffer.from(
    JSON.stringify({
      v: 1,
      alg: "A256GCM",
      keyId: "test-key-v1",
      wrappedDek: { nonce: "test", ciphertext: "test", tag: "test" },
      nonce: "test",
      ciphertext: "synthetic-ciphertext",
      tag: "test",
    }),
  );
  await db.query(
    `insert into membership_private.application_data(application_id, applicant_payload, dob_envelope, kms_key_version)
     values ($1,'{}'::jsonb,$2,'test-key-v1') on conflict(application_id) do nothing`,
    [applicationId, envelope],
  );
  const row = await db.query<{ dob_sha256: string; consent_sha256: string }>(
    `select encode(extensions.digest(dob_envelope,'sha256'),'hex') dob_sha256,
       membership_private.application_consent_snapshot_sha256($1) consent_sha256
     from membership_private.application_data where application_id=$1`,
    [applicationId],
  );
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    v: 1,
    applicationId,
    reviewerAuthId: reviewerId,
    operationId,
    dobSha256: row.rows[0]!.dob_sha256,
    keyVersion: "test-key-v1",
    consentSha256: row.rows[0]!.consent_sha256,
    ageBand,
    evaluatedOn: parishDate(),
    issuedAt: now,
    expiresAt: now + 60,
    nonce: createHash("sha256").update(operationId).digest("hex").slice(0, 32),
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", testHmacKey).update(payload, "ascii").digest("base64url");
  const token = `${payload}.${signature}`;
  assertionTokens.set(operationId, token);
  return token;
}

async function reviewAuthority(position = "secretary") {
  const reviewer = await seed.person(db, { account: "active", membership: "active" });
  const appointment = await db.query<{ id: string }>(
    `insert into authorization_private.executive_appointments
       (account_id, position_code, org_unit_id, appointment_reference,
        assigned_by_auth_user_id, assigned_by_reference)
     values ($1,$2,$3,'synthetic-appointment',$4,'authenticated-authorized-operation') returning id`,
    [reviewer.accountId, position, parishId, reviewer.authUserId],
  );
  for (const permission of [
    "membership_application.details.read",
    "membership_application.approve",
    "membership_application.reject",
    ...(position === "secretary" ? ["membership_application.guidance_consent.verify"] : []),
  ]) {
    await db.query(
      `insert into authorization_private.executive_permission_grants
       (appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference)
       values ($1,$2,$3,'authenticated-authorized-operation',$4)`,
      [appointment.rows[0]!.id, permission, reviewer.authUserId, `synthetic-${permission}`],
    );
  }
  return reviewer;
}

async function technicalAdminAuthority() {
  const authUserId = await seed.authUser(db);
  await db.query("update auth.users set email_confirmed_at=clock_timestamp() where id=$1", [
    authUserId,
  ]);
  const accountId = await seed.nonMemberExecutiveAccount(db, authUserId, "active");
  const appointment = await db.query<{ id: string }>(
    `insert into authorization_private.executive_appointments
       (account_id, position_code, org_unit_id, appointment_reference,
        assigned_by_auth_user_id, assigned_by_reference)
     values ($1,'technical_director',$2,'synthetic-technical-admin-appointment',$3,
             'authenticated-authorized-operation') returning id`,
    [accountId, parishId, authUserId],
  );
  await db.query(
    `insert into authorization_private.executive_permission_grants
       (appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference)
     select $1, ceiling.permission_code, null, 'controlled-bootstrap:test',
            'synthetic-technical-admin-' || ceiling.permission_code
     from authorization_private.executive_position_permission_ceiling ceiling
     where ceiling.position_code='technical_director'
       and ceiling.permission_code in (
         'executive.role.assign',
         'membership_application.queue.read',
         'membership_application.details.read',
         'membership_application.approve',
         'membership_application.reject'
       )
       and not exists (
         select 1 from authorization_private.executive_permission_grants existing
         where existing.appointment_id=$1
           and existing.permission_code=ceiling.permission_code
           and existing.revoked_at is null
       )`,
    [appointment.rows[0]!.id],
  );
  return { authUserId, accountId };
}

async function submitThroughRegistration(ownerId: string, scopeId: string) {
  const draftId = (
    await db.query<{ id: string }>(
      `insert into membership_private.application_drafts
         (applicant_auth_id, org_unit_id, applicant_payload, active_step, last_activity_at, expires_at)
       values ($1,$2,'{}',9,now(),now()+interval '30 days') returning id`,
      [ownerId, scopeId],
    )
  ).rows[0]!.id;
  const photoId = (
    await db.query<{ id: string }>(
      `insert into membership_private.application_photos
         (id, applicant_auth_id, draft_id, object_path, content_type, byte_size, state, verified_at)
       values ($1,$2,$3,$4,'image/jpeg',100,'draft',now()) returning id`,
      [randomUUID(), ownerId, draftId, `${ownerId}/${draftId}/synthetic-registration-photo.jpg`],
    )
  ).rows[0]!.id;
  await db.query(
    "update membership_private.application_drafts set passport_photo_id=$2 where id=$1",
    [draftId, photoId],
  );

  const payload = {
    identity: {
      firstName: "Registration",
      middleName: "Pipeline",
      surname: "Applicant",
      sex: "female",
      maritalStatus: "single",
    },
    contact: { verifiedEmail: "test-user@example.invalid", primaryPhone: "+2348000000000" },
    parishHistory: {
      journey: "first_time",
      currentlyBelongsElsewhere: false,
      currentParish: null,
      previouslyBelongedElsewhere: false,
      previousParish: null,
    },
    occupation: { status: "employed", description: "Synthetic role" },
    societies: ["Synthetic society"],
  };
  const dobEnvelope = Buffer.from(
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
    db.query<{
      application_id: string;
      application_reference: string;
      application_status: string;
    }>(
      `select application_id, application_reference, application_status
       from public.submit_membership_application_with_protected_dob_v2(
         $1,$2,$3,$4,$5,$6,$7,true,false,$8,$9,$10
       )`,
      [
        ownerId,
        scopeId,
        payload,
        Buffer.alloc(32, 0x31),
        Buffer.alloc(32, 0x32),
        randomUUID(),
        photoId,
        dobEnvelope,
        "test-key-v1",
        2,
      ],
    ),
  );
  expect(submitted.rows[0]?.application_status).toBe("submitted");
  return {
    id: submitted.rows[0]!.application_id,
    reference: submitted.rows[0]!.application_reference,
  };
}

async function verifyConsent(reviewerId: string, appId: string, operationId: string) {
  return as(db, "authenticated", reviewerId, () =>
    db.query(
      "select * from public.verify_application_guidance_consent($1,'verified','synthetic-consent-reference',$2)",
      [appId, operationId],
    ),
  );
}

async function application(opts: { owner?: string; consent?: boolean } = {}) {
  const owner = opts.owner ?? (await seed.authUser(db));
  const inserted = await db.query<{ id: string; public_reference: string }>(
    `insert into membership_private.applications
       (applicant_auth_id, org_unit_id, status, submitted_at, guidance_consent_required)
     values ($1,$2,'submitted',clock_timestamp(),$3) returning id, public_reference`,
    [owner, parishId, opts.consent ?? false],
  );
  await db.query(
    `insert into membership_private.application_photos
       (id, applicant_auth_id, application_id, object_path, content_type, byte_size, state, verified_at)
     values ($1,$2,$3,$4,'image/jpeg',100,'attached',clock_timestamp())`,
    [
      randomUUID(),
      owner,
      inserted.rows[0]!.id,
      `synthetic-review/${randomUUID()}.jpg`,
    ],
  );
  return { owner, id: inserted.rows[0]!.id, reference: inserted.rows[0]!.public_reference };
}

async function revokeReviewPermission(
  reviewer: { accountId: string; authUserId: string },
  permission: string,
) {
  await db.query(
    `update authorization_private.executive_permission_grants g
       set revoked_by_auth_user_id=$1, revoked_at=clock_timestamp(), revocation_reference='synthetic-test-revocation'
     from authorization_private.executive_appointments ap
     where ap.id=g.appointment_id and ap.account_id=$2 and g.permission_code=$3 and g.revoked_at is null`,
    [reviewer.authUserId, reviewer.accountId, permission],
  );
}

async function screen(
  reviewer: string,
  appId: string,
  operationId: string,
  outcome: "confirmed_duplicate" | "not_duplicate" | "inconclusive" = "not_duplicate",
  matchedMemberId: string | null = null,
) {
  return as(db, "authenticated", reviewer, () =>
    db.query(
      `select public.record_membership_application_screening(
         $1,$3,'Synthetic screening disposition','synthetic-evidence',$2,$4
       )`,
      [appId, operationId, outcome, matchedMemberId],
    ),
  );
}

async function decide(
  reviewer: string,
  appId: string,
  operationId: string,
  resolution: "new_member" | "existing_member" = "new_member",
  existingMemberId: string | null = null,
  ageBand: "adult" | "minor" | "under16" = "adult",
) {
  const assertion = await eligibilityAssertion(appId, reviewer, operationId, ageBand);
  return as(db, "authenticated", reviewer, () =>
    db.query<{ decision_id: string; member_id: string | null; was_replay: boolean }>(
      `select * from public.decide_membership_application(
        $1,'approved',$2,$3,'Synthetic approval rationale','synthetic-evidence',$4,$5
      )`,
      [appId, resolution, existingMemberId, operationId, assertion],
    ),
  );
}

beforeAll(async () => {
  db = await freshDb();
  await db.query(
    "insert into vault.decrypted_secrets(name,decrypted_secret) values ('cyon-approval-eligibility-hmac-key',$1)",
    [testHmacKey.toString("base64")],
  );
}, 60_000);
afterAll(async () => db.close());

describe("approval-to-member lifecycle migration", () => {
  it("requires authorized human screening, then atomically approves and creates one active member", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    const screenOperation = "c1000000-0000-4000-8000-000000000001";
    const approveOperation = "c1000000-0000-4000-8000-000000000002";

    await expect(decide(reviewer.authUserId, app.id, approveOperation)).rejects.toThrow(
      "application_screening_unresolved",
    );
    await screen(reviewer.authUserId, app.id, screenOperation);
    const approved = await decide(reviewer.authUserId, app.id, approveOperation);
    expect(approved.rows[0]).toMatchObject({ was_replay: false });
    const state = await db.query<{
      status: string;
      membership_status: string;
      account_count: number;
      association_count: number;
      history_count: number;
    }>(
      `select a.status, m.membership_status,
         (select count(*)::int from public.user_accounts ua where ua.member_id=m.id) account_count,
         (select count(*)::int from membership_private.application_member_associations x where x.application_id=a.id) association_count,
         (select count(*)::int from membership_private.application_history h where h.application_id=a.id) history_count
       from membership_private.applications a
       join membership_private.application_member_associations x on x.application_id=a.id
       join public.members m on m.id=x.member_id where a.id=$1`,
      [app.id],
    );
    expect(state.rows[0]).toEqual({
      status: "approved",
      membership_status: "active",
      account_count: 0,
      association_count: 1,
      history_count: 2,
    });

    const replay = await decide(reviewer.authUserId, app.id, approveOperation);
    expect(replay.rows[0]).toMatchObject({
      decision_id: approved.rows[0]!.decision_id,
      was_replay: true,
    });
    const sameAssertion = await eligibilityAssertion(
      app.id,
      reviewer.authUserId,
      approveOperation,
      "adult",
    );
    await expect(
      as(db, "authenticated", reviewer.authUserId, () =>
        db.query(
          `select * from public.decide_membership_application(
            $1,'approved','new_member',null,'Changed retry payload','synthetic-evidence',$2,$3
          )`,
          [app.id, approveOperation, sameAssertion],
        ),
      ),
    ).rejects.toThrow("application_decision_operation_conflict");
    expect(
      (await db.query("select id from public.members where id=$1", [approved.rows[0]!.member_id]))
        .rows,
    ).toHaveLength(1);
  });

  it("blocks approval when the submitted photo record is missing", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    await db.query(
      "delete from membership_private.application_photos where application_id=$1",
      [app.id],
    );
    await screen(reviewer.authUserId, app.id, "c1000000-0000-4000-8000-000000000066");
    const operation = "c1000000-0000-4000-8000-000000000067";
    const assertion = await eligibilityAssertion(app.id, reviewer.authUserId, operation, "adult");
    await expect(
      as(db, "authenticated", reviewer.authUserId, () =>
        db.query(
          `select * from public.decide_membership_application(
            $1,'approved','new_member',null,'Synthetic approval rationale',null,$2,$3
          )`,
          [app.id, operation, assertion],
        ),
      ),
    ).rejects.toThrow("application_photo_missing");
  });

  it("submits through registration, reviews and approves as Technical Admin, then makes the member role-assignable through existing identity provisioning", async () => {
    const applicantAuthId = await seed.authUser(db);
    await db.query("update auth.users set email_confirmed_at=clock_timestamp() where id=$1", [
      applicantAuthId,
    ]);
    const technicalAdmin = await technicalAdminAuthority();
    const submitted = await submitThroughRegistration(applicantAuthId, parishId);

    const queue = await as(db, "authenticated", technicalAdmin.authUserId, () =>
      db.query<{ application_reference: string; applicant_name: string | null }>(
        `select application_reference, applicant_name
         from public.list_membership_application_review_queue(null,null,null,null,25)`,
      ),
    );
    expect(queue.rows).toContainEqual({
      application_reference: submitted.reference,
      applicant_name: "Registration Pipeline Applicant",
    });

    const detail = await as(db, "authenticated", technicalAdmin.authUserId, () =>
      db.query<{ get_membership_application_review_detail: Record<string, unknown> }>(
        "select public.get_membership_application_review_detail($1)",
        [submitted.reference],
      ),
    );
    expect(detail.rows[0]?.get_membership_application_review_detail).toMatchObject({
      applicationReference: submitted.reference,
      status: "submitted",
      applicant: {
        identity: {
          firstName: "Registration",
          middleName: "Pipeline",
          surname: "Applicant",
        },
      },
    });

    await screen(technicalAdmin.authUserId, submitted.id, randomUUID(), "not_duplicate");
    const operationId = randomUUID();
    const approved = await decide(
      technicalAdmin.authUserId,
      submitted.id,
      operationId,
      "new_member",
    );
    const memberId = approved.rows[0]!.member_id;
    expect(memberId).toBeTruthy();
    expect(
      (
        await db.query<{ status: string; membership_status: string }>(
          `select a.status, m.membership_status
           from membership_private.applications a
           join membership_private.application_member_associations association
             on association.application_id=a.id
           join public.members m on m.id=association.member_id
           where a.id=$1`,
          [submitted.id],
        )
      ).rows[0],
    ).toEqual({ status: "approved", membership_status: "active" });

    const email = (
      await db.query<{ email: string }>("select email from auth.users where id=$1", [
        applicantAuthId,
      ])
    ).rows[0]!.email;
    const linked = await as(db, "service_role", null, () =>
      db.query<{ account_id: string }>(
        `select account_id
         from public.link_existing_auth_user_to_member($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          applicantAuthId,
          email,
          memberId,
          parishId,
          projectRef,
          randomUUID(),
          "synthetic-approved-application-account-link",
          "synthetic-identity-verification",
        ],
      ),
    );
    await as(db, "service_role", null, () =>
      db.query(
        `select * from public.activate_existing_auth_application_account($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          applicantAuthId,
          linked.rows[0]!.account_id,
          memberId,
          parishId,
          projectRef,
          randomUUID(),
          "synthetic-approved-application-account-activation",
          "synthetic-identity-verification",
        ],
      ),
    );

    const eligible = await as(db, "authenticated", technicalAdmin.authUserId, () =>
      db.query<{ account_id: string; member_id: string }>(
        `select account_id, member_id
         from public.list_technical_director_governance_targets($1,$2,50)`,
        [parishId, email],
      ),
    );
    expect(eligible.rows).toContainEqual({
      account_id: linked.rows[0]!.account_id,
      member_id: memberId,
    });

    const appointment = await as(db, "authenticated", technicalAdmin.authUserId, () =>
      db.query<{ assign_cyon_executive_role: string }>(
        `select public.assign_cyon_executive_role($1,'secretary',$2,$3)`,
        [linked.rows[0]!.account_id, parishId, "synthetic-approved-member-appointment"],
      ),
    );
    expect(appointment.rows[0]?.assign_cyon_executive_role).toBeTruthy();
  });

  it("serializes competing approval and rejection requests without split terminal state", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    await screen(reviewer.authUserId, app.id, "c1000000-0000-4000-8000-000000000061");
    const approveOperation = "c1000000-0000-4000-8000-000000000062";
    const rejectOperation = "c1000000-0000-4000-8000-000000000063";
    const assertion = await eligibilityAssertion(
      app.id,
      reviewer.authUserId,
      approveOperation,
      "adult",
    );

    // PGlite serializes work on this one in-memory connection. This verifies
    // competing terminal requests and database state consistency, not a real
    // independent-session lock race (which needs a PostgreSQL test service).
    const outcomes = await as(db, "authenticated", reviewer.authUserId, () =>
      Promise.allSettled([
        db.query(
          `select * from public.decide_membership_application(
            $1,'approved','new_member',null,'Synthetic approval rationale',null,$2,$3
          )`,
          [app.id, approveOperation, assertion],
        ),
        db.query(
          `select * from public.decide_membership_application(
            $1,'rejected',null,null,'Synthetic rejection rationale',null,$2,null
          )`,
          [app.id, rejectOperation],
        ),
      ]),
    );

    expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter(({ status }) => status === "rejected")).toHaveLength(1);
    const state = await db.query<{
      status: string;
      decisions: number;
      associations: number;
      members: number;
      terminal_history: number;
      successful_audits: number;
    }>(
      `select a.status,
         (select count(*)::int from membership_private.application_member_decisions d where d.application_id=a.id) decisions,
         (select count(*)::int from membership_private.application_member_associations x where x.application_id=a.id) associations,
         (select count(*)::int from public.members m join membership_private.application_member_associations x on x.member_id=m.id where x.application_id=a.id) members,
         (select count(*)::int from membership_private.application_history h where h.application_id=a.id and h.action in ('review_approved','review_rejected')) terminal_history,
         (select count(*)::int from membership_private.security_audit_events e where e.target_application_id=a.id and e.action in ('membership_application.approved','membership_application.rejected') and e.outcome='succeeded') successful_audits
       from membership_private.applications a where a.id=$1`,
      [app.id],
    );
    expect(state.rows[0]).toMatchObject({
      status: expect.stringMatching(/^(approved|rejected)$/),
      decisions: 1,
      associations: expect.any(Number),
      members: expect.any(Number),
      terminal_history: 1,
      successful_audits: 1,
    });
    expect(state.rows[0]!.associations).toBe(state.rows[0]!.status === "approved" ? 1 : 0);
    expect(state.rows[0]!.members).toBe(state.rows[0]!.status === "approved" ? 1 : 0);
  });

  it("rolls back member, decision, association, status, history, and success audit when approval audit fails", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    await screen(reviewer.authUserId, app.id, "c1000000-0000-4000-8000-000000000064");
    const operation = "c1000000-0000-4000-8000-000000000065";
    const assertion = await eligibilityAssertion(app.id, reviewer.authUserId, operation, "adult");
    const memberCountBefore = Number(
      (await db.query<{ count: string }>("select count(*)::text count from public.members"))
        .rows[0]!.count,
    );

    await db.exec(`
      create function public.synthetic_fail_approval_audit() returns trigger
      language plpgsql set search_path = '' as $$
      begin
        if new.action = 'membership_application.approved' then
          raise exception 'synthetic_approval_audit_failure';
        end if;
        return new;
      end;
      $$;
      create trigger synthetic_fail_approval_audit
      before insert on membership_private.security_audit_events
      for each row execute function public.synthetic_fail_approval_audit();
    `);

    try {
      await expect(
        as(db, "authenticated", reviewer.authUserId, () =>
          db.query(
            `select * from public.decide_membership_application(
              $1,'approved','new_member',null,'Synthetic approval rationale',null,$2,$3
            )`,
            [app.id, operation, assertion],
          ),
        ),
      ).rejects.toThrow("synthetic_approval_audit_failure");
    } finally {
      await db.exec(`
        drop trigger if exists synthetic_fail_approval_audit on membership_private.security_audit_events;
        drop function if exists public.synthetic_fail_approval_audit();
      `);
    }

    const state = await db.query<{
      status: string;
      decisions: number;
      associations: number;
      approval_history: number;
      successful_audits: number;
      members: number;
    }>(
      `select a.status,
         (select count(*)::int from membership_private.application_member_decisions d where d.application_id=a.id) decisions,
         (select count(*)::int from membership_private.application_member_associations x where x.application_id=a.id) associations,
         (select count(*)::int from membership_private.application_history h where h.application_id=a.id and h.action='review_approved') approval_history,
         (select count(*)::int from membership_private.security_audit_events e where e.target_application_id=a.id and e.action='membership_application.approved' and e.outcome='succeeded') successful_audits,
         (select count(*)::int from public.members) - $2::int members
       from membership_private.applications a where a.id=$1`,
      [app.id, memberCountBefore],
    );
    expect(state.rows[0]).toEqual({
      status: "submitted",
      decisions: 0,
      associations: 0,
      approval_history: 0,
      successful_audits: 0,
      members: 0,
    });
  });

  it("binds retries to actor and payload and rejects unauthorized and self approval", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    const operation = "c1000000-0000-4000-8000-000000000003";
    await screen(reviewer.authUserId, app.id, "c1000000-0000-4000-8000-000000000004");
    await decide(reviewer.authUserId, app.id, operation);
    await expect(
      as(db, "authenticated", await seed.authUser(db), () =>
        db.query(
          "select * from public.decide_membership_application($1,'approved','new_member',null,'Synthetic approval rationale','synthetic-evidence',$2)",
          [app.id, operation],
        ),
      ),
    ).rejects.toThrow("application_decision_denied");

    const selfApp = await application({ owner: reviewer.authUserId });
    await expect(
      screen(reviewer.authUserId, selfApp.id, "c1000000-0000-4000-8000-000000000005"),
    ).rejects.toThrow("self_review_denied");
  });

  it("associates only an already active member from the same parish without changing it", async () => {
    const reviewer = await reviewAuthority();
    const priorApplication = await application();
    await screen(
      reviewer.authUserId,
      priorApplication.id,
      "c1000000-0000-4000-8000-000000000068",
    );
    const existing = (
      await decide(
        reviewer.authUserId,
        priorApplication.id,
        "c1000000-0000-4000-8000-000000000069",
      )
    ).rows[0]!.member_id!;
    const app = await application();
    await screen(
      reviewer.authUserId,
      app.id,
      "c1000000-0000-4000-8000-000000000006",
      "confirmed_duplicate",
      existing,
    );
    const result = await decide(
      reviewer.authUserId,
      app.id,
      "c1000000-0000-4000-8000-000000000007",
      "existing_member",
      existing,
    );
    expect(result.rows[0]!.member_id).toBe(existing);
    expect(
      (
        await db.query<{ membership_status: string }>(
          "select membership_status from public.members where id=$1",
          [existing],
        )
      ).rows[0]!.membership_status,
    ).toBe("active");
  });

  it("rejects cross-parish existing-member association without mutating the member", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    const otherParish = await seed.orgUnit(db, "parish", "Synthetic Other Parish");
    const otherMember = await seed.member(db, { orgUnitId: otherParish, status: "active" });
    await expect(
      screen(
        reviewer.authUserId,
        app.id,
        "c1000000-0000-4000-8000-000000000010",
        "confirmed_duplicate",
        otherMember,
      ),
    ).rejects.toThrow("existing_member_not_eligible");
    expect(
      (
        await db.query<{ status: string }>(
          "select status from membership_private.applications where id=$1",
          [app.id],
        )
      ).rows[0]!.status,
    ).toBe("submitted");
    expect(
      (
        await db.query(
          "select id from membership_private.application_member_associations where application_id=$1",
          [app.id],
        )
      ).rows,
    ).toHaveLength(0);
  });

  it("requires the caller to hold detail and action permissions and requires a rejection rationale", async () => {
    const reviewer = await seed.person(db, { account: "active", membership: "active" });
    const app = await application();
    await expect(
      as(db, "authenticated", reviewer.authUserId, () =>
        db.query(
          `select public.record_membership_application_screening($1,'not_duplicate','Synthetic review',null,$2)`,
          [app.id, "c1000000-0000-4000-8000-000000000012"],
        ),
      ),
    ).rejects.toThrow("application_screening_denied");
    const authorized = await reviewAuthority();
    await expect(
      as(db, "authenticated", authorized.authUserId, () =>
        db.query(
          `select * from public.decide_membership_application($1,'rejected',null,null,'  ',null,$2)`,
          [app.id, "c1000000-0000-4000-8000-000000000013"],
        ),
      ),
    ).rejects.toThrow("application_decision_input_invalid");
  });

  it("records rejection as an application outcome and creates no member or account", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    await as(db, "authenticated", reviewer.authUserId, () =>
      db.query(
        `select * from public.decide_membership_application(
          $1,'rejected',null,null,'Synthetic rejection reason','synthetic-evidence',
          'c1000000-0000-4000-8000-000000000014'
        )`,
        [app.id],
      ),
    );
    expect(
      (
        await db.query<{ status: string }>(
          "select status from membership_private.applications where id=$1",
          [app.id],
        )
      ).rows[0]!.status,
    ).toBe("rejected");
    expect(
      (
        await db.query(
          "select id from membership_private.application_member_associations where application_id=$1",
          [app.id],
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (
        await db.query(
          "select id from membership_private.application_member_decisions where application_id=$1 and member_id is not null",
          [app.id],
        )
      ).rows,
    ).toHaveLength(0);
    const audit = await db.query<{ outcome: string; target_org_unit_id: string | null }>(
      `select outcome, target_org_unit_id from membership_private.security_audit_events
       where target_application_id=$1 and action='membership_application.rejected' order by occurred_at desc limit 1`,
      [app.id],
    );
    expect(audit.rows[0]).toEqual({ outcome: "succeeded", target_org_unit_id: parishId });
  });

  it("allows only the server role to append bounded failed-attempt audit records", async () => {
    const actor = await seed.authUser(db);
    const app = await application();
    await expect(
      as(db, "authenticated", actor, () =>
        db.query(
          `select public.record_membership_review_failure($1,$2,'membership_application.rejected','authorization_denied',$3)`,
          [actor, app.reference, "c1000000-0000-4000-8000-000000000050"],
        ),
      ),
    ).rejects.toThrow();
    await as(db, "service_role", null, () =>
      db.query(
        `select public.record_membership_review_failure($1,$2,'membership_application.rejected','authorization_denied',$3)`,
        [actor, app.reference, "c1000000-0000-4000-8000-000000000051"],
      ),
    );
    const audit = await db.query<{
      outcome: string;
      failure_category: string | null;
      target_org_unit_id: string | null;
    }>(
      `select outcome, failure_category, target_org_unit_id from membership_private.security_audit_events
       where correlation_id='c1000000-0000-4000-8000-000000000051'`,
    );
    expect(audit.rows).toEqual([
      { outcome: "denied", failure_category: "authorization_denied", target_org_unit_id: parishId },
    ]);
  });

  it("does not reveal an idempotent decision or screening replay after authority is revoked", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    const screenOperation = "c1000000-0000-4000-8000-000000000041";
    const rejectOperation = "c1000000-0000-4000-8000-000000000042";
    await screen(reviewer.authUserId, app.id, screenOperation);
    await as(db, "authenticated", reviewer.authUserId, () =>
      db.query(
        `select * from public.decide_membership_application(
          $1,'rejected',null,null,'Synthetic rejection reason',null,$2
        )`,
        [app.id, rejectOperation],
      ),
    );
    await revokeReviewPermission(reviewer, "membership_application.reject");
    await expect(
      as(db, "authenticated", reviewer.authUserId, () =>
        db.query(
          `select * from public.decide_membership_application(
            $1,'rejected',null,null,'Synthetic rejection reason',null,$2
          )`,
          [app.id, rejectOperation],
        ),
      ),
    ).rejects.toThrow("application_decision_denied");

    await revokeReviewPermission(reviewer, "membership_application.approve");
    await expect(screen(reviewer.authUserId, app.id, screenOperation)).rejects.toThrow(
      "application_screening_denied",
    );
    const pendingApp = await application();
    await expect(
      as(db, "service_role", null, () =>
        db.query("select * from public.read_application_eligibility_material($1,$2)", [
          pendingApp.id,
          reviewer.authUserId,
        ]),
      ),
    ).rejects.toThrow("eligibility_material_unavailable");
  });

  it("resolves only a reviewable exact public reference under the authenticated action scope", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    const resolved = await as(db, "service_role", null, () =>
      db.query<{ resolve_membership_application_decision_target: string }>(
        "select public.resolve_membership_application_decision_target($1,'rejected',$2)",
        [app.reference, reviewer.authUserId],
      ),
    );
    expect(resolved.rows[0]!.resolve_membership_application_decision_target).toBe(app.id);
    await expect(
      as(db, "authenticated", app.owner, () =>
        db.query("select public.resolve_membership_application_decision_target($1,'rejected',$2)", [
          app.reference,
          app.owner,
        ]),
      ),
    ).rejects.toThrow(
      "permission denied for function resolve_membership_application_decision_target",
    );
  });

  it("blocks approval without verified required consent and blocks direct lifecycle table access", async () => {
    const reviewer = await reviewAuthority();
    const app = await application({ consent: true });
    await screen(reviewer.authUserId, app.id, "c1000000-0000-4000-8000-000000000008");
    const before = (
      await db.query<{ count: number }>("select count(*)::int count from public.members")
    ).rows[0]!.count;
    await expect(
      decide(
        reviewer.authUserId,
        app.id,
        "c1000000-0000-4000-8000-000000000009",
        "new_member",
        null,
        "minor",
      ),
    ).rejects.toThrow("guidance_consent_not_verified");
    expect(
      (await db.query<{ count: number }>("select count(*)::int count from public.members")).rows[0]!
        .count,
    ).toBe(before);
    await expect(
      as(db, "authenticated", reviewer.authUserId, () =>
        db.query("select * from membership_private.application_member_decisions"),
      ),
    ).rejects.toThrow();
  });

  it("rejects under-16 assertions and allows a minor only after the authoritative consent record is verified", async () => {
    const reviewer = await reviewAuthority("secretary");
    const membersBefore = (
      await db.query<{ n: number }>("select count(*)::int n from public.members")
    ).rows[0]!.n;
    const tooYoung = await application();
    await screen(reviewer.authUserId, tooYoung.id, "c1000000-0000-4000-8000-000000000030");
    await expect(
      decide(
        reviewer.authUserId,
        tooYoung.id,
        "c1000000-0000-4000-8000-000000000031",
        "new_member",
        null,
        "under16",
      ),
    ).rejects.toThrow("applicant_age_ineligible");
    expect(
      (await db.query<{ n: number }>("select count(*)::int n from public.members")).rows[0]!.n,
    ).toBe(membersBefore);

    const minor = await application({ consent: true });
    await screen(reviewer.authUserId, minor.id, "c1000000-0000-4000-8000-000000000032");
    await verifyConsent(reviewer.authUserId, minor.id, "c1000000-0000-4000-8000-000000000033");
    const approved = await decide(
      reviewer.authUserId,
      minor.id,
      "c1000000-0000-4000-8000-000000000034",
      "new_member",
      null,
      "minor",
    );
    expect(approved.rows[0]?.member_id).toBeTruthy();
  });

  it("fails closed when protected DOB material is missing", async () => {
    const reviewer = await reviewAuthority();
    const app = await application();
    const membersBefore = (
      await db.query<{ n: number }>("select count(*)::int n from public.members")
    ).rows[0]!.n;
    await screen(reviewer.authUserId, app.id, "c1000000-0000-4000-8000-000000000035");
    await expect(
      as(db, "authenticated", reviewer.authUserId, () =>
        db.query(
          `select * from public.decide_membership_application(
          $1,'approved','new_member',null,'Synthetic rationale','synthetic-evidence',$2,$3
        )`,
          [app.id, "c1000000-0000-4000-8000-000000000036", "eyJ0ZXN0In0.signature"],
        ),
      ),
    ).rejects.toThrow("eligibility_assertion_unavailable");
    expect(
      (await db.query<{ n: number }>("select count(*)::int n from public.members")).rows[0]!.n,
    ).toBe(membersBefore);
  });

  it("records an authorized reviewer recusal append-only and blocks that actor's later decision", async () => {
    const recused = await reviewAuthority();
    const replacement = await reviewAuthority();
    const app = await application();
    const operation = "c1000000-0000-4000-8000-000000000015";
    const declaration = await as(db, "authenticated", recused.authUserId, () =>
      db.query<{ recuse_from_membership_application: string }>(
        "select public.recuse_from_membership_application($1,'Synthetic conflict declaration',$2)",
        [app.id, operation],
      ),
    );
    expect(declaration.rows[0]).toBeDefined();
    const retry = await as(db, "authenticated", recused.authUserId, () =>
      db.query(
        "select public.recuse_from_membership_application($1,'Synthetic conflict declaration',$2)",
        [app.id, operation],
      ),
    );
    expect(retry.rows[0]).toBeDefined();
    await expect(
      db.query(
        "delete from membership_private.application_review_recusals where application_id=$1",
        [app.id],
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      screen(recused.authUserId, app.id, "c1000000-0000-4000-8000-000000000020"),
    ).rejects.toThrow("reviewer_recused_from_application");
    await screen(replacement.authUserId, app.id, "c1000000-0000-4000-8000-000000000016");
    await expect(
      decide(recused.authUserId, app.id, "c1000000-0000-4000-8000-000000000017"),
    ).rejects.toThrow("reviewer_recused_from_application");
    const completed = await decide(
      replacement.authUserId,
      app.id,
      "c1000000-0000-4000-8000-000000000018",
    );
    expect(completed.rows[0]!.member_id).toBeTruthy();
  });

  it("denies recusal by an authenticated user without parish review authority", async () => {
    const app = await application();
    const outsider = await seed.person(db, { account: "active", membership: "active" });
    await expect(
      as(db, "authenticated", outsider.authUserId, () =>
        db.query(
          "select public.recuse_from_membership_application($1,'Synthetic conflict declaration',$2)",
          [app.id, "c1000000-0000-4000-8000-000000000019"],
        ),
      ),
    ).rejects.toThrow("application_recusal_denied");
  });
});
