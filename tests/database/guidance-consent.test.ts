import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, type Db, freshDb, seed } from "../support/db";

let db: Db;

beforeAll(async () => {
  db = await freshDb();
}, 60_000);

afterAll(async () => db.close());

async function requiredConsentApplication() {
  const applicant = await seed.authUser(db);
  const parish = await seed.parishId(db);
  const application = await db.query<{ id: string }>(
    `insert into membership_private.applications
       (applicant_auth_id, org_unit_id, status, submitted_at, guidance_consent_required)
     values ($1, $2, 'submitted', now(), true) returning id`,
    [applicant, parish],
  );
  return { applicant, parish, applicationId: application.rows[0]!.id };
}

describe("private guidance-consent verification foundation", () => {
  it("keeps consent verification attributable and requires the approval eligibility assertion", async () => {
    const { applicationId } = await requiredConsentApplication();
    const verifier = await seed.authUser(db);

    await expect(
      db.query(
        `update membership_private.applications
         set status = 'approved', screening_outcome = 'not_duplicate' where id = $1`,
        [applicationId],
      ),
    ).rejects.toThrow("eligibility_assertion_unavailable");

    await db.query(
      `update membership_private.application_guidance_consent
       set status = 'verified', verifier_auth_id = $2, verified_at = '2000-01-01T00:00:00Z'
       where application_id = $1`,
      [applicationId, verifier],
    );
    const recordedAt = await db.query<{ verified_at: string }>(
      `select verified_at::text from membership_private.application_guidance_consent
       where application_id = $1`,
      [applicationId],
    );
    expect(Date.parse(recordedAt.rows[0]!.verified_at)).toBeGreaterThan(Date.parse("2000-01-01"));
    const history = await db.query<{
      previous_status: string | null;
      resulting_status: string;
      verifier_auth_id: string | null;
    }>(
      `select previous_status, resulting_status, verifier_auth_id
       from membership_private.application_guidance_consent_history
       where application_id = $1 order by occurred_at, id`,
      [applicationId],
    );
    expect(history.rows).toEqual([
      { previous_status: null, resulting_status: "pending", verifier_auth_id: null },
      { previous_status: "pending", resulting_status: "verified", verifier_auth_id: verifier },
    ]);

    await expect(
      db.query(
        `update membership_private.applications
         set status = 'approved', screening_outcome = 'not_duplicate' where id = $1`,
        [applicationId],
      ),
    ).rejects.toThrow("eligibility_assertion_unavailable");
  });

  it("blocks inserting an already-approved application when required consent is absent", async () => {
    const applicant = await seed.authUser(db);
    const parish = await seed.parishId(db);
    await expect(
      db.query(
        `insert into membership_private.applications
         (applicant_auth_id, org_unit_id, status, submitted_at, screening_outcome, guidance_consent_required)
         values ($1, $2, 'approved', now(), 'not_duplicate', true)`,
        [applicant, parish],
      ),
    ).rejects.toThrow("eligibility_assertion_unavailable");
  });

  it("does not allow a consent verification record to start in a final state", async () => {
    const { applicationId } = await requiredConsentApplication();
    const verifier = await seed.authUser(db);
    await expect(
      db.query(
        `insert into membership_private.application_guidance_consent
         (application_id, status, verifier_auth_id, verified_at)
         values ($1, 'verified', $2, now())`,
        [applicationId, verifier],
      ),
    ).rejects.toThrow(/must begin pending/i);
  });

  it("rejects unverifiable transitions and makes decisions final", async () => {
    const { applicationId } = await requiredConsentApplication();
    const verifier = await seed.authUser(db);
    await expect(
      db.query(
        `update membership_private.application_guidance_consent
         set status = 'verified', verified_at = now() where application_id = $1`,
        [applicationId],
      ),
    ).rejects.toThrow(/attributable verifier/i);
    await db.query(
      `update membership_private.application_guidance_consent
       set status = 'rejected', verifier_auth_id = $2, verified_at = now()
       where application_id = $1`,
      [applicationId, verifier],
    );
    await expect(
      db.query(
        `update membership_private.application_guidance_consent
         set status = 'verified', verifier_auth_id = $2, verified_at = now()
         where application_id = $1`,
        [applicationId, verifier],
      ),
    ).rejects.toThrow(/final once reviewed/i);
    await expect(
      db.query(
        `update membership_private.applications
         set status = 'approved', screening_outcome = 'not_duplicate' where id = $1`,
        [applicationId],
      ),
    ).rejects.toThrow("eligibility_assertion_unavailable");
  });

  it("keeps current and historical consent state inaccessible to application roles", async () => {
    const { applicationId, applicant } = await requiredConsentApplication();
    for (const role of ["anon", "authenticated", "service_role"] as const) {
      await expect(
        as(db, role, applicant, () =>
          db.query("select * from membership_private.application_guidance_consent"),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        as(db, role, applicant, () =>
          db.query(
            `insert into membership_private.application_guidance_consent_history
             (application_id, resulting_status, correlation_id) values ($1, 'pending', gen_random_uuid())`,
            [applicationId],
          ),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        as(db, role, applicant, () =>
          db.query(
            `update membership_private.application_guidance_consent
             set status = 'verified' where application_id = $1`,
            [applicationId],
          ),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        as(db, role, applicant, () =>
          db.query(
            `delete from membership_private.application_guidance_consent
             where application_id = $1`,
            [applicationId],
          ),
        ),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("prevents mutation or deletion of consent history and deletion of current state", async () => {
    const { applicationId } = await requiredConsentApplication();
    const historyId = (
      await db.query<{ id: string }>(
        `select id from membership_private.application_guidance_consent_history
         where application_id = $1`,
        [applicationId],
      )
    ).rows[0]!.id;
    await expect(
      db.query(
        `update membership_private.application_guidance_consent_history
         set resulting_status = 'verified' where id = $1`,
        [historyId],
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      db.query(
        "delete from membership_private.application_guidance_consent_history where id = $1",
        [historyId],
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      db.query(
        "delete from membership_private.application_guidance_consent where application_id = $1",
        [applicationId],
      ),
    ).rejects.toThrow(/append-only/i);
  });
});
