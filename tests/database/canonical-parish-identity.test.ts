import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const canonicalMigration = "20261126090000_canonical_ijegun_parish_identity.sql";
const expectedParishId = "3f1937e0-5f82-44d9-b919-7189649763b2";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(readFileSync(path.join(root, "tests/support/supabase-stub.sql"), "utf8"));
  const migrations = readdirSync(path.join(root, "supabase/migrations"))
    .filter((name) => name.endsWith(".sql") && name !== canonicalMigration)
    .sort();
  for (const name of migrations) {
    await db.exec(readFileSync(path.join(root, "supabase/migrations", name), "utf8"));
  }
}, 60_000);

afterAll(async () => db.close());

describe("canonical parish identity forward migration", () => {
  it("rebinds existing member and application foreign keys without losing their records", async () => {
    const original = await db.query<{ id: string }>(
      `select id from public.org_units
       where unit_type='parish' and parent_id is null
         and name='SS Joachim and Anne Catholic Church, Ijegun'`,
    );
    const previousParishId = original.rows[0]!.id;
    expect(previousParishId).not.toBe(expectedParishId);

    const authUser = await db.query<{ id: string }>(
      "insert into auth.users(email) values ('synthetic-parish@example.invalid') returning id",
    );
    const member = await db.query<{ id: string }>(
      "insert into public.members(org_unit_id,membership_status) values ($1,'active') returning id",
      [previousParishId],
    );
    const account = await db.query<{ id: string }>(
      `insert into public.user_accounts(auth_user_id,member_id,account_status)
       values ($1,$2,'active') returning id`,
      [authUser.rows[0]!.id, member.rows[0]!.id],
    );
    const application = await db.query<{ id: string }>(
      `insert into membership_private.applications(applicant_auth_id,org_unit_id,status,submitted_at)
       values ($1,$2,'submitted',now()) returning id`,
      [authUser.rows[0]!.id, previousParishId],
    );

    await db.exec(readFileSync(path.join(root, "supabase/migrations", canonicalMigration), "utf8"));

    const parishRows = await db.query<{ id: string }>(
      `select id from public.org_units
       where unit_type='parish' and parent_id is null
         and name='SS Joachim and Anne Catholic Church, Ijegun'`,
    );
    expect(parishRows.rows).toEqual([{ id: expectedParishId }]);
    const reboundMember = await db.query<{ org_unit_id: string }>(
      "select org_unit_id from public.members where id=$1",
      [member.rows[0]!.id],
    );
    const reboundApplication = await db.query<{ org_unit_id: string }>(
      "select org_unit_id from membership_private.applications where id=$1",
      [application.rows[0]!.id],
    );
    const preserved = await db.query<{ account_id: string; auth_user_id: string }>(
      "select id as account_id,auth_user_id from public.user_accounts where id=$1",
      [account.rows[0]!.id],
    );
    expect(reboundMember.rows).toEqual([{ org_unit_id: expectedParishId }]);
    expect(reboundApplication.rows).toEqual([{ org_unit_id: expectedParishId }]);
    expect(preserved.rows).toEqual([
      { account_id: account.rows[0]!.id, auth_user_id: authUser.rows[0]!.id },
    ]);
    expect(
      (await db.query("select id from public.org_units where id=$1", [previousParishId])).rows,
    ).toEqual([]);
  });
});
