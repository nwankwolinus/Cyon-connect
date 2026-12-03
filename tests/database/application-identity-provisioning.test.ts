import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, type Db, freshDb, seed } from "../support/db";

const projectRef = "crfcglxcsnmeovnipnko";
const parishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
let db: Db;

beforeAll(async () => {
  db = await freshDb();
}, 60_000);
afterAll(async () => db.close());

async function link(authUserId: string, memberId: string, overrides: Record<string, unknown> = {}) {
  return as(db, "service_role", null, () =>
    db.query<{ account_id: string; account_status: string }>(
      `select * from public.link_existing_auth_user_to_member(
        $1,$2,$3,$4,$5,$6,$7,$8
      )`,
      [
        authUserId,
        "existing@example.invalid",
        memberId,
        parishId,
        projectRef,
        randomUUID(),
        "synthetic-approved-linkage",
        "synthetic-identity-verification",
      ].map((value, index) => overrides[index] ?? value),
    ),
  );
}

describe("existing Auth identity linkage and account lifecycle", () => {
  it("provisions and activates the fixed synthetic TD identity without creating a member", async () => {
    const authUserId = "5cb21e18-b2db-4729-a981-d080b52f936c";
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values ($1,'nwankwolinus9@gmail.com',clock_timestamp())",
      [authUserId],
    );
    const operationId = randomUUID();
    const provisioned = await as(db, "service_role", null, () =>
      db.query<{ account_id: string; account_status: string }>(
        "select * from public.provision_non_member_executive_account($1,$2,$3,$4,$5,$6,$7)",
        [
          authUserId,
          "nwankwolinus9@gmail.com",
          parishId,
          projectRef,
          operationId,
          "synthetic-owner-approval",
          "synthetic-identity-verification",
        ],
      ),
    );
    const accountId = provisioned.rows[0]!.account_id;
    expect(provisioned.rows[0]!.account_status).toBe("pending_activation");
    expect(
      (
        await db.query<{ count: number }>(
          "select account_type,member_id,account_status from public.user_accounts where id=$1",
          [accountId],
        )
      ).rows,
    ).toEqual([
      {
        account_type: "non_member_executive",
        member_id: null,
        account_status: "pending_activation",
      },
    ]);
    expect((await db.query("select id from public.members")).rows).toEqual([]);
    expect(
      (
        await db.query(
          "select account_type,member_id,membership_status from identity_private.application_identity_provisioning_operations where operation_id=$1",
          [operationId],
        )
      ).rows,
    ).toEqual([{ account_type: "non_member_executive", member_id: null, membership_status: null }]);
    expect(
      (
        await db.query(
          `select ua.account_status, au.email, au.email_confirmed_at is not null as confirmed,
                  op.operation_type, op.account_type, op.org_unit_id, op.project_ref
           from public.user_accounts ua join auth.users au on au.id=ua.auth_user_id
           join identity_private.application_identity_provisioning_operations op on op.account_id=ua.id
           where ua.id=$1`,
          [accountId],
        )
      ).rows,
    ).toEqual([
      {
        account_status: "pending_activation",
        email: "nwankwolinus9@gmail.com",
        confirmed: true,
        operation_type: "account_linked",
        account_type: "non_member_executive",
        org_unit_id: parishId,
        project_ref: projectRef,
      },
    ]);

    await expect(
      as(db, "authenticated", authUserId, () =>
        db.query(
          "select * from public.activate_non_member_executive_account($1,$2,$3,$4,$5,$6,$7)",
          [authUserId, accountId, parishId, projectRef, randomUUID(), "approval", "verification"],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);

    const activationOperation = randomUUID();
    const activated = await as(db, "service_role", null, () =>
      db.query<{ account_status: string }>(
        "select * from public.activate_non_member_executive_account($1,$2,$3,$4,$5,$6,$7)",
        [
          authUserId,
          accountId,
          parishId,
          projectRef,
          activationOperation,
          "synthetic-activation-approval",
          "synthetic-identity-verification",
        ],
      ),
    );
    expect(activated.rows[0]!.account_status).toBe("active");
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int as count from authorization_private.executive_appointments where account_id=$1",
          [accountId],
        )
      ).rows[0]?.count,
    ).toBe(0);
    await expect(
      as(db, "service_role", null, () =>
        db.query(
          "select * from public.provision_non_member_executive_account($1,$2,$3,$4,$5,$6,$7)",
          [
            authUserId,
            "nwankwolinus9@gmail.com",
            parishId,
            projectRef,
            randomUUID(),
            "replay",
            "verification",
          ],
        ),
      ),
    ).rejects.toThrow("Non-member executive account provisioning rejected.");
  });

  it("rejects malformed non-member account shapes and unknown classifications", async () => {
    const authUserId = await seed.authUser(db);
    await expect(
      db.query(
        "insert into public.user_accounts(auth_user_id,account_type,member_id) values ($1,'member',null)",
        [authUserId],
      ),
    ).rejects.toThrow(/user_accounts_account_member_shape_ck/);
    await expect(
      db.query(
        "insert into public.user_accounts(auth_user_id,account_type,member_id) values ($1,'unknown',null)",
        [authUserId],
      ),
    ).rejects.toThrow(/user_accounts_account_(type|member_shape)_ck/);
  });

  it("links only an existing confirmed identity to an active parish member without creating authority", async () => {
    const authUserId = await seed.authUser(db);
    await db.query(
      "update auth.users set email='existing@example.invalid', email_confirmed_at=clock_timestamp() where id=$1",
      [authUserId],
    );
    const memberId = await seed.member(db, { status: "active" });
    const { rows } = await link(authUserId, memberId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.account_status).toBe("pending_activation");

    const snapshot = await db.query<{ account_status: string; membership_status: string }>(
      `select ua.account_status, m.membership_status from public.user_accounts ua
       join public.members m on m.id=ua.member_id where ua.auth_user_id=$1`,
      [authUserId],
    );
    expect(snapshot.rows).toEqual([
      { account_status: "pending_activation", membership_status: "active" },
    ]);
    expect(
      (
        await db.query(
          "select 1 from authorization_private.executive_appointments where account_id=$1",
          [rows[0]?.account_id],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await db.query(
          "select operation_type from identity_private.application_identity_provisioning_operations where auth_user_id=$1",
          [authUserId],
        )
      ).rows,
    ).toEqual([{ operation_type: "account_linked" }]);
  });

  it("fails closed on unconfirmed, mismatched, non-parish, inactive, or already-linked identities", async () => {
    const unconfirmed = await seed.authUser(db);
    const activeMember = await seed.member(db, { status: "active" });
    await expect(link(unconfirmed, activeMember)).rejects.toThrow(
      "Existing application identity linkage rejected.",
    );

    const authUserId = await seed.authUser(db);
    await db.query(
      "update auth.users set email='existing@example.invalid', email_confirmed_at=clock_timestamp() where id=$1",
      [authUserId],
    );
    await expect(
      link(authUserId, activeMember, { 1: "different@example.invalid" }),
    ).rejects.toThrow("Existing application identity linkage rejected.");
    await expect(link(authUserId, activeMember, { 3: randomUUID() })).rejects.toThrow(
      "Existing application identity linkage rejected.",
    );
    const inactiveMember = await seed.member(db, { status: "inactive" });
    await expect(link(authUserId, inactiveMember)).rejects.toThrow(
      "Existing application identity linkage rejected.",
    );

    await link(authUserId, activeMember);
    await expect(link(authUserId, activeMember)).rejects.toThrow(
      "Existing application identity linkage rejected.",
    );
  });

  it("keeps linkage and activation RPCs unavailable to client roles and denies direct table access", async () => {
    const authUserId = await seed.authUser(db);
    const memberId = await seed.member(db, { status: "active" });
    for (const role of ["anon", "authenticated"] as const) {
      await expect(
        as(db, role, authUserId, () =>
          db.query(
            "select * from public.link_existing_auth_user_to_member($1,$2,$3,$4,$5,$6,$7,$8)",
            [
              authUserId,
              "existing@example.invalid",
              memberId,
              parishId,
              projectRef,
              randomUUID(),
              "approval",
              "verification",
            ],
          ),
        ),
      ).rejects.toThrow(/permission denied/i);
      if (role === "anon") {
        await expect(
          as(db, role, authUserId, () => db.query("select * from public.user_accounts")),
        ).rejects.toThrow(/permission denied/i);
      } else {
        const ownAccountRows = await as(db, role, authUserId, () =>
          db.query("select * from public.user_accounts"),
        );
        expect(ownAccountRows.rows).toEqual([]);
      }
      await expect(
        as(db, role, authUserId, () =>
          db.query("select * from identity_private.application_identity_provisioning_operations"),
        ),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("activates only a pending linked account and preserves append-only provenance", async () => {
    const authUserId = await seed.authUser(db);
    await db.query(
      "update auth.users set email='existing@example.invalid', email_confirmed_at=clock_timestamp() where id=$1",
      [authUserId],
    );
    const memberId = await seed.member(db, { status: "active" });
    const linked = await link(authUserId, memberId);
    const accountId = linked.rows[0]?.account_id;

    const activated = await as(db, "service_role", null, () =>
      db.query<{ account_id: string; account_status: string }>(
        `select * from public.activate_existing_auth_application_account($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          authUserId,
          accountId,
          memberId,
          parishId,
          projectRef,
          randomUUID(),
          "synthetic-activation-approval",
          "synthetic-identity-check",
        ],
      ),
    );
    expect(activated.rows[0]?.account_status).toBe("active");
    expect(
      (
        await db.query<{ membership_status: string }>(
          "select membership_status from public.members where id=$1",
          [memberId],
        )
      ).rows[0]?.membership_status,
    ).toBe("active");
    await expect(
      as(db, "service_role", null, () =>
        db.query(
          "select * from public.activate_existing_auth_application_account($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            authUserId,
            accountId,
            memberId,
            parishId,
            projectRef,
            randomUUID(),
            "duplicate",
            "verification",
          ],
        ),
      ),
    ).rejects.toThrow("Application account activation rejected.");
    await expect(
      db.query("delete from identity_private.application_identity_provisioning_operations"),
    ).rejects.toThrow("application identity provisioning history is append-only");
    expect(
      (
        await db.query(
          "select operation_type from identity_private.application_identity_provisioning_operations where auth_user_id=$1 order by occurred_at",
          [authUserId],
        )
      ).rows,
    ).toEqual([{ operation_type: "account_linked" }, { operation_type: "account_activated" }]);
  });
});
