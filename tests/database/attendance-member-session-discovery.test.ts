import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, type Db, freshDb, seed } from "../support/db";

type Person = Awaited<ReturnType<typeof seed.person>>;

let db: Db;
let parishId: string;
let otherParishId: string;
let activeMember: Person;
let inactiveAccountMember: Person;
let inactiveMembership: Person;
let otherParishMember: Person;

async function createOpenSession(
  orgUnitId: string,
  creatorAuthUserId: string,
  creatorAccountId: string,
  options: { title: string; opensInMinutes?: number; closesInMinutes?: number; status?: string },
) {
  const appointmentId = (
    await db.query<{ id: string }>(
      `insert into authorization_private.executive_appointments
         (account_id, position_code, org_unit_id, appointment_reference,
          assigned_by_auth_user_id, assigned_by_reference)
       values ($1, 'president', $2, $3, $4, 'authenticated-authorized-operation')
       returning id`,
      [creatorAccountId, orgUnitId, `fixture-${options.title}`, creatorAuthUserId],
    )
  ).rows[0]!.id;
  const opensInMinutes = options.opensInMinutes ?? -5;
  const closesInMinutes = options.closesInMinutes ?? 60;
  return (
    await db.query<{ session_reference: string }>(
      `insert into attendance_private.attendance_sessions (
         org_unit_id, meeting_title, meeting_category, scheduled_starts_at, scheduled_ends_at,
         status, window_opens_at, late_after_at, window_closes_at,
         location_verification_required, opened_at,
         opened_by_auth_user_id, created_by_auth_user_id, created_by_appointment_id
       ) values (
         $1, $2, 'monthly_general_meeting', now(), now() + interval '2 hours',
         $3, now() + ($4 * interval '1 minute'),
         now() + ($4 * interval '1 minute') + interval '15 minutes',
         now() + ($5 * interval '1 minute'), false,
         case when $3 = 'open' then clock_timestamp() else null end,
         case when $3 = 'open' then $6::uuid else null end, $6::uuid, $7::uuid
       ) returning public_reference as session_reference`,
      [
        orgUnitId,
        options.title,
        options.status ?? "open",
        opensInMinutes,
        closesInMinutes,
        creatorAuthUserId,
        appointmentId,
      ],
    )
  ).rows[0]!.session_reference;
}

beforeAll(async () => {
  db = await freshDb();
  parishId = await seed.parishId(db);
  otherParishId = await seed.orgUnit(db, "parish", "Other Test Parish");
  activeMember = await seed.person(db, { orgUnitId: parishId, membership: "active" });
  inactiveAccountMember = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "suspended",
  });
  inactiveMembership = await seed.person(db, {
    orgUnitId: parishId,
    membership: "inactive",
    account: "active",
  });
  otherParishMember = await seed.person(db, {
    orgUnitId: otherParishId,
    membership: "active",
  });

  const currentSessionCreator = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
  });
  await createOpenSession(
    parishId,
    currentSessionCreator.authUserId,
    currentSessionCreator.accountId,
    {
      title: "Open Now",
    },
  );
  const futureSessionCreator = await seed.person(db, { orgUnitId: parishId, membership: "active" });
  await createOpenSession(
    parishId,
    futureSessionCreator.authUserId,
    futureSessionCreator.accountId,
    {
      title: "Opens Later",
      opensInMinutes: 30,
    },
  );
  const expiredSessionCreator = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
  });
  await createOpenSession(
    parishId,
    expiredSessionCreator.authUserId,
    expiredSessionCreator.accountId,
    {
      title: "Expired",
      opensInMinutes: -30,
      closesInMinutes: -1,
    },
  );
  const draftSessionCreator = await seed.person(db, { orgUnitId: parishId, membership: "active" });
  await createOpenSession(parishId, draftSessionCreator.authUserId, draftSessionCreator.accountId, {
    title: "Draft",
    status: "draft",
  });
  const otherSessionCreator = await seed.person(db, {
    orgUnitId: otherParishId,
    membership: "active",
  });
  await createOpenSession(
    otherParishId,
    otherSessionCreator.authUserId,
    otherSessionCreator.accountId,
    {
      title: "Other Parish",
    },
  );
}, 60_000);

afterAll(async () => {
  if (db) await db.close();
});

describe("member attendance session discovery RPC", () => {
  it("returns only open, unexpired sessions and never returns QR token material", async () => {
    const result = await as(db, "authenticated", activeMember.authUserId, () =>
      db.query<{
        meeting_title: string;
        check_in_available: boolean;
        session_reference: string;
        location_verification_required: boolean;
      }>("select * from public.list_my_available_attendance_sessions(20)"),
    );

    expect(result.rows.map((row) => row.meeting_title)).toEqual(["Open Now", "Opens Later"]);
    expect(result.rows.map((row) => row.check_in_available)).toEqual([true, false]);
    expect(Object.keys(result.rows[0] ?? {}).sort()).toEqual([
      "check_in_available",
      "late_after_at",
      "location_verification_required",
      "meeting_category",
      "meeting_title",
      "scheduled_starts_at",
      "session_reference",
      "window_closes_at",
      "window_opens_at",
    ]);
  });

  it("requires an active member account and active parish membership", async () => {
    await expect(
      as(db, "authenticated", inactiveAccountMember.authUserId, () =>
        db.query("select * from public.list_my_available_attendance_sessions(20)"),
      ),
    ).rejects.toThrow(/attendance_member_account_ineligible/);
    await expect(
      as(db, "authenticated", inactiveMembership.authUserId, () =>
        db.query("select * from public.list_my_available_attendance_sessions(20)"),
      ),
    ).rejects.toThrow(/attendance_member_status_ineligible/);
  });

  it("derives parish scope from the caller and excludes sessions from other parishes", async () => {
    const result = await as(db, "authenticated", otherParishMember.authUserId, () =>
      db.query<{ meeting_title: string }>(
        "select * from public.list_my_available_attendance_sessions(20)",
      ),
    );
    expect(result.rows.map((row) => row.meeting_title)).toEqual(["Other Parish"]);
  });

  it("rejects anonymous callers and invalid limits", async () => {
    await expect(
      as(db, "authenticated", null, () =>
        db.query("select * from public.list_my_available_attendance_sessions(20)"),
      ),
    ).rejects.toThrow(/attendance_unauthenticated/);
    await expect(
      as(db, "authenticated", activeMember.authUserId, () =>
        db.query("select * from public.list_my_available_attendance_sessions(51)"),
      ),
    ).rejects.toThrow(/attendance_session_limit_invalid/);
  });
});
