import { afterEach, describe, expect, it } from "vitest";
import { as, freshDb, seed, type Db } from "../support/db";

let db: Db = undefined!;

afterEach(async () => {
  const completedDb = db;
  db = undefined!;
  if (completedDb) await completedDb.close();
});

async function createTechnicalDirector(authUserId: string, parishId: string) {
  const accountId = await seed.nonMemberExecutiveAccount(db, authUserId, "active");
  const appointment = await db.query<{ id: string }>(
    `insert into authorization_private.executive_appointments
       (account_id, position_code, org_unit_id, appointment_reference,
        assigned_by_auth_user_id, assigned_by_reference)
     values ($1,'technical_director',$2,'synthetic-td-appointment',null,'controlled-bootstrap:test')
     returning id`,
    [accountId, parishId],
  );
  await db.query(
    `insert into authorization_private.executive_permission_grants
       (appointment_id, permission_code, granted_by_auth_user_id,
        granted_by_reference, grant_reference)
     select $1, permission_code, null, 'controlled-bootstrap:test',
            'synthetic-' || permission_code
     from authorization_private.executive_position_permission_ceiling ceiling
     where ceiling.position_code='technical_director'
       and not exists (
         select 1
         from authorization_private.executive_permission_grants g
         where g.appointment_id=$1
           and g.permission_code=ceiling.permission_code
           and g.revoked_at is null
       )`,
    [appointment.rows[0]!.id],
  );
  return { accountId, appointmentId: appointment.rows[0]!.id };
}

describe("authenticated Technical Admin workspace context", () => {
  it("returns only the caller's active non-member appointment and live ceiling grants", async () => {
    db = await freshDb();
    const ownerId = await seed.authUser(db);
    const otherId = await seed.authUser(db);
    const unconfirmedId = await seed.authUser(db);
    const parishId = await seed.parishId(db);
    await db.query("update auth.users set email_confirmed_at=now() where id in ($1,$2)", [
      ownerId,
      otherId,
    ]);
    const { appointmentId } = await createTechnicalDirector(ownerId, parishId);
    await createTechnicalDirector(unconfirmedId, parishId).catch(() => {
      // Unique active TD index enforces one active TD; test unconfirmed user denial independently.
    });

    const result = await as(db, "authenticated", ownerId, () =>
      db.query<{ context: Record<string, unknown> }>(
        "select public.get_current_technical_director_workspace_context() as context",
      ),
    );
    const context = result.rows[0]?.context;
    expect(context).toMatchObject({
      appointment_id: appointmentId,
      account_type: "non_member_executive",
      account_status: "active",
      member_id: null,
      position_code: "technical_director",
      parish_id: parishId,
      has_unapproved_live_permissions: false,
    });
    expect(context?.permission_codes).toEqual([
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
    ]);
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int as count from public.members where id in (select member_id from public.user_accounts where auth_user_id=$1)",
          [ownerId],
        )
      ).rows[0]?.count,
    ).toBe(0);

    const otherResult = await as(db, "authenticated", otherId, () =>
      db.query<{ context: unknown }>(
        "select public.get_current_technical_director_workspace_context() as context",
      ),
    );
    expect(otherResult.rows[0]?.context).toBeNull();

    await expect(
      as(db, "authenticated", unconfirmedId, () =>
        db.query("select public.get_current_technical_director_workspace_context()"),
      ),
    ).rejects.toThrow(/technical_director_workspace_not_authorized/i);
  }, 60_000);

  it("reflects revoked grants, excludes revoked appointments and inactive accounts, and denies anon/service_role", async () => {
    db = await freshDb();
    const ownerId = await seed.authUser(db);
    const parishId = await seed.parishId(db);
    await db.query("update auth.users set email_confirmed_at=now() where id=$1", [ownerId]);
    const { accountId, appointmentId } = await createTechnicalDirector(ownerId, parishId);
    await db.query(
      `update authorization_private.executive_permission_grants
       set revoked_at=clock_timestamp(), revoked_by_auth_user_id=$2,
           revocation_reference='synthetic-revocation'
       where appointment_id=$1 and permission_code='executive.role.assign'`,
      [appointmentId, ownerId],
    );

    const result = await as(db, "authenticated", ownerId, () =>
      db.query<{ context: { permission_codes: string[] } }>(
        "select public.get_current_technical_director_workspace_context() as context",
      ),
    );
    expect(result.rows[0]?.context.permission_codes).not.toContain("executive.role.assign");
    expect(result.rows[0]?.context.permission_codes).toHaveLength(11);

    // Suspended/inactive account must not be authorized even while appointment is unrevoked.
    await db.query("update public.user_accounts set account_status='suspended' where id=$1", [
      accountId,
    ]);
    const suspendedResult = await as(db, "authenticated", ownerId, () =>
      db.query<{ context: unknown }>(
        "select public.get_current_technical_director_workspace_context() as context",
      ),
    );
    expect(suspendedResult.rows[0]?.context).toBeNull();

    // Reactivate account, then revoke appointment: revoked appointment must return NULL.
    await db.query("update public.user_accounts set account_status='active' where id=$1", [
      accountId,
    ]);
    await db.query(
      `update authorization_private.executive_appointments
       set revoked_at=clock_timestamp(), revoked_by_auth_user_id=$2,
           revocation_reference='synthetic-appointment-revocation'
       where id=$1`,
      [appointmentId, ownerId],
    );
    const revokedResult = await as(db, "authenticated", ownerId, () =>
      db.query<{ context: unknown }>(
        "select public.get_current_technical_director_workspace_context() as context",
      ),
    );
    expect(revokedResult.rows[0]?.context).toBeNull();

    await expect(
      as(db, "anon", null, () =>
        db.query("select public.get_current_technical_director_workspace_context()"),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      as(db, "service_role", null, () =>
        db.query("select public.get_current_technical_director_workspace_context()"),
      ),
    ).rejects.toThrow(/permission denied/i);
  }, 60_000);
});
