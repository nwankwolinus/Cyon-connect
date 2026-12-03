import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, type Db, freshDb, seed } from "../support/db";

let db: Db;
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
type QueueRow = {
  application_reference: string;
  submitted_at: string;
  application_status: string;
  applicant_name: string | null;
  screening_outcome: string | null;
  is_resubmission: boolean;
  consent_gate: string | null;
};

async function reviewer(
  position: "secretary" | "president" | "pro",
  permissions = ["membership_application.queue.read", "membership_application.details.read"],
  expiredPermission?: string,
) {
  const person = await seed.person(db, { membership: "active", account: "active" });
  const appointment = await db.query<{ id: string }>(
    `insert into authorization_private.executive_appointments
      (account_id, position_code, org_unit_id, appointment_reference,
       assigned_by_auth_user_id, assigned_by_reference)
     values ($1,$2,$3,$4,$5,'authenticated-authorized-operation') returning id`,
    [
      person.accountId,
      position,
      parishId,
      `synthetic-${position}-${person.authUserId}`,
      person.authUserId,
    ],
  );
  for (const permission of permissions) {
    await db.query(
      `insert into authorization_private.executive_permission_grants
        (appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference, granted_at, expires_at)
       values ($1,$2,$3,'authenticated-authorized-operation',$4,
         case when $2=$5 then clock_timestamp()-interval '1 day' else clock_timestamp() end,
         case when $2=$5 then clock_timestamp()-interval '1 second' else null end)`,
      [
        appointment.rows[0]!.id,
        permission,
        person.authUserId,
        `grant-${permission}-${person.authUserId}`,
        expiredPermission ?? null,
      ],
    );
  }
  return { ...person, appointmentId: appointment.rows[0]!.id };
}

async function application(
  options: {
    owner?: string;
    status?: "submitted" | "under_review" | "on_hold" | "closed" | "draft";
    name?: string;
    consentRequired?: boolean;
    parish?: string;
  } = {},
) {
  const owner = options.owner ?? (await seed.authUser(db));
  const inserted = await db.query<{
    id: string;
    public_reference: string;
    submitted_at: string | null;
  }>(
    `insert into membership_private.applications
      (applicant_auth_id, org_unit_id, status, submitted_at, guidance_consent_required, screening_outcome)
     values ($1,$2,$3,case when $3='draft' then null else clock_timestamp() end,$4,
       null)
     returning id, public_reference, submitted_at`,
    [
      owner,
      options.parish ?? parishId,
      options.status ?? "submitted",
      options.consentRequired ?? false,
    ],
  );
  await db.query(
    `insert into membership_private.application_data(application_id, applicant_payload)
     values ($1,$2::jsonb)`,
    [
      inserted.rows[0]!.id,
      JSON.stringify({
        identity: {
          firstName: options.name ?? "Synthetic",
          middleName: "Test",
          surname: "Applicant",
          sex: "private-sex",
        },
        contact: { verifiedEmail: "synthetic@example.invalid", primaryPhone: "+10000000000" },
        addresses: {
          residential: {
            street: "private street",
            area: "private area",
            city: "Test City",
            state: "TS",
            country: "Test",
          },
        },
        sacraments: {
          baptism: {
            status: "received",
            date: "2000-01-01",
            place: "private church",
            evidence: "never-leak",
          },
        },
        parishHistory: {
          currentlyBelongsElsewhere: false,
          currentParish: { name: "Test Parish", location: "Test" },
          journey: "synthetic",
        },
        occupation: { status: "employed", description: "synthetic role" },
        societies: ["synthetic society"],
        emergencyContact: { name: "never leak" },
      }),
    ],
  );
  return inserted.rows[0]!;
}

async function queue(authUserId: string, args: unknown[] = [null, null, null, null, 26]) {
  return as(db, "authenticated", authUserId, () =>
    db.query<QueueRow>(
      "select * from public.list_membership_application_review_queue($1,$2,$3,$4,$5)",
      args,
    ),
  );
}

async function detail(authUserId: string, reference: string) {
  return as(db, "authenticated", authUserId, () =>
    db.query<{ get_membership_application_review_detail: Record<string, unknown> | null }>(
      "select public.get_membership_application_review_detail($1)",
      [reference],
    ),
  );
}

beforeAll(async () => {
  db = await freshDb();
}, 60_000);
afterAll(async () => db.close());

describe("membership review queue and protected detail", () => {
  it("permits a parish reviewer and returns only the queue projection", async () => {
    const secretary = await reviewer("secretary");
    const app = await application({ name: "QueueOnly" });
    const result = await queue(secretary.authUserId);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      application_reference: app.public_reference,
      application_status: "submitted",
      applicant_name: "QueueOnly Test Applicant",
      consent_gate: null,
    });
    expect(Object.keys(result.rows[0]!)).toEqual([
      "application_reference",
      "submitted_at",
      "application_status",
      "applicant_name",
      "screening_outcome",
      "is_resubmission",
      "consent_gate",
    ]);
  });

  it("denies missing, revoked and expired authority and blocks direct private table reads", async () => {
    const unauthorized = await seed.person(db, { membership: "active", account: "active" });
    await expect(queue(unauthorized.authUserId)).rejects.toThrow();
    const revoked = await reviewer("secretary");
    const queueGrant = await db.query<{ id: string }>(
      `select id from authorization_private.executive_permission_grants
       where appointment_id=$1 and permission_code='membership_application.queue.read'`,
      [revoked.appointmentId],
    );
    await db.query(
      `update authorization_private.executive_permission_grants
       set revoked_at=clock_timestamp(), revoked_by_auth_user_id=$2, revocation_reference='synthetic-test-revocation'
       where id=$1`,
      [queueGrant.rows[0]!.id, revoked.authUserId],
    );
    await expect(queue(revoked.authUserId)).rejects.toThrow();
    const expired = await reviewer(
      "secretary",
      ["membership_application.queue.read"],
      "membership_application.queue.read",
    );
    await expect(queue(expired.authUserId)).rejects.toThrow();
    await expect(
      as(db, "authenticated", expired.authUserId, () =>
        db.query("select * from membership_private.applications"),
      ),
    ).rejects.toThrow();
    await expect(
      as(db, "authenticated", expired.authUserId, () =>
        db.query("select * from membership_private.application_data"),
      ),
    ).rejects.toThrow();
    await expect(
      as(db, "authenticated", expired.authUserId, () =>
        db.query("select * from membership_private.application_guidance_consent_evidence_refs"),
      ),
    ).rejects.toThrow();
  });

  it("keeps RPCs security-definer, fixed-path, postgres-owned, and authenticated-only", async () => {
    const functions = await db.query<{
      proname: string;
      prosecdef: boolean;
      owner: string;
      proconfig: string[] | null;
    }>(
      `select p.proname, p.prosecdef, pg_catalog.pg_get_userbyid(p.proowner) as owner, p.proconfig
       from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.proname in (
         'can_read_membership_application_review_queue',
         'list_membership_application_review_queue',
         'get_membership_application_review_detail'
       )`,
    );
    expect(functions.rows).toHaveLength(3);
    for (const fn of functions.rows) {
      expect(fn.prosecdef).toBe(true);
      expect(fn.owner).toBe("postgres");
      expect(fn.proconfig).toContain('search_path=""');
    }
    expect(
      (
        await db.query<{ allowed: boolean }>(
          `select has_function_privilege('authenticated', 'public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer)', 'EXECUTE') allowed`,
        )
      ).rows[0]!.allowed,
    ).toBe(true);
    expect(
      (
        await db.query<{ allowed: boolean }>(
          `select has_function_privilege('anon', 'public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer)', 'EXECUTE') allowed`,
        )
      ).rows[0]!.allowed,
    ).toBe(false);
    expect(
      (
        await db.query<{ allowed: boolean }>(
          `select has_function_privilege('service_role', 'public.list_membership_application_review_queue(text,text,timestamptz,uuid,integer)', 'EXECUTE') allowed`,
        )
      ).rows[0]!.allowed,
    ).toBe(false);
  });

  it("excludes own applications, other parish rows and unrelated terminal states while showing a final decision", async () => {
    const secretary = await reviewer("secretary");
    const anotherParish = await seed.orgUnit(db, "parish", "Synthetic Other Parish");
    const own = await application({ owner: secretary.authUserId });
    const outside = await application({ parish: anotherParish });
    const draft = await application({ status: "draft" });
    const visible = await application({ name: "Visible" });
    const result = await queue(secretary.authUserId);
    const visibleReferences = result.rows.map((row) => row.application_reference);
    expect(visibleReferences).toContain(visible.public_reference);
    expect(visibleReferences).not.toContain(own.public_reference);
    expect(visibleReferences).not.toContain(outside.public_reference);
    expect(visibleReferences).not.toContain(draft.public_reference);
    await expect(detail(secretary.authUserId, own.public_reference)).resolves.toMatchObject({
      rows: [{ get_membership_application_review_detail: null }],
    });
    await expect(detail(secretary.authUserId, outside.public_reference)).resolves.toMatchObject({
      rows: [{ get_membership_application_review_detail: null }],
    });
    const closed = await application({ status: "closed" });
    await expect(detail(secretary.authUserId, closed.public_reference)).resolves.toMatchObject({
      rows: [{ get_membership_application_review_detail: null }],
    });
    const rejected = await application();
    await db.query("update membership_private.applications set status='rejected' where id=$1", [
      rejected.id,
    ]);
    await expect(detail(secretary.authUserId, rejected.public_reference)).resolves.toMatchObject({
      rows: [{ get_membership_application_review_detail: { status: "rejected" } }],
    });
    expect(draft.public_reference).not.toBe(visible.public_reference);
  });

  it("limits metadata-only review audit reads to the approved audit permission", async () => {
    const president = await reviewer("president", [
      "membership_application.queue.read",
      "membership_application.details.read",
      "membership_review_security_audit.read",
    ]);
    const secretary = await reviewer("secretary");
    const app = await application();
    const operationId = "d1000000-0000-4000-8000-000000000001";
    await db.query(
      `insert into membership_private.security_audit_events(
         actor_kind, actor_auth_id, target_application_id, action, outcome, failure_category, correlation_id
       ) values ('authenticated_user',$1,$2,'membership_application.rejected','denied','authorization_denied',$3)`,
      [secretary.authUserId, app.id, operationId],
    );
    const events = await as(db, "authenticated", president.authUserId, () =>
      db.query("select * from public.read_membership_application_review_audit($1)", [
        app.public_reference,
      ]),
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]).toMatchObject({
      actor_auth_id: secretary.authUserId,
      action: "membership_application.rejected",
      outcome: "denied",
      failure_category: "authorization_denied",
      correlation_id: operationId,
    });
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query("select * from public.read_membership_application_review_audit($1)", [
          app.public_reference,
        ]),
      ),
    ).rejects.toThrow("membership_review_audit_denied");
    const reads = await db.query(
      `select id from authorization_private.authorization_audit
       where action_code='membership_review_security_audit.read' and resource_id=$1`,
      [app.id],
    );
    expect(reads.rows).toHaveLength(1);
  });

  it("returns a least-data detail projection and applies the more restrictive PRO view", async () => {
    const pro = await reviewer("pro");
    const app = await application({ name: "Sensitive" });
    const response = await detail(pro.authUserId, app.public_reference);
    const projection = response.rows[0]!.get_membership_application_review_detail!;
    const serialized = JSON.stringify(projection);
    expect(serialized).toContain("Sensitive");
    expect(serialized).not.toContain("private-sex");
    expect(serialized).not.toContain("private street");
    expect(serialized).not.toContain("private church");
    expect(serialized).not.toContain("never leak");
    expect(projection).toMatchObject({ consentGate: "clear" });

    const consentApp = await application({ consentRequired: true });
    const consentProjection = (await detail(pro.authUserId, consentApp.public_reference)).rows[0]!
      .get_membership_application_review_detail!;
    expect(consentProjection.consentGate).toBe("blocked");
    expect(JSON.stringify(consentProjection)).not.toContain("evidence");
  });

  it("gives PRO only consent status while Secretary and President do not receive it", async () => {
    const pro = await reviewer("pro");
    const secretary = await reviewer("secretary");
    const president = await reviewer("president");
    const app = await application({ consentRequired: true });
    const proQueue = await queue(pro.authUserId);
    expect(proQueue.rows[0]!.consent_gate).toBe("blocked");
    expect((await queue(secretary.authUserId)).rows[0]!.consent_gate).toBeNull();
    expect((await queue(president.authUserId)).rows[0]!.consent_gate).toBeNull();
    expect(
      (await detail(secretary.authUserId, app.public_reference)).rows[0]!
        .get_membership_application_review_detail,
    ).toMatchObject({ consentGate: null });
  });

  it("enforces filters, bounded limits and keyset pagination", async () => {
    const secretary = await reviewer("secretary");
    const old = await application({ name: "PageOne" });
    const newRow = await application({ name: "PageTwo" });
    const first = await queue(secretary.authUserId, [null, null, null, null, 1]);
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0]!.application_reference).toBe(newRow.public_reference);
    const next = await queue(secretary.authUserId, [
      null,
      null,
      first.rows[0]!.submitted_at,
      first.rows[0]!.application_reference,
      1,
    ]);
    expect(next.rows).toHaveLength(1);
    expect(next.rows[0]!.application_reference).toBe(old.public_reference);
    await expect(queue(secretary.authUserId, ["approved", null, null, null, 1])).rejects.toThrow();
    await expect(queue(secretary.authUserId, [null, null, null, null, 52])).rejects.toThrow();
    await expect(
      queue(secretary.authUserId, [null, "x".repeat(101), null, null, 1]),
    ).rejects.toThrow();
  });

  it("denies anonymous function execution", async () => {
    await expect(
      as(db, "anon", null, () =>
        db.query<QueueRow>(
          "select * from public.list_membership_application_review_queue(null,null,null,null,1)",
        ),
      ),
    ).rejects.toThrow();
  });
});
