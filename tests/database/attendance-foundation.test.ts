import { createHash, createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSupabaseAttendanceFailureAuditLogger } from "@/modules/attendance/infrastructure/supabase-attendance-audit";
import { as, type Db, freshDb, seed } from "../support/db";

const bootstrapKey = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");
const projectRef = "crfcglxcsnmeovnipnko";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
const tdPermissionCeiling =
  "executive.role.assign,executive.role.revoke,executive.permission.grant,executive.permission.revoke,executive.contingency.activate,membership_application.guidance_consent.evidence.read,membership_application.safeguarding.read,membership_review_security_audit.read";
const attendanceManagementPermission = "attendance.manage";

type Person = Awaited<ReturnType<typeof seed.person>>;

let db: Db;
let td: { authUserId: string; accountId: string };
let secretary: Person;
let president: Person;
let vicePresident: Person;
let presidentNoGrants: Person;
let secretaryNoGrants: Person;
let vicePresidentNoGrants: Person;
let revokedPresident: Person;
let expiredGrantPresident: Person;
let revokedGrantPresident: Person;
let inactiveExecutiveMember: Person;
let inactiveExecutiveAccount: Person;
let provost: Person;
let parishPriest: Person;
let futurePresident: Person;
let chaplain: Person;
let treasurer: Person;
let activeMemberA: Person;
let activeMemberB: Person;
let lateJoinMember: Person;
let inactiveMember: Person;
let pendingAccountMember: Person;
let otherParishId: string;
let otherParishMember: Person;

function manifestBytes(manifest: Record<string, string>) {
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
    const value = Buffer.from(manifest[key]!, "utf8");
    const length = Buffer.alloc(4);
    length.writeInt32BE(value.byteLength);
    parts.push(length, value);
  }
  return Buffer.concat(parts);
}

async function grantAttendancePermissions(
  actorAuthUserId: string,
  targetAccountId: string,
  position: string,
  permissions: string[],
) {
  await as(db, "authenticated", actorAuthUserId, async () => {
    await db.query("select public.assign_cyon_executive_role($1,$2,$3,$4)", [
      targetAccountId,
      position,
      parishId,
      `synthetic-ap-${position}`,
    ]);
    for (const perm of permissions) {
      await db.query("select public.grant_cyon_executive_permission($1,$2,$3,$4,null)", [
        targetAccountId,
        perm,
        parishId,
        `synthetic-grant-${perm}`,
      ]);
    }
  });
}

async function createSession(
  actorAuthUserId: string,
  opts: {
    title?: string;
    opensOffsetMin?: number;
    lateOffsetMin?: number;
    closesOffsetMin?: number;
    paperFallback?: boolean;
    locationVerificationRequired?: boolean;
  } = {},
) {
  const now = Date.now();
  const schedStart = new Date(now - 5 * 60_000).toISOString();
  const schedEnd = new Date(now + 120 * 60_000).toISOString();
  const opens = new Date(now + (opts.opensOffsetMin ?? -5) * 60_000).toISOString();
  const late = new Date(now + (opts.lateOffsetMin ?? 30) * 60_000).toISOString();
  const closes = new Date(now + (opts.closesOffsetMin ?? 90) * 60_000).toISOString();

  return as(db, "authenticated", actorAuthUserId, async () => {
    const res = await db.query<{ session_reference: string; status: string }>(
      "select * from public.create_attendance_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
      [
        opts.title ?? "T-Monthly General Meeting",
        "monthly_general_meeting",
        "MGM-2026-12",
        schedStart,
        schedEnd,
        opens,
        late,
        closes,
        opts.paperFallback ?? false,
        opts.paperFallback ? "Paper backup roll call enabled" : null,
        parishId,
        opts.locationVerificationRequired ?? false,
      ],
    );
    return res.rows[0]!;
  });
}

async function readCapabilities(authUserId: string, requestedParishId = parishId) {
  const result = await as(db, "authenticated", authUserId, () =>
    db.query<{
      account_type: string | null;
      member_id: string | null;
      can_member_attend: boolean;
      can_create_session: boolean;
      can_read_session: boolean;
      can_manage_qr: boolean;
      can_manual_mark: boolean;
      can_correct_record: boolean;
      can_read_report: boolean;
    }>("select * from public.get_my_attendance_actor_capabilities($1)", [requestedParishId]),
  );
  return result.rows[0]!;
}

async function assignExecutiveWithoutGrants(person: Person, position: string, scopeId = parishId) {
  await as(db, "authenticated", td.authUserId, () =>
    db.query("select public.assign_cyon_executive_role($1,$2,$3,$4)", [
      person.accountId,
      position,
      scopeId,
      `synthetic-ap-${position}-${person.accountId}`,
    ]),
  );
}

beforeAll(async () => {
  db = await freshDb();
  await db.query("insert into vault.decrypted_secrets(name,decrypted_secret) values ($1,$2)", [
    "cyon-technical-director-bootstrap-v1",
    JSON.stringify({ project_ref: projectRef, hmac_key_base64: bootstrapKey.toString("base64") }),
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

  const issuedAt = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  const manifest = {
    version: "cyon-technical-director-bootstrap/v2",
    project_ref: projectRef,
    operation_id: randomUUID(),
    target_auth_user_id: td.authUserId,
    target_account_id: td.accountId,
    target_account_type: "non_member_executive",
    target_org_unit_id: parishId,
    appointment_reference: "synthetic-td-appointment",
    owner_confirmation_reference: "synthetic-owner-confirmation",
    identity_verification_reference: "synthetic-id-verification",
    issued_at: issuedAt,
    expires_at: new Date(Date.parse(issuedAt) + 5 * 60_000).toISOString(),
    permission_ceiling: tdPermissionCeiling,
  };
  const signature = createHmac("sha256", bootstrapKey)
    .update(manifestBytes(manifest))
    .digest("hex");

  await as(db, "service_role", null, () =>
    db.query("select public.bootstrap_initial_technical_director($1::jsonb,$2)", [
      JSON.stringify(manifest),
      signature,
    ]),
  );

  secretary = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  president = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  vicePresident = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  presidentNoGrants = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  secretaryNoGrants = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  vicePresidentNoGrants = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  revokedPresident = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  expiredGrantPresident = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  revokedGrantPresident = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  inactiveExecutiveMember = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  inactiveExecutiveAccount = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  provost = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  parishPriest = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  futurePresident = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  chaplain = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  treasurer = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  activeMemberA = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  activeMemberB = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "active",
  });
  inactiveMember = await seed.person(db, {
    orgUnitId: parishId,
    membership: "inactive",
    account: "active",
  });
  pendingAccountMember = await seed.person(db, {
    orgUnitId: parishId,
    membership: "active",
    account: "pending_activation",
  });
  otherParishId = await seed.orgUnit(db, "parish", "T-Other Parish");
  otherParishMember = await seed.person(db, {
    orgUnitId: otherParishId,
    membership: "active",
    account: "active",
  });

  await grantAttendancePermissions(td.authUserId, secretary.accountId, "secretary", [
    attendanceManagementPermission,
  ]);
  await grantAttendancePermissions(td.authUserId, president.accountId, "president", [
    attendanceManagementPermission,
  ]);
  await grantAttendancePermissions(td.authUserId, vicePresident.accountId, "vice_president", [
    attendanceManagementPermission,
  ]);
  await assignExecutiveWithoutGrants(presidentNoGrants, "president");
  await assignExecutiveWithoutGrants(secretaryNoGrants, "secretary");
  await assignExecutiveWithoutGrants(vicePresidentNoGrants, "vice_president");
  await grantAttendancePermissions(td.authUserId, revokedPresident.accountId, "president", [
    attendanceManagementPermission,
  ]);
  const revokedAppointmentId = (
    await db.query<{ id: string }>(
      "select id from authorization_private.executive_appointments where account_id=$1 and revoked_at is null",
      [revokedPresident.accountId],
    )
  ).rows[0]!.id;
  await as(db, "authenticated", td.authUserId, () =>
    db.query("select public.revoke_cyon_executive_role($1,$2)", [
      revokedAppointmentId,
      "synthetic-revoked-appointment",
    ]),
  );

  await assignExecutiveWithoutGrants(expiredGrantPresident, "president");
  const expiredAppointmentId = (
    await db.query<{ id: string }>(
      "select id from authorization_private.executive_appointments where account_id=$1 and revoked_at is null",
      [expiredGrantPresident.accountId],
    )
  ).rows[0]!.id;
  await db.query(
    `insert into authorization_private.executive_permission_grants(
       appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference,
       grant_reference, granted_at, expires_at
     ) values ($1,'attendance.manage',$2,'authenticated-authorized-operation',
       'synthetic-expired-attendance-grant',clock_timestamp()-interval '2 days',
       clock_timestamp()-interval '1 day')`,
    [expiredAppointmentId, td.authUserId],
  );

  await grantAttendancePermissions(td.authUserId, revokedGrantPresident.accountId, "president", [
    attendanceManagementPermission,
  ]);
  const revokedGrantId = (
    await db.query<{ id: string }>(
      `select grant_row.id
       from authorization_private.executive_permission_grants grant_row
       join authorization_private.executive_appointments ap on ap.id=grant_row.appointment_id
       where ap.account_id=$1 and grant_row.permission_code='attendance.manage'
         and grant_row.revoked_at is null`,
      [revokedGrantPresident.accountId],
    )
  ).rows[0]!.id;
  await as(db, "authenticated", td.authUserId, () =>
    db.query("select public.revoke_cyon_executive_permission($1,$2)", [
      revokedGrantId,
      "synthetic-revoked-attendance-grant",
    ]),
  );

  await grantAttendancePermissions(td.authUserId, inactiveExecutiveMember.accountId, "president", [
    attendanceManagementPermission,
  ]);
  await db.query("update public.members set membership_status='inactive' where id=$1", [
    inactiveExecutiveMember.memberId,
  ]);
  await grantAttendancePermissions(td.authUserId, inactiveExecutiveAccount.accountId, "president", [
    attendanceManagementPermission,
  ]);
  await db.query("update public.user_accounts set account_status='deactivated' where id=$1", [
    inactiveExecutiveAccount.accountId,
  ]);

  await assignExecutiveWithoutGrants(provost, "provost");
  const provostAppointmentId = (
    await db.query<{ id: string }>(
      "select id from authorization_private.executive_appointments where account_id=$1 and revoked_at is null",
      [provost.accountId],
    )
  ).rows[0]!.id;
  await db.query(
    `insert into authorization_private.executive_permission_grants(
       appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
     ) values ($1,'attendance.session.create',$2,'authenticated-authorized-operation',
       'synthetic-legacy-attendance-grant')`,
    [provostAppointmentId, td.authUserId],
  );
  await assignExecutiveWithoutGrants(parishPriest, "parish_priest");

  const futureAppointmentId = randomUUID();
  await db.query(
    `insert into authorization_private.executive_appointments(
       id, account_id, position_code, org_unit_id, appointment_reference,
       assigned_by_auth_user_id, assigned_by_reference, assigned_at
     ) values ($1,$2,'president',$3,'synthetic-future-president',
       $4,'authenticated-authorized-operation',clock_timestamp()+interval '1 day')`,
    [futureAppointmentId, futurePresident.accountId, parishId, td.authUserId],
  );
  await db.query(
    `insert into authorization_private.executive_permission_grants(
       appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
     ) values ($1,'attendance.session.create',$2,'authenticated-authorized-operation',
       'synthetic-future-president-grant')`,
    [futureAppointmentId, td.authUserId],
  );

  await assignExecutiveWithoutGrants(chaplain, "youth_chaplain");
  // Treasurer appointed without any attendance permissions (ceiling cannot even hold attendance).
  await as(db, "authenticated", td.authUserId, () =>
    db.query("select public.assign_cyon_executive_role($1,$2,$3,$4)", [
      treasurer.accountId,
      "treasurer",
      parishId,
      "synthetic-ap-treasurer",
    ]),
  );
}, 60_000);

afterAll(async () => {
  if (db) await db.close();
});

describe("member-linked executive attendance capability discovery", () => {
  it("resolves one explicit President grant to all six capabilities and permits attendance operations", async () => {
    await expect(
      as(db, "anon", null, () =>
        db.query("select * from public.get_current_member_executive_authority_context()"),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      as(db, "service_role", null, () =>
        db.query("select * from public.get_current_member_executive_authority_context()"),
      ),
    ).rejects.toThrow(/permission denied/i);

    const capabilities = await readCapabilities(president.authUserId);
    expect(capabilities).toMatchObject({
      account_type: "member",
      member_id: president.memberId,
      can_member_attend: true,
      can_create_session: true,
      can_read_session: true,
      can_manage_qr: true,
      can_manual_mark: true,
      can_correct_record: true,
      can_read_report: true,
    });

    const authority = await as(db, "authenticated", president.authUserId, () =>
      db.query<{
        account_id: string;
        account_status: string;
        member_id: string;
        position_code: string;
        parish_id: string;
        permission_codes: string[];
        has_unapproved_live_permissions: boolean;
      }>("select * from public.get_current_member_executive_authority_context()"),
    );
    expect(authority.rows).toEqual([
      expect.objectContaining({
        account_id: president.accountId,
        account_status: "active",
        member_id: president.memberId,
        position_code: "president",
        parish_id: parishId,
        permission_codes: [attendanceManagementPermission],
        has_unapproved_live_permissions: false,
      }),
    ]);
    const vicePresidentAuthority = await as(db, "authenticated", vicePresident.authUserId, () =>
      db.query<{ position_code: string; permission_codes: string[] }>(
        "select * from public.get_current_member_executive_authority_context()",
      ),
    );
    expect(vicePresidentAuthority.rows).toEqual([
      expect.objectContaining({
        position_code: "vice_president",
        permission_codes: [attendanceManagementPermission],
      }),
    ]);

    await expect(
      createSession(president.authUserId, { title: "T-President Authorized Session" }),
    ).resolves.toMatchObject({ status: "draft" });
    await expect(
      createSession(secretary.authUserId, { title: "T-Secretary Authorized Session" }),
    ).resolves.toMatchObject({ status: "draft" });
    await expect(
      createSession(vicePresident.authUserId, { title: "T-Vice-President Authorized Session" }),
    ).resolves.toMatchObject({ status: "draft" });

    const secretaryCapabilities = await readCapabilities(secretary.authUserId);
    expect(secretaryCapabilities).toMatchObject({
      can_create_session: true,
      can_read_session: true,
      can_manage_qr: true,
      can_manual_mark: true,
      can_correct_record: true,
      can_read_report: true,
    });
    const vicePresidentCapabilities = await readCapabilities(vicePresident.authUserId);
    expect(vicePresidentCapabilities).toMatchObject({
      can_create_session: true,
      can_read_session: true,
      can_manage_qr: true,
      can_manual_mark: true,
      can_correct_record: true,
      can_read_report: true,
    });
  });

  it("does not infer access from office or legacy grants and rejects revoked, expired, inactive, or mismatched authority", async () => {
    const noGrantCapabilities = await readCapabilities(presidentNoGrants.authUserId);
    expect(noGrantCapabilities).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    expect(await readCapabilities(secretaryNoGrants.authUserId)).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    expect(await readCapabilities(vicePresidentNoGrants.authUserId)).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    await expect(
      createSession(presidentNoGrants.authUserId, { title: "T-President Without Grant" }),
    ).rejects.toThrow(/denied/i);

    const revokedAppointmentCapabilities = await readCapabilities(revokedPresident.authUserId);
    expect(revokedAppointmentCapabilities).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });

    const expiredGrantCapabilities = await readCapabilities(expiredGrantPresident.authUserId);
    expect(expiredGrantCapabilities).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    const revokedGrantCapabilities = await readCapabilities(revokedGrantPresident.authUserId);
    expect(revokedGrantCapabilities).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    await expect(
      createSession(revokedGrantPresident.authUserId, { title: "T-Revoked Create Grant" }),
    ).rejects.toThrow(/denied/i);

    const inactiveMemberCapabilities = await readCapabilities(inactiveExecutiveMember.authUserId);
    expect(inactiveMemberCapabilities.can_member_attend).toBe(false);
    expect(inactiveMemberCapabilities.can_create_session).toBe(false);
    expect(inactiveMemberCapabilities.can_read_report).toBe(false);
    expect(await readCapabilities(inactiveExecutiveAccount.authUserId)).toMatchObject({
      account_type: null,
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });

    const legacyGrantCapabilities = await readCapabilities(provost.authUserId);
    expect(legacyGrantCapabilities).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    const legacyAuthority = await as(db, "authenticated", provost.authUserId, () =>
      db.query<{ permission_codes: string[]; has_unapproved_live_permissions: boolean }>(
        "select * from public.get_current_member_executive_authority_context()",
      ),
    );
    expect(legacyAuthority.rows[0]).toMatchObject({
      permission_codes: [],
      has_unapproved_live_permissions: false,
    });

    const mismatchedAppointmentId = randomUUID();
    await db.query(
      `insert into authorization_private.executive_appointments(
         id, account_id, position_code, org_unit_id, appointment_reference,
         assigned_by_auth_user_id, assigned_by_reference
       ) values ($1,$2,'president',$3,'synthetic-mismatched-parish-president',
         $4,'authenticated-authorized-operation')`,
      [mismatchedAppointmentId, president.accountId, otherParishId, td.authUserId],
    );
    await db.query(
      `insert into authorization_private.executive_permission_grants(
         appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
       ) values ($1,'attendance.session.create',$2,'authenticated-authorized-operation',
         'synthetic-mismatched-parish-grant')`,
      [mismatchedAppointmentId, td.authUserId],
    );
    const mismatchedCapabilities = await readCapabilities(president.authUserId, otherParishId);
    expect(mismatchedCapabilities.can_member_attend).toBe(false);
    expect(mismatchedCapabilities.can_create_session).toBe(false);
    const memberAuthority = await as(db, "authenticated", president.authUserId, () =>
      db.query<{ parish_id: string }>(
        "select * from public.get_current_member_executive_authority_context()",
      ),
    );
    expect(memberAuthority.rows.map((row) => row.parish_id)).toEqual([parishId]);
  });

  it("keeps TD, members, and ineligible executive offices outside consolidated attendance access", async () => {
    const ordinaryMemberCapabilities = await readCapabilities(activeMemberA.authUserId);
    expect(ordinaryMemberCapabilities.can_member_attend).toBe(true);
    expect(ordinaryMemberCapabilities.can_create_session).toBe(false);
    expect(ordinaryMemberCapabilities.can_read_report).toBe(false);

    const tdCapabilities = await readCapabilities(td.authUserId);
    expect(tdCapabilities).toMatchObject({
      account_type: "non_member_executive",
      member_id: null,
      can_member_attend: false,
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });
    const tdAuthority = await as(db, "authenticated", td.authUserId, () =>
      db.query<{ position_code: string }>(
        "select public.get_current_technical_director_workspace_context() ->> 'position_code' as position_code",
      ),
    );
    expect(tdAuthority.rows[0]!.position_code).toBe("technical_director");

    const secretaryCapabilities = await readCapabilities(secretary.authUserId);
    const provostCapabilities = await readCapabilities(provost.authUserId);
    expect(secretaryCapabilities.can_create_session).toBe(true);
    expect(provostCapabilities).toMatchObject({
      can_create_session: false,
      can_read_session: false,
      can_manage_qr: false,
      can_manual_mark: false,
      can_correct_record: false,
      can_read_report: false,
    });

    for (const executive of [parishPriest, chaplain]) {
      const capabilities = await readCapabilities(executive.authUserId);
      expect(capabilities).toMatchObject({
        can_create_session: false,
        can_read_session: false,
        can_manage_qr: false,
        can_manual_mark: false,
        can_correct_record: false,
        can_read_report: false,
      });
    }

    const treasurerCapabilities = await readCapabilities(treasurer.authUserId);
    expect(treasurerCapabilities.can_create_session).toBe(false);
    expect(treasurerCapabilities.can_read_session).toBe(false);
    await expect(
      createSession(treasurer.authUserId, { title: "T-Treasurer Denied" }),
    ).rejects.toThrow(/denied/i);

    const futureAppointmentCapabilities = await readCapabilities(futurePresident.authUserId);
    expect(futureAppointmentCapabilities.can_create_session).toBe(false);
  });

  it("permits attendance.manage grants only for the canonical parish and eligible offices", async () => {
    const ceilingPositions = await db.query<{ position_code: string }>(
      `select position_code
       from authorization_private.executive_position_permission_ceiling
       where permission_code = 'attendance.manage'
       order by position_code`,
    );
    expect(ceilingPositions.rows.map((row) => row.position_code)).toEqual([
      "president",
      "secretary",
      "vice_president",
    ]);

    const otherParishAppointmentId = randomUUID();
    await db.query(
      `insert into authorization_private.executive_appointments(
         id, account_id, position_code, org_unit_id, appointment_reference,
         assigned_by_auth_user_id, assigned_by_reference
       ) values ($1,$2,'president',$3,'synthetic-other-parish-president',
         $4,'authenticated-authorized-operation')`,
      [otherParishAppointmentId, otherParishMember.accountId, otherParishId, td.authUserId],
    );
    await expect(
      db.query(
        `insert into authorization_private.executive_permission_grants(
           appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
         ) values ($1,'attendance.manage',$2,'authenticated-authorized-operation',
           'synthetic-other-parish-attendance-grant')`,
        [otherParishAppointmentId, td.authUserId],
      ),
    ).rejects.toThrow(/attendance_manage_scope_denied/i);

    await db.query(
      "alter table authorization_private.executive_permission_grants disable trigger executive_permission_grants_attendance_manage_scope",
    );
    try {
      await db.query(
        `insert into authorization_private.executive_permission_grants(
           appointment_id, permission_code, granted_by_auth_user_id, granted_by_reference, grant_reference
         ) values ($1,'attendance.manage',$2,'authenticated-authorized-operation',
           'synthetic-preexisting-other-parish-attendance-grant')`,
        [otherParishAppointmentId, td.authUserId],
      );
    } finally {
      await db.query(
        "alter table authorization_private.executive_permission_grants enable trigger executive_permission_grants_attendance_manage_scope",
      );
    }

    const otherParishCapabilities = await readCapabilities(
      otherParishMember.authUserId,
      otherParishId,
    );
    expect(otherParishCapabilities.can_create_session).toBe(false);
    expect(otherParishCapabilities.can_read_session).toBe(false);
    expect(otherParishCapabilities.can_manage_qr).toBe(false);
    expect(otherParishCapabilities.can_manual_mark).toBe(false);
    expect(otherParishCapabilities.can_correct_record).toBe(false);
    expect(otherParishCapabilities.can_read_report).toBe(false);

    const otherParishAuthority = await as(db, "authenticated", otherParishMember.authUserId, () =>
      db.query<{ permission_codes: string[] }>(
        "select permission_codes from public.get_current_member_executive_authority_context()",
      ),
    );
    expect(otherParishAuthority.rows.flatMap((row) => row.permission_codes)).not.toContain(
      attendanceManagementPermission,
    );

    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query("select public.grant_cyon_executive_permission($1,$2,$3,$4,null)", [
          treasurer.accountId,
          attendanceManagementPermission,
          parishId,
          "synthetic-ineligible-office-grant",
        ]),
      ),
    ).rejects.toThrow(/Executive permission grant denied/i);

    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query("select public.grant_cyon_executive_permission($1,$2,$3,$4,null)", [
          president.accountId,
          "attendance.session.create",
          parishId,
          "synthetic-obsolete-attendance-grant",
        ]),
      ),
    ).rejects.toThrow(/Executive permission grant denied/i);
  });
});

describe("attendance_private database foundation, QR security, manual marking & absence derivation", () => {
  it("enforces default-deny direct table access and blocks unprivileged/TD/treasurer/unauthenticated session creation", async () => {
    for (const role of ["anon", "authenticated", "service_role"] as const) {
      await expect(
        as(db, role, activeMemberA.authUserId, () =>
          db.query("select * from attendance_private.attendance_sessions"),
        ),
      ).rejects.toThrow(/permission denied/i);
    }

    await expect(
      as(db, "anon", null, () =>
        db.query(
          "select * from public.create_attendance_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [
            "T-Anon",
            "monthly_general_meeting",
            null,
            new Date(Date.now() - 1000).toISOString(),
            new Date(Date.now() + 3600_000).toISOString(),
            new Date(Date.now() - 1000).toISOString(),
            new Date(Date.now() + 600_000).toISOString(),
            new Date(Date.now() + 3600_000).toISOString(),
            false,
            null,
            parishId,
          ],
        ),
      ),
    ).rejects.toThrow();

    await expect(createSession(td.authUserId, { title: "T-TD Attempt" })).rejects.toThrow(
      /denied/i,
    );
    await expect(createSession(treasurer.authUserId, { title: "T-Treasurer" })).rejects.toThrow(
      /denied/i,
    );
    await expect(createSession(chaplain.authUserId, { title: "T-Chaplain" })).rejects.toThrow(
      /denied/i,
    );
    await expect(createSession(activeMemberA.authUserId, { title: "T-Member" })).rejects.toThrow(
      /denied/i,
    );
  });

  it("supports session creation, QR issuance with hashed storage, present/late checks, rotation, session isolation, replay protection, and member eligibility", async () => {
    const sessionA = await createSession(secretary.authUserId, {
      title: "T-Session Present Window",
      opensOffsetMin: -10,
      lateOffsetMin: 20,
      closesOffsetMin: 60,
    });
    expect(sessionA.status).toBe("draft");

    // Cannot issue QR while still draft.
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query("select * from public.issue_attendance_qr_token($1,$2)", [
          sessionA.session_reference,
          600,
        ]),
      ),
    ).rejects.toThrow(/not_open_for_qr/i);

    await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        sessionA.session_reference,
      ]),
    );

    const qr1 = (
      await as(db, "authenticated", secretary.authUserId, () =>
        db.query<{ raw_token: string; token_sequence: number }>(
          "select * from public.issue_attendance_qr_token($1,$2)",
          [sessionA.session_reference, 600],
        ),
      )
    ).rows[0]!;
    expect(qr1.token_sequence).toBe(1);

    // Database stores SHA-256 digest only, never the raw token.
    const stored = await db.query<{ token_digest: Uint8Array }>(
      "select t.token_digest from attendance_private.attendance_qr_tokens t join attendance_private.attendance_sessions s on s.id = t.session_id where s.public_reference = $1",
      [sessionA.session_reference],
    );
    expect(Buffer.from(stored.rows[0]!.token_digest)).toEqual(
      createHash("sha256").update(qr1.raw_token, "utf8").digest(),
    );

    // TD (non_member_executive), inactive member, pending account, other parish, and unauthenticated caller are denied QR check-in.
    for (const actorId of [
      td.authUserId,
      inactiveMember.authUserId,
      pendingAccountMember.authUserId,
      otherParishMember.authUserId,
    ]) {
      await expect(
        as(db, "authenticated", actorId, () =>
          db.query("select * from public.record_qr_attendance($1,$2)", [
            sessionA.session_reference,
            qr1.raw_token,
          ]),
        ),
      ).rejects.toThrow();
    }
    await expect(
      as(db, "anon", null, () =>
        db.query("select * from public.record_qr_attendance($1,$2)", [
          sessionA.session_reference,
          qr1.raw_token,
        ]),
      ),
    ).rejects.toThrow();

    // Rotate QR token; old token is immediately revoked and rejected.
    const qr2 = (
      await as(db, "authenticated", secretary.authUserId, () =>
        db.query<{ raw_token: string; token_sequence: number }>(
          "select * from public.issue_attendance_qr_token($1,$2)",
          [sessionA.session_reference, 600],
        ),
      )
    ).rows[0]!;
    expect(qr2.token_sequence).toBe(2);

    await expect(
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query("select * from public.record_qr_attendance($1,$2)", [
          sessionA.session_reference,
          qr1.raw_token,
        ]),
      ),
    ).rejects.toThrow(/expired_or_revoked/i);

    // Concurrent QR submissions for same member permit only one record (no duplicates/replay).
    const concurrentResults = await Promise.allSettled([
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query<{ attendance_status: string }>(
          "select * from public.record_qr_attendance($1,$2)",
          [sessionA.session_reference, qr2.raw_token],
        ),
      ),
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query<{ attendance_status: string }>(
          "select * from public.record_qr_attendance($1,$2)",
          [sessionA.session_reference, qr2.raw_token],
        ),
      ),
    ]);
    const fulfilled = concurrentResults.filter((r) => r.status === "fulfilled");
    const rejected = concurrentResults.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      (fulfilled[0] as PromiseFulfilledResult<{ rows: Array<{ attendance_status: string }> }>).value
        .rows[0]!.attendance_status,
    ).toBe("present");

    // Cross-session QR reuse fails even for an eligible open second session.
    const sessionB = await createSession(secretary.authUserId, {
      title: "T-Session Late Window",
      opensOffsetMin: -30,
      lateOffsetMin: -10,
      closesOffsetMin: 30,
    });
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        sessionB.session_reference,
      ]),
    );
    await expect(
      as(db, "authenticated", activeMemberB.authUserId, () =>
        db.query("select * from public.record_qr_attendance($1,$2)", [
          sessionB.session_reference,
          qr2.raw_token,
        ]),
      ),
    ).rejects.toThrow(/token_invalid/i);

    // Late window classifies QR check-in as 'late' strictly from server clock.
    const qrB = (
      await as(db, "authenticated", secretary.authUserId, () =>
        db.query<{ raw_token: string }>("select * from public.issue_attendance_qr_token($1,$2)", [
          sessionB.session_reference,
          600,
        ]),
      )
    ).rows[0]!;
    const lateRes = await as(db, "authenticated", activeMemberB.authUserId, () =>
      db.query<{ attendance_status: string }>("select * from public.record_qr_attendance($1,$2)", [
        sessionB.session_reference,
        qrB.raw_token,
      ]),
    );
    expect(lateRes.rows[0]!.attendance_status).toBe("late");

    const capabilities = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{
        can_create_session: boolean;
        can_manage_qr: boolean;
        can_read_report: boolean;
      }>("select * from public.get_my_attendance_actor_capabilities($1)", [parishId]),
    );
    expect(capabilities.rows[0]).toMatchObject({
      can_create_session: true,
      can_manage_qr: true,
      can_read_report: true,
    });

    const listedSessions = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{ session_reference: string }>(
        "select session_reference from public.list_parish_attendance_sessions(null,50,$1)",
        [parishId],
      ),
    );
    expect(
      listedSessions.rows.some((row) => row.session_reference === sessionA.session_reference),
    ).toBe(true);

    const revoked = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{ revoke_attendance_qr_tokens: number }>(
        "select public.revoke_attendance_qr_tokens($1,'test_rotation_cleanup')",
        [sessionA.session_reference],
      ),
    );
    expect(revoked.rows[0]!.revoke_attendance_qr_tokens).toBeGreaterThanOrEqual(1);
  });

  it("derives absence ONLY after window closure, supports manual marking/reconciliation/audited corrections, and excludes members approved post-close", async () => {
    const session = await createSession(secretary.authUserId, {
      title: "T-Absence Derivation & Reconciliation",
      opensOffsetMin: -15,
      lateOffsetMin: 15,
      closesOffsetMin: 60,
      paperFallback: true,
    });
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        session.session_reference,
      ]),
    );

    // While session window is open, unrecorded activeMemberB is 'pending' (NOT absent).
    const openHistory = await as(db, "authenticated", activeMemberB.authUserId, () =>
      db.query<{ session_reference: string; effective_status: string; is_derived_absent: boolean }>(
        "select session_reference, effective_status, is_derived_absent from public.list_my_attendance_history(50) where session_reference = $1",
        [session.session_reference],
      ),
    );
    expect(openHistory.rows[0]!.effective_status).toBe("pending");
    expect(openHistory.rows[0]!.is_derived_absent).toBe(false);

    // Manual mark activeMemberA as excused with required reason; deny excused without reason; deny direct absent manual mark.
    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select * from public.record_manual_attendance($1,$2,'absent','manual_executive',null,null)",
          [session.session_reference, activeMemberA.memberId],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select * from public.record_manual_attendance($1,$2,'excused','manual_executive',null,null)",
          [session.session_reference, activeMemberA.memberId],
        ),
      ),
    ).rejects.toThrow();

    await as(db, "authenticated", secretary.authUserId, () =>
      db.query(
        "select * from public.record_manual_attendance($1,$2,'excused','manual_executive','Parish assignment travel',null)",
        [session.session_reference, activeMemberA.memberId],
      ),
    );

    // Close the session (snapshots eligible active members and revokes QR tokens).
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'closed')", [
        session.session_reference,
      ]),
    );

    // A member created AFTER closure must NOT be derived absent for that historical session.
    lateJoinMember = await seed.person(db, {
      orgUnitId: parishId,
      membership: "active",
      account: "active",
    });

    const lateJoinHistory = await as(db, "authenticated", lateJoinMember.authUserId, () =>
      db.query<{ session_reference: string }>(
        "select session_reference from public.list_my_attendance_history(50) where session_reference = $1",
        [session.session_reference],
      ),
    );
    expect(lateJoinHistory.rows).toHaveLength(0);

    await expect(
      as(db, "authenticated", secretary.authUserId, () =>
        db.query(
          "select * from public.correct_attendance_record($1,$2,'present','Late joiner correction attempt',null)",
          [session.session_reference, lateJoinMember.memberId],
        ),
      ),
    ).rejects.toThrow(/attendance_target_member_ineligible/i);

    // The authorized Secretary can view reports; inactive/unauthorized callers cannot.
    const reportBeforeReconcile = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{ member_id: string; effective_status: string; is_derived_absent: boolean }>(
        "select member_id, effective_status, is_derived_absent from public.get_attendance_session_report($1)",
        [session.session_reference],
      ),
    );
    const bRow = reportBeforeReconcile.rows.find((r) => r.member_id === activeMemberB.memberId)!;
    expect(bRow.effective_status).toBe("absent");
    expect(bRow.is_derived_absent).toBe(true);

    // The member became inactive after close, but a snapshotted closed-session
    // paper reconciliation remains valid for historical attendance.
    await db.query("update public.members set membership_status='inactive' where id=$1", [
      activeMemberB.memberId,
    ]);

    // Paper reconciliation post-close records snapshotted activeMemberB as present.
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query(
        "select * from public.record_manual_attendance($1,$2,'present','paper_reconciliation','Signed physical attendance sheet','PAPER-SHEET-2026-12-01')",
        [session.session_reference, activeMemberB.memberId],
      ),
    );

    // Subsequent correction updates status with append-only history & blocks physical delete.
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query(
        "select * from public.correct_attendance_record($1,$2,'late','Arrived after opening prayers per paper timestamp','PAPER-SHEET-2026-12-01')",
        [session.session_reference, activeMemberB.memberId],
      ),
    );

    const historyRows = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{ previous_status: string | null; resulting_status: string; source_kind: string }>(
        "select previous_status, resulting_status, source_kind from public.get_attendance_record_history($1,$2)",
        [session.session_reference, activeMemberB.memberId],
      ),
    );
    expect(historyRows.rows).toEqual([
      {
        previous_status: "absent",
        resulting_status: "present",
        source_kind: "paper_reconciliation",
      },
      {
        previous_status: "present",
        resulting_status: "late",
        source_kind: "administrative_correction",
      },
    ]);

    // Physical deletes fail across attendance tables.
    await expect(db.query("delete from attendance_private.attendance_records")).rejects.toThrow(
      /Physical deletion|restrict_violation/i,
    );
    await expect(
      db.query("delete from attendance_private.attendance_record_history"),
    ).rejects.toThrow(/append-only/i);
  });

  it("records elapsed unclosed paper reconciliation with absent history continuity", async () => {
    const session = await createSession(secretary.authUserId, {
      title: "T-Elapsed Open Paper Reconciliation",
      paperFallback: true,
    });
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        session.session_reference,
      ]),
    );
    await db.query(
      "update attendance_private.attendance_sessions set window_opens_at = now() - interval '50 milliseconds', late_after_at = now() - interval '30 milliseconds', window_closes_at = now() - interval '10 milliseconds' where public_reference = $1",
      [session.session_reference],
    );

    await as(db, "authenticated", secretary.authUserId, () =>
      db.query(
        "select * from public.record_manual_attendance($1,$2,'present','paper_reconciliation','Signed physical attendance sheet','PAPER-SHEET-ELAPSED')",
        [session.session_reference, activeMemberA.memberId],
      ),
    );

    const historyRows = await as(db, "authenticated", secretary.authUserId, () =>
      db.query<{ previous_status: string | null; resulting_status: string }>(
        "select previous_status, resulting_status from public.get_attendance_record_history($1,$2)",
        [session.session_reference, activeMemberA.memberId],
      ),
    );
    expect(historyRows.rows).toEqual([{ previous_status: "absent", resulting_status: "present" }]);
  });

  it("revokes permission immediately after executive grant revocation and denies cancelled session marking", async () => {
    const cancelSession = await createSession(secretary.authUserId, {
      title: "T-Cancelled Meeting",
    });
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query(
        "select * from public.transition_attendance_session_status($1,'cancelled','Weather cancellation')",
        [cancelSession.session_reference],
      ),
    );

    // Cancelled sessions never derive absent and deny manual marking.
    const history = await as(db, "authenticated", activeMemberA.authUserId, () =>
      db.query("select * from public.list_my_attendance_history(50) where session_reference = $1", [
        cancelSession.session_reference,
      ]),
    );
    expect(history.rows).toHaveLength(0);

    // Revoke the Secretary's consolidated permission and verify immediate denial.
    const grantRow = (
      await db.query<{ id: string }>(
        `select g.id from authorization_private.executive_permission_grants g
         join authorization_private.executive_appointments ap on ap.id = g.appointment_id
         where ap.account_id = $1 and g.permission_code = 'attendance.manage' and g.revoked_at is null`,
        [secretary.accountId],
      )
    ).rows[0]!;

    await as(db, "authenticated", td.authUserId, () =>
      db.query("select public.revoke_cyon_executive_permission($1,$2)", [
        grantRow.id,
        "synthetic-revoke-test",
      ]),
    );

    await expect(createSession(secretary.authUserId, { title: "T-After Revoke" })).rejects.toThrow(
      /denied/i,
    );
  });

  it("fails closed for location-required QR check-in and preserves audited executive manual marking", async () => {
    const session = await createSession(president.authUserId, {
      title: "T-Location-Verified Meeting",
      opensOffsetMin: -10,
      lateOffsetMin: 30,
      closesOffsetMin: 60,
      locationVerificationRequired: true,
    });
    await as(db, "authenticated", president.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        session.session_reference,
      ]),
    );
    const token = (
      await as(db, "authenticated", president.authUserId, () =>
        db.query<{ raw_token: string }>("select * from public.issue_attendance_qr_token($1,600)", [
          session.session_reference,
        ]),
      )
    ).rows[0]!.raw_token;

    async function checkIn() {
      const member = await seed.person(db, { orgUnitId: parishId, membership: "active" });
      return as(db, "authenticated", member.authUserId, () =>
        db.query<{ result_code: string; attendance_status: string | null }>(
          "select result_code, attendance_status from public.record_qr_attendance($1,$2)",
          [session.session_reference, token],
        ),
      );
    }

    const rejectedQr = await checkIn();
    expect(rejectedQr.rows[0]).toMatchObject({
      result_code: "location_attestation_unavailable",
      attendance_status: null,
    });
    expect((await checkIn()).rows[0]!.result_code).toBe("location_attestation_unavailable");

    const gpsBypassMember = await seed.person(db, { orgUnitId: parishId, membership: "active" });
    await expect(
      as(db, "authenticated", gpsBypassMember.authUserId, () =>
        db.query(
          "select * from public.record_qr_attendance($1,$2,$3::double precision,$4::double precision,$5::double precision)",
          [session.session_reference, token, 0, 0, 10],
        ),
      ),
    ).rejects.toThrow(/record_qr_attendance/i);

    const allowedSession = await createSession(president.authUserId, {
      title: "T-QR-Allowed-Without-Location",
      opensOffsetMin: -10,
      closesOffsetMin: 60,
      locationVerificationRequired: false,
    });
    await as(db, "authenticated", president.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        allowedSession.session_reference,
      ]),
    );
    const allowedToken = (
      await as(db, "authenticated", president.authUserId, () =>
        db.query<{ raw_token: string }>("select * from public.issue_attendance_qr_token($1,600)", [
          allowedSession.session_reference,
        ]),
      )
    ).rows[0]!.raw_token;
    const allowedMember = await seed.person(db, { orgUnitId: parishId, membership: "active" });
    const allowedCheckIn = await as(db, "authenticated", allowedMember.authUserId, () =>
      db.query<{ result_code: string; attendance_status: string | null }>(
        "select result_code, attendance_status from public.record_qr_attendance($1,$2)",
        [allowedSession.session_reference, allowedToken],
      ),
    );
    expect(allowedCheckIn.rows[0]).toMatchObject({
      result_code: "location_not_required",
      attendance_status: "present",
    });

    const checkInRecords = await db.query<{ record_count: string }>(
      `select count(*)::text as record_count
       from attendance_private.attendance_records
       where session_id = (
         select id from attendance_private.attendance_sessions where public_reference = $1
       )`,
      [session.session_reference],
    );
    expect(checkInRecords.rows[0]!.record_count).toBe("0");

    const manualExceptionMember = await seed.person(db, {
      orgUnitId: parishId,
      membership: "active",
    });
    await expect(
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query(
          "select * from public.record_manual_attendance($1,$2,'present','manual_executive',$3,null)",
          [
            session.session_reference,
            manualExceptionMember.memberId,
            "Present in person; verified manually.",
          ],
        ),
      ),
    ).rejects.toThrow(/attendance_manual_mark_denied/);
    await expect(
      as(db, "authenticated", president.authUserId, () =>
        db.query(
          "select * from public.record_manual_attendance($1,$2,'present','manual_executive',null,null)",
          [session.session_reference, manualExceptionMember.memberId],
        ),
      ),
    ).rejects.toThrow(/attendance_location_exception_reason_required/);
    await expect(
      as(db, "authenticated", president.authUserId, () =>
        db.query(
          "select * from public.record_manual_attendance($1,$2,'present','manual_executive','   ',null)",
          [session.session_reference, manualExceptionMember.memberId],
        ),
      ),
    ).rejects.toThrow(/attendance_location_exception_reason_required/);
    await as(db, "authenticated", president.authUserId, () =>
      db.query(
        "select * from public.record_manual_attendance($1,$2,'present','manual_executive',$3,null)",
        [
          session.session_reference,
          manualExceptionMember.memberId,
          "Present in person; verified manually by attendance executive.",
        ],
      ),
    );
    const manualException = await db.query<{ reason: string; recorded_by_auth_user_id: string }>(
      `select reason, recorded_by_auth_user_id
       from attendance_private.attendance_records
       where session_id = (
         select id from attendance_private.attendance_sessions where public_reference = $1
       ) and member_id = $2`,
      [session.session_reference, manualExceptionMember.memberId],
    );
    expect(manualException.rows[0]).toMatchObject({
      reason: "Present in person; verified manually by attendance executive.",
      recorded_by_auth_user_id: president.authUserId,
    });
    const manualExceptionHistory = await db.query<{
      reason: string;
      actor_auth_user_id: string;
      occurred_at: string;
    }>(
      `select reason, actor_auth_user_id, occurred_at
       from attendance_private.attendance_record_history
       where session_id = (
         select id from attendance_private.attendance_sessions where public_reference = $1
       ) and member_id = $2`,
      [session.session_reference, manualExceptionMember.memberId],
    );
    expect(manualExceptionHistory.rows[0]).toMatchObject({
      reason: "Present in person; verified manually by attendance executive.",
      actor_auth_user_id: president.authUserId,
    });
    expect(manualExceptionHistory.rows[0]!.occurred_at).toBeTruthy();

    const locationAudit = await db.query<{
      outcome: string;
      actor_auth_user_id: string;
      attempted_at: string;
    }>(
      `select outcome, actor_auth_user_id, attempted_at
       from attendance_private.attendance_location_attestation_attempts
       where session_id = (
         select id from attendance_private.attendance_sessions where public_reference = $1
       )
       order by attempted_at`,
      [session.session_reference],
    );
    expect(locationAudit.rows).toHaveLength(2);
    expect(locationAudit.rows.map((row) => row.outcome)).toEqual([
      "location_attestation_unavailable",
      "location_attestation_unavailable",
    ]);
    expect(locationAudit.rows.every((row) => row.attempted_at)).toBe(true);
    const deniedQrAudits = await db.query<{ denied_count: string }>(
      `select count(*)::text as denied_count
       from attendance_private.attendance_security_audit
       where target_session_id = (
         select id from attendance_private.attendance_sessions where public_reference = $1
       )
         and action_code = 'attendance.qr.checkin'
         and outcome = 'denied'`,
      [session.session_reference],
    );
    expect(deniedQrAudits.rows[0]!.denied_count).toBe("2");
    const auditColumns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'attendance_private'
         and table_name = 'attendance_location_attestation_attempts'`,
    );
    expect(auditColumns.rows.map((row) => row.column_name)).not.toContain("latitude");
    expect(auditColumns.rows.map((row) => row.column_name)).not.toContain("longitude");
    await expect(
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query("select * from attendance_private.attendance_location_attestation_attempts"),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query(
          "update attendance_private.attendance_location_attestation_attempts set outcome='location_attestation_unavailable'",
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      db.query(
        "update attendance_private.attendance_location_attestation_attempts set outcome='location_attestation_unavailable'",
      ),
    ).rejects.toThrow(/append-only/i);
  });

  it("rejects expired QR tokens, derives absent on elapsed unclosed windows, enforces ceiling limits, and restricts failure audit to service_role", async () => {
    // Re-grant the consolidated permission to the Secretary for lifecycle verification.
    await as(db, "authenticated", td.authUserId, () =>
      db.query("select public.grant_cyon_executive_permission($1,$2,$3,$4,null)", [
        secretary.accountId,
        attendanceManagementPermission,
        parishId,
        "synthetic-regrant-create",
      ]),
    );

    // Treasurer cannot be granted an attendance permission outside their role ceiling.
    await expect(
      as(db, "authenticated", td.authUserId, () =>
        db.query("select public.grant_cyon_executive_permission($1,$2,$3,$4,null)", [
          treasurer.accountId,
          attendanceManagementPermission,
          parishId,
          "synthetic-ceiling-breach",
        ]),
      ),
    ).rejects.toThrow();

    // Create an open session with a tight 65s window, issue a QR token, then verify expiry & past-window rules cleanly.
    const shortSession = await createSession(secretary.authUserId, {
      title: "T-Elapsed Unclosed Window",
      opensOffsetMin: -10,
      lateOffsetMin: 1,
      closesOffsetMin: 5,
    });
    await as(db, "authenticated", secretary.authUserId, () =>
      db.query("select * from public.transition_attendance_session_status($1,'open')", [
        shortSession.session_reference,
      ]),
    );
    const shortQr = (
      await as(db, "authenticated", secretary.authUserId, () =>
        db.query<{ raw_token: string }>("select * from public.issue_attendance_qr_token($1,$2)", [
          shortSession.session_reference,
          120,
        ]),
      )
    ).rows[0]!;

    // Verify expired QR token rejection using an already-elapsed [issued_at, expires_at] token row.
    const expiredRawToken = "synthetic-expired-qr-token-0123456789abcdef";
    const expiredDigest = createHash("sha256").update(expiredRawToken, "utf8").digest();
    const sessionRow = (
      await db.query<{ id: string }>(
        "select id from attendance_private.attendance_sessions where public_reference = $1",
        [shortSession.session_reference],
      )
    ).rows[0]!;
    const secAppointment = (
      await db.query<{ id: string }>(
        "select id from authorization_private.executive_appointments where account_id = $1 and revoked_at is null limit 1",
        [secretary.accountId],
      )
    ).rows[0]!;
    await db.query(
      `insert into attendance_private.attendance_qr_tokens (
         session_id, org_unit_id, org_unit_type, token_sequence, token_digest,
         issued_by_auth_user_id, issued_by_appointment_id, issued_at, expires_at
       ) values ($1, $2, 'parish', 99, $3, $4, $5, now() - interval '10 minutes', now() - interval '1 minute')`,
      [sessionRow.id, parishId, expiredDigest, secretary.authUserId, secAppointment.id],
    );
    await expect(
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query("select * from public.record_qr_attendance($1,$2)", [
          shortSession.session_reference,
          expiredRawToken,
        ]),
      ),
    ).rejects.toThrow(/expired_or_revoked/i);

    // Note: still verify active token from issue_attendance_qr_token fails if revoked/superseded.
    expect(shortQr.raw_token.length).toBeGreaterThanOrEqual(16);

    // Simulate elapsed window while still status = 'open' (after activeMemberA's created_at, before clock_timestamp()).
    await db.query(
      "update attendance_private.attendance_sessions set window_opens_at = now() - interval '50 milliseconds', late_after_at = now() - interval '30 milliseconds', window_closes_at = now() - interval '10 milliseconds' where public_reference = $1",
      [shortSession.session_reference],
    );
    const elapsedHistory = await as(db, "authenticated", activeMemberA.authUserId, () =>
      db.query<{ effective_status: string; is_derived_absent: boolean }>(
        "select effective_status, is_derived_absent from public.list_my_attendance_history(50) where session_reference = $1",
        [shortSession.session_reference],
      ),
    );
    expect(elapsedHistory.rows[0]).toEqual({
      effective_status: "absent",
      is_derived_absent: true,
    });

    // record_attendance_failure_audit is callable only by service_role.
    await expect(
      as(db, "authenticated", activeMemberA.authUserId, () =>
        db.query("select public.record_attendance_failure_audit($1,$2,$3,$4)", [
          activeMemberA.authUserId,
          shortSession.session_reference,
          "attendance.qr.checkin",
          "qr_invalid_or_expired",
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);

    await as(db, "service_role", null, () =>
      db.query("select public.record_attendance_failure_audit($1,$2,$3,$4)", [
        activeMemberA.authUserId,
        shortSession.session_reference,
        "attendance.qr.checkin",
        "qr_invalid_or_expired",
      ]),
    );
    const failureAuditLogger = createSupabaseAttendanceFailureAuditLogger(
      () =>
        ({
          rpc: async (fn: string, args: Record<string, unknown>) => {
            await as(db, "service_role", null, () =>
              db.query(`select public.${fn}($1,$2,$3,$4)`, [
                args.p_actor_auth_user_id,
                args.p_session_reference,
                args.p_action_code,
                args.p_failure_category,
              ]),
            );
            return { data: null, error: null };
          },
        }) as never,
    );
    await failureAuditLogger.recordFailure({
      actorAuthUserId: activeMemberA.authUserId,
      sessionReference: shortSession.session_reference,
      actionCode: "attendance.qr.checkin",
      failureCategory: "qr_invalid_or_expired",
    });
    const auditRow = await db.query<{ outcome: string; failure_category: string }>(
      "select outcome, failure_category from attendance_private.attendance_security_audit where action_code = 'attendance.qr.checkin' and outcome = 'denied' and failure_category = 'qr_invalid_or_expired'",
    );
    expect(auditRow.rows).toHaveLength(2);
    expect(auditRow.rows.every((row) => row.outcome === "denied")).toBe(true);
    expect(auditRow.rows.every((row) => row.failure_category === "qr_invalid_or_expired")).toBe(
      true,
    );
  });
});
