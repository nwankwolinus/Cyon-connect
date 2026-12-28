import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, freshDb, seed, type Db } from "../support/db";

const mocks = vi.hoisted(() => ({
  getVerifiedApplicant: vi.fn(),
  resolveParish: vi.fn(),
  verifyPhoto: vi.fn(),
  createAdminClient: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/modules/applicant-auth/composition", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/applicant-auth/composition")>();
  return {
    ...actual,
    getVerifiedApplicant: mocks.getVerifiedApplicant,
  };
});
vi.mock("@/infrastructure/organization/operational-parish", () => ({
  resolveOperationalParish: mocks.resolveParish,
}));
vi.mock("@/modules/membership-application/composition-photo", () => ({
  verifyApplicantPassportPhotoForSubmission: mocks.verifyPhoto,
}));
vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: mocks.createAdminClient,
}));
vi.mock("@/infrastructure/logging/console-logger", () => ({
  createConsoleLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: mocks.logWarn,
    error: mocks.logError,
  }),
}));

import { POST } from "@/app/api/membership-applications/submit/route";
import {
  decryptDateOfBirth,
  encryptDateOfBirth,
  LocalDevelopmentDataKeyProvider,
} from "@/modules/membership-application/infrastructure/dob-envelope";
import {
  getDobKeyProvider,
  getEligibilityAssertionHmacKey,
} from "@/modules/membership-application/infrastructure/dob-key-provider";
import {
  createEligibilityAssertion,
  digestDobEnvelope,
} from "@/modules/membership-application/infrastructure/eligibility-assertion";
import { createDobSubmissionCommitment } from "@/modules/membership-application/infrastructure/submission-integrity";
import { getSubmissionIntegrityHmacKey } from "@/modules/membership-application/infrastructure/submission-integrity-key-provider";

const APP_ORIGIN = "http://localhost:3000";
const PARISH_ID = "3f1937e0-5f82-44d9-b919-7189649763b2";
const PROJECT_REF = "crfcglxcsnmeovnipnko";

// Synthetic test-only keys (never real credentials).
const HISTORICAL_DOB_KEY = Buffer.alloc(32, 0x11).toString("base64");
const ACTIVE_DOB_KEY = Buffer.alloc(32, 0x22).toString("base64");
const SUBMISSION_HMAC_KEY = Buffer.alloc(32, 0x33).toString("base64");
const ELIGIBILITY_HMAC_KEY = Buffer.alloc(32, 0x44).toString("base64");

const ENV_KEYS = [
  "APP_ENV",
  "MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED",
  "CYON_ACTIVE_PARISH_ID",
  "NEXT_PUBLIC_APP_URL",
  "CYON_DOB_LOCAL_KEYRING_JSON",
  "CYON_DOB_LOCAL_ACTIVE_KEY_ID",
  "CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64",
  "CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64",
] as const;

let db: Db = undefined!;
let savedEnv = new Map<string, string | undefined>();

function decodeByteaParam(value: unknown): Buffer {
  if (typeof value === "string" && value.startsWith("\\x")) {
    return Buffer.from(value.slice(2), "hex");
  }
  throw new Error("expected_bytea_hex");
}

function decodeDbBytea(value: string | Uint8Array): Buffer {
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string" && value.startsWith("\\x")) {
    return Buffer.from(value.slice(2), "hex");
  }
  throw new Error("invalid_db_bytea");
}

/** Narrow PostgREST RPC shim routing directly to in-process PGlite (no network, no Docker). */
function bindPgliteAdminClient(targetDb: Db) {
  mocks.createAdminClient.mockReturnValue({
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name !== "submit_membership_application_with_protected_dob_v2") {
        return { data: null, error: { code: "42883", message: `unknown rpc ${name}` } };
      }
      try {
        const result = await as(targetDb, "service_role", null, () =>
          targetDb.query(
            `select * from public.submit_membership_application_with_protected_dob_v2(
               $1::uuid,
               $2::uuid,
               $3::jsonb,
               $4::bytea,
               $5::bytea,
               $6::uuid,
               $7::uuid,
               $8::boolean,
               $9::boolean,
               $10::bytea,
               $11::text,
               $12::smallint
             )`,
            [
              args.p_applicant_auth_id,
              args.p_org_unit_id,
              JSON.stringify(args.p_applicant_payload),
              decodeByteaParam(args.p_idempotency_key_digest),
              decodeByteaParam(args.p_payload_digest),
              args.p_correlation_id,
              args.p_passport_photo_id,
              args.p_passport_photo_verified,
              args.p_guidance_consent_required,
              decodeByteaParam(args.p_dob_envelope),
              args.p_dob_key_version,
              args.p_payload_digest_version,
            ],
          ),
        );
        return { data: result.rows, error: null };
      } catch (err) {
        const pgErr = err as { code?: string; message?: string };
        return {
          data: null,
          error: {
            code: pgErr.code ?? "XX000",
            message: pgErr.message ?? "synthetic_rpc_failure",
          },
        };
      }
    },
  });
}

function validDraft(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Synthetic",
    middleName: "Test",
    surname: "Applicant",
    dateOfBirth: "2000-06-15",
    sex: "female",
    maritalStatus: "single",
    phone: "+2348012345678",
    residential: {
      street: "1 Test Street",
      area: "Ijegun",
      city: "Lagos",
      state: "Lagos",
      country: "Nigeria",
    },
    permanentSame: true,
    permanent: { street: "", area: "", city: "", state: "", country: "" },
    sacraments: {
      baptism: { status: "unknown", date: "", place: "" },
      communion: { status: "unknown", date: "", place: "" },
      confirmation: { status: "unknown", date: "", place: "" },
      matrimonyApplicable: "no",
      matrimony: { status: "", date: "", place: "" },
    },
    currentlyBelongsElsewhere: "no",
    previouslyBelongedElsewhere: "no",
    currentParish: "",
    currentParishLocation: "",
    previousParish: "",
    previousParishLocation: "",
    parishJourney: "first_time",
    occupationStatus: "",
    occupationDescription: "",
    selectedSocieties: [],
    noSocieties: false,
    otherSocietySelected: false,
    otherSocietyText: "",
    emergencyName: "Synthetic Contact",
    emergencyRelationship: "Relative",
    emergencyPhone: "+2348023456789",
    emergencyAlternativePhone: "",
    emergencyConsent: true,
    schoolNotApplicable: true,
    school: "",
    ...overrides,
  };
}

function postSubmit(body: unknown, idempotencyKey: string) {
  return new Request(`${APP_ORIGIN}/api/membership-applications/submit`, {
    method: "POST",
    headers: {
      origin: APP_ORIGIN,
      "content-type": "application/json",
      "idempotency-key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

async function seedConfirmedApplicantWithPhoto(targetDb: Db) {
  const applicantAuthId = await seed.authUser(targetDb);
  const email = `synthetic-${randomUUID()}@example.invalid`;
  await targetDb.query(
    "update auth.users set email=$2, email_confirmed_at=now() where id=$1",
    [applicantAuthId, email],
  );
  const draftId = (
    await targetDb.query<{ id: string }>(
      `insert into membership_private.application_drafts
         (applicant_auth_id, org_unit_id, applicant_payload, active_step, last_activity_at, expires_at)
       values ($1,$2,'{}'::jsonb,9,now(),now()+interval '30 days') returning id`,
      [applicantAuthId, PARISH_ID],
    )
  ).rows[0]!.id;
  const photoId = randomUUID();
  await targetDb.query(
    `insert into membership_private.application_photos
       (id, applicant_auth_id, draft_id, object_path, content_type, byte_size, state, verified_at)
     values ($1,$2,$3,$4,'image/jpeg',256,'draft',now())`,
    [photoId, applicantAuthId, draftId, `${applicantAuthId}/${draftId}/${photoId}.jpg`],
  );
  await targetDb.query(
    "update membership_private.application_drafts set passport_photo_id=$2 where id=$1",
    [draftId, photoId],
  );
  return { applicantAuthId, email, draftId, photoId };
}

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

function assertLogsPrivacySafe(forbiddenValues: string[]) {
  const serialized = JSON.stringify([...mocks.logError.mock.calls, ...mocks.logWarn.mock.calls]);
  for (const val of forbiddenValues) {
    expect(serialized).not.toContain(val);
  }
}

beforeEach(() => {
  savedEnv = new Map(ENV_KEYS.map((k) => [k, process.env[k]]));
  process.env.APP_ENV = "development";
  process.env.MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED = "true";
  process.env.CYON_ACTIVE_PARISH_ID = PARISH_ID;
  process.env.NEXT_PUBLIC_APP_URL = APP_ORIGIN;
  process.env.CYON_DOB_LOCAL_KEYRING_JSON = JSON.stringify({
    "test-historical-v1": HISTORICAL_DOB_KEY,
    "test-active-v2": ACTIVE_DOB_KEY,
  });
  process.env.CYON_DOB_LOCAL_ACTIVE_KEY_ID = "test-active-v2";
  process.env.CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64 = SUBMISSION_HMAC_KEY;
  process.env.CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64 = ELIGIBILITY_HMAC_KEY;

  mocks.resolveParish.mockResolvedValue({ id: PARISH_ID });
  mocks.verifyPhoto.mockResolvedValue(true);
});

afterEach(async () => {
  for (const k of ENV_KEYS) {
    const val = savedEnv.get(k);
    if (val === undefined) delete process.env[k];
    else process.env[k] = val;
  }
  savedEnv.clear();
  vi.resetAllMocks();
  const active = db;
  db = undefined!;
  if (active) await active.close();
});

describe("Docker-free PGlite submission integration", () => {
  it("persists a valid submission via the real route, composition, crypto, and PGlite RPC; decrypts stored DOB; handles idempotent replay and conflict", async () => {
    db = await freshDb();
    bindPgliteAdminClient(db);
    const { applicantAuthId, email, photoId } = await seedConfirmedApplicantWithPhoto(db);
    mocks.getVerifiedApplicant.mockResolvedValue({ id: applicantAuthId, email });

    const idempotencyKey = randomUUID();
    const draft = validDraft();
    const response = await POST(postSubmit({ draft, passportPhotoId: photoId }, idempotencyKey));
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      applicationReference: string;
      status: string;
    };
    expect(body.status).toBe("submitted");
    expect(body.applicationReference).toBeTruthy();

    // Verify persisted application row in PGlite.
    const appRow = await db.query<{
      id: string;
      status: string;
      org_unit_id: string;
      applicant_auth_id: string;
      guidance_consent_required: boolean;
    }>(
      `select id, status, org_unit_id, applicant_auth_id, guidance_consent_required
       from membership_private.applications where public_reference = $1`,
      [body.applicationReference],
    );
    expect(appRow.rows).toHaveLength(1);
    expect(appRow.rows[0]).toMatchObject({
      status: "submitted",
      org_unit_id: PARISH_ID,
      applicant_auth_id: applicantAuthId,
      guidance_consent_required: false,
    });
    const applicationId = appRow.rows[0]!.id;

    // Verify DOB is absent from ordinary payload and decrypts cleanly from encrypted envelope.
    const dataRow = await db.query<{
      applicant_payload: Record<string, unknown>;
      dob_envelope: string | Uint8Array;
      kms_key_version: string;
    }>(
      `select applicant_payload, dob_envelope, kms_key_version
       from membership_private.application_data where application_id = $1`,
      [applicationId],
    );
    expect(JSON.stringify(dataRow.rows[0]!.applicant_payload)).not.toContain("2000-06-15");
    expect(dataRow.rows[0]!.kms_key_version).toBe("test-active-v2");
    const envelopeBytes = decodeDbBytea(dataRow.rows[0]!.dob_envelope);
    const provider = getDobKeyProvider();
    const decrypted = await decryptDateOfBirth(
      envelopeBytes,
      dataRow.rows[0]!.kms_key_version,
      provider,
      { applicantAuthId, parishId: PARISH_ID },
    );
    expect(decrypted).toBe("2000-06-15");

    // Verify history, audit, and idempotency digest version = 2.
    const idem = await db.query<{ payload_digest_version: number }>(
      "select payload_digest_version from membership_private.submission_idempotency where application_id = $1",
      [applicationId],
    );
    expect(idem.rows).toEqual([{ payload_digest_version: 2 }]);
    const audit = await db.query<{ action: string; outcome: string }>(
      "select action, outcome from membership_private.security_audit_events where target_application_id = $1",
      [applicationId],
    );
    expect(audit.rows).toContainEqual({
      action: "membership_application.submit",
      outcome: "succeeded",
    });

    // Idempotent replay with same key & payload returns 200 without duplicating row.
    const replay = await POST(postSubmit({ draft, passportPhotoId: photoId }, idempotencyKey));
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      applicationReference: body.applicationReference,
      status: "submitted",
    });
    const count = await db.query<{ cnt: number }>(
      "select count(*)::int as cnt from membership_private.applications where applicant_auth_id = $1",
      [applicantAuthId],
    );
    expect(count.rows[0]!.cnt).toBe(1);

    // Same idempotency key with changed DOB returns 409 conflict.
    const conflict = await POST(
      postSubmit(
        { draft: validDraft({ dateOfBirth: "2000-06-16" }), passportPhotoId: photoId },
        idempotencyKey,
      ),
    );
    expect(conflict.status).toBe(409);

    assertLogsPrivacySafe([
      "2000-06-15",
      email,
      ACTIVE_DOB_KEY,
      HISTORICAL_DOB_KEY,
      SUBMISSION_HMAC_KEY,
      ELIGIBILITY_HMAC_KEY,
    ]);
  }, 60_000);

  it("enforces age eligibility (422) and persists minor consent gate (201)", async () => {
    db = await freshDb();
    bindPgliteAdminClient(db);
    const { applicantAuthId, email, photoId } = await seedConfirmedApplicantWithPhoto(db);
    mocks.getVerifiedApplicant.mockResolvedValue({ id: applicantAuthId, email });

    const under16 = await POST(
      postSubmit({ draft: validDraft({ dateOfBirth: "2018-01-01" }), passportPhotoId: photoId }, randomUUID()),
    );
    expect(under16.status).toBe(422);

    const minorYear = new Date().getUTCFullYear() - 16;
    const minor = await POST(
      postSubmit(
        { draft: validDraft({ dateOfBirth: `${minorYear}-01-01` }), passportPhotoId: photoId },
        randomUUID(),
      ),
    );
    expect(minor.status).toBe(201);
    const body = (await minor.json()) as { applicationReference: string };
    const row = await db.query<{ guidance_consent_required: boolean }>(
      "select guidance_consent_required from membership_private.applications where public_reference = $1",
      [body.applicationReference],
    );
    expect(row.rows).toEqual([{ guidance_consent_required: true }]);
  }, 60_000);

  it("returns privacy-safe errors and approved diagnostic logs across all failure scenarios", async () => {
    db = await freshDb();
    bindPgliteAdminClient(db);
    const { applicantAuthId, email, photoId } = await seedConfirmedApplicantWithPhoto(db);
    mocks.getVerifiedApplicant.mockResolvedValue({ id: applicantAuthId, email });
    const expectedGeneric503 = {
      message: "The application could not be submitted. Please try again later.",
    };

    // 1. Missing DOB key configuration.
    delete process.env.CYON_DOB_LOCAL_KEYRING_JSON;
    const missingDob = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(missingDob.status).toBe(503);
    expect(await missingDob.json()).toEqual(expectedGeneric503);
    expect(mocks.logError).toHaveBeenLastCalledWith("membership application submission failed", {
      failureStage: "dob_key_provider",
      errorCode: "dob_key_provider_unavailable",
    });

    // 2. Invalid DOB keyring JSON.
    process.env.CYON_DOB_LOCAL_KEYRING_JSON = "{not-json";
    const invalidRing = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(invalidRing.status).toBe(503);
    expect(await invalidRing.json()).toEqual(expectedGeneric503);
    expect(mocks.logError).toHaveBeenLastCalledWith("membership application submission failed", {
      failureStage: "dob_key_provider",
      errorCode: "dob_key_provider_unavailable",
    });

    // 3. Missing submission HMAC key.
    process.env.CYON_DOB_LOCAL_KEYRING_JSON = JSON.stringify({
      "test-historical-v1": HISTORICAL_DOB_KEY,
      "test-active-v2": ACTIVE_DOB_KEY,
    });
    delete process.env.CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64;
    const missingSubKey = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(missingSubKey.status).toBe(503);
    expect(await missingSubKey.json()).toEqual(expectedGeneric503);
    expect(mocks.logError).toHaveBeenLastCalledWith("membership application submission failed", {
      failureStage: "submission_integrity_key",
      errorCode: "submission_integrity_key_unavailable",
    });

    // Restore valid key.
    process.env.CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64 = SUBMISSION_HMAC_KEY;

    // 4. Invalid submission payload.
    const invalidPayload = await POST(
      postSubmit({ draft: { dateOfBirth: "2000-06-15" }, passportPhotoId: photoId }, randomUUID()),
    );
    expect(invalidPayload.status).toBe(400);

    // 5. Invalid photo reference (not found / unverified).
    mocks.verifyPhoto.mockRejectedValueOnce(new Error("invalid_photo"));
    const invalidPhoto = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(invalidPhoto.status).toBe(400);

    // 6. RPC failure with SQLSTATE.
    mocks.createAdminClient.mockReturnValueOnce({
      rpc: async () => ({
        data: null,
        error: { code: "42883", message: "raw secret sql detail 2000-06-15" },
      }),
    });
    const rpcFailure = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(rpcFailure.status).toBe(503);
    expect(await rpcFailure.json()).toEqual(expectedGeneric503);
    expect(mocks.logError).toHaveBeenLastCalledWith("membership application submission failed", {
      failureStage: "submission_rpc",
      errorCode: "submission_unavailable",
      sqlstate: "42883",
    });

    // 7. Unexpected internal exception.
    mocks.createAdminClient.mockReturnValueOnce({
      rpc: async () => {
        throw new Error(`boom ${email} 2000-06-15`);
      },
    });
    const unexpected = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(unexpected.status).toBe(503);
    expect(await unexpected.json()).toEqual(expectedGeneric503);
    expect(mocks.logError).toHaveBeenLastCalledWith("membership application submission failed", {
      failureStage: "submission_rpc",
      errorCode: "unexpected_error",
    });

    // Confirm zero rows persisted from failed attempts and zero PII/secrets leaked in logs.
    const count = await db.query<{ cnt: number }>(
      "select count(*)::int as cnt from membership_private.applications where applicant_auth_id = $1",
      [applicantAuthId],
    );
    expect(count.rows[0]!.cnt).toBe(0);
    assertLogsPrivacySafe([
      "2000-06-15",
      email,
      "raw secret sql detail",
      "boom",
      ACTIVE_DOB_KEY,
      HISTORICAL_DOB_KEY,
      SUBMISSION_HMAC_KEY,
      ELIGIBILITY_HMAC_KEY,
    ]);
  }, 60_000);

  it("verifies DOB round-trip, historical key lookup, submission commitment separation, and eligibility assertion verification in PGlite", async () => {
    db = await freshDb();
    await db.query(
      "insert into vault.decrypted_secrets(name, decrypted_secret) values ('cyon-approval-eligibility-hmac-key', $1)",
      [ELIGIBILITY_HMAC_KEY],
    );

    const ctx = { applicantAuthId: randomUUID(), parishId: PARISH_ID };
    const historicalProvider = new LocalDevelopmentDataKeyProvider(
      { "test-historical-v1": Buffer.from(HISTORICAL_DOB_KEY, "base64") },
      "test-historical-v1",
    );
    const rotatedProvider = getDobKeyProvider(); // active: test-active-v2, retains test-historical-v1

    // Encrypt with historical key, decrypt after rotation with active=v2.
    const oldEnc = await encryptDateOfBirth("1999-03-20", historicalProvider, ctx);
    expect(oldEnc.keyVersion).toBe("test-historical-v1");
    expect(
      await decryptDateOfBirth(oldEnc.envelope, oldEnc.keyVersion, rotatedProvider, ctx),
    ).toBe("1999-03-20");

    // Wrong context rejected.
    await expect(
      decryptDateOfBirth(oldEnc.envelope, oldEnc.keyVersion, rotatedProvider, {
        ...ctx,
        parishId: randomUUID(),
      }),
    ).rejects.toThrow();

    // Submission integrity & eligibility HMAC keys remain independent.
    const subKey = getSubmissionIntegrityHmacKey();
    const eligKey = getEligibilityAssertionHmacKey();
    expect(createDobSubmissionCommitment("1999-03-20", subKey)).not.toBe(
      createDobSubmissionCommitment("1999-03-20", eligKey),
    );

    // Eligibility assertion created by app helper matches Vault-backed HMAC verifier in DB.
    // (End-to-end acceptance by public.decide_membership_application is verified in the recovery test below.)
    const applicationId = randomUUID();
    const reviewerAuthId = randomUUID();
    const operationId = randomUUID();
    const dobSha256 = digestDobEnvelope(oldEnc.envelope);
    const consentSha256 = createHash("sha256").update("synthetic-consent").digest("hex");
    const evaluatedOn = parishDate();
    const assertion = createEligibilityAssertion({
      applicationId,
      reviewerAuthId,
      operationId,
      dobSha256,
      keyVersion: oldEnc.keyVersion,
      consentSha256,
      ageBand: "adult",
      evaluatedOn,
      hmacKey: eligKey,
    });
    const [payloadB64, sigB64] = assertion.split(".");
    expect(payloadB64).toBeTruthy();
    expect(sigB64).toBeTruthy();
    const verifierCheck = await db.query<{ sig: string }>(
      `select encode(
         extensions.hmac(convert_to($1, 'UTF8'), decode((select decrypted_secret from vault.decrypted_secrets where name='cyon-approval-eligibility-hmac-key'), 'base64'), 'sha256'),
         'base64'
       ) as sig`,
      [payloadB64],
    );
    const expectedB64Url = verifierCheck.rows[0]!.sig
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    expect(sigB64).toBe(expectedB64Url);
    // Reject mismatched signing key (submission key != eligibility key).
    const wrongSig = createEligibilityAssertion({
      applicationId,
      reviewerAuthId,
      operationId,
      dobSha256,
      keyVersion: oldEnc.keyVersion,
      consentSha256,
      ageBand: "adult",
      evaluatedOn,
      hmacKey: subKey,
    }).split(".")[1];
    expect(wrongSig).not.toBe(expectedB64Url);
    subKey.fill(0);
    eligKey.fill(0);
  }, 60_000);

  it("recovers a pre-migration approved applicant with no intent row and an already-linked pending_activation account idempotently", async () => {
    db = await freshDb();
    await db.query(
      "insert into vault.decrypted_secrets(name, decrypted_secret) values ('cyon-approval-eligibility-hmac-key', $1)",
      [ELIGIBILITY_HMAC_KEY],
    );
    const reviewer = await seed.person(db, {
      orgUnitId: PARISH_ID,
      account: "active",
      membership: "active",
    });
    const appt = await db.query<{ id: string }>(
      `insert into authorization_private.executive_appointments
         (account_id, position_code, org_unit_id, appointment_reference,
          assigned_by_auth_user_id, assigned_by_reference)
       values ($1,'secretary',$2,'synthetic-rec-appt',$3,'authenticated-authorized-operation')
       returning id`,
      [reviewer.accountId, PARISH_ID, reviewer.authUserId],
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
        [appt.rows[0]!.id, perm, reviewer.authUserId, `synthetic-rec-${perm}`],
      );
    }

    const { applicantAuthId, email, photoId } = await seedConfirmedApplicantWithPhoto(db);
    bindPgliteAdminClient(db);
    mocks.getVerifiedApplicant.mockResolvedValue({ id: applicantAuthId, email });

    const submitRes = await POST(
      postSubmit({ draft: validDraft(), passportPhotoId: photoId }, randomUUID()),
    );
    expect(submitRes.status).toBe(201);
    const { applicationReference } = (await submitRes.json()) as { applicationReference: string };
    const applicationId = (
      await db.query<{ id: string }>(
        "select id from membership_private.applications where public_reference=$1",
        [applicationReference],
      )
    ).rows[0]!.id;

    // Approve via real screening + decision RPCs.
    await as(db, "authenticated", reviewer.authUserId, () =>
      db.query(
        "select public.record_membership_application_screening($1,'not_duplicate','synthetic',null,$2,null)",
        [applicationId, randomUUID()],
      ),
    );
    const decOp = randomUUID();
    const hashes = await db.query<{
      dob_sha256: string;
      kms_key_version: string;
      consent_sha256: string;
    }>(
      `select encode(extensions.digest(dob_envelope,'sha256'),'hex') dob_sha256,
              kms_key_version,
              membership_private.application_consent_snapshot_sha256($1) consent_sha256
       from membership_private.application_data where application_id=$1`,
      [applicationId],
    );
    const eligKey = getEligibilityAssertionHmacKey();
    const assertion = createEligibilityAssertion({
      applicationId,
      reviewerAuthId: reviewer.authUserId,
      operationId: decOp,
      dobSha256: hashes.rows[0]!.dob_sha256,
      keyVersion: hashes.rows[0]!.kms_key_version,
      consentSha256: hashes.rows[0]!.consent_sha256,
      ageBand: "adult",
      evaluatedOn: parishDate(),
      hmacKey: eligKey,
    });
    eligKey.fill(0);
    const approved = await as(db, "authenticated", reviewer.authUserId, () =>
      db.query<{ decision_id: string; member_id: string }>(
        "select * from public.decide_membership_application($1,'approved','new_member',null,'synthetic approval',null,$2,$3)",
        [applicationId, decOp, assertion],
      ),
    );
    const memberId = approved.rows[0]!.member_id;

    // Simulate pre-migration state: delete intent row and pre-link pending_activation account.
    await db.query(
      "delete from membership_private.application_account_provisioning where application_id=$1",
      [applicationId],
    );
    const linked = await as(db, "service_role", null, () =>
      db.query<{ account_id: string }>(
        "select account_id from public.link_existing_auth_user_to_member($1,$2,$3,$4,$5,$6,'pre-link-ref','pre-verify-ref')",
        [applicantAuthId, email, memberId, PARISH_ID, PROJECT_REF, randomUUID()],
      ),
    );
    const existingAccountId = linked.rows[0]!.account_id;

    // Execute controlled recovery RPC (3-arg).
    const recovered = await as(db, "service_role", null, () =>
      db.query<{
        account_id: string;
        provisioning_status: string;
        account_status: string;
        error_code: string | null;
        was_already_active: boolean;
      }>("select * from public.provision_approved_member_account($1,$2,$3)", [
        applicationId,
        reviewer.authUserId,
        PROJECT_REF,
      ]),
    );
    expect(recovered.rows[0]).toMatchObject({
      account_id: existingAccountId,
      provisioning_status: "active",
      account_status: "active",
      error_code: null,
      was_already_active: false,
    });

    // Verify backfilled intent, single account, single decision, link-once + activate-once, no executive role.
    const checks = await db.query<{
      intents: number;
      accounts: number;
      decisions: number;
      exec_roles: number;
    }>(
      `select
         (select count(*)::int from membership_private.application_account_provisioning where application_id=$1) intents,
         (select count(*)::int from public.user_accounts where auth_user_id=$2) accounts,
         (select count(*)::int from membership_private.application_member_decisions where application_id=$1) decisions,
         (select count(*)::int from authorization_private.executive_appointments where account_id=$3) exec_roles`,
      [applicationId, applicantAuthId, existingAccountId],
    );
    expect(checks.rows[0]).toEqual({ intents: 1, accounts: 1, decisions: 1, exec_roles: 0 });
    const ops = await db.query<{ operation_type: string }>(
      "select operation_type from identity_private.application_identity_provisioning_operations where auth_user_id=$1 order by occurred_at",
      [applicantAuthId],
    );
    expect(ops.rows).toEqual([
      { operation_type: "account_linked" },
      { operation_type: "account_activated" },
    ]);

    // Repeat call is idempotent.
    const repeat = await as(db, "service_role", null, () =>
      db.query<{
        account_id: string;
        provisioning_status: string;
        account_status: string;
        was_already_active: boolean;
      }>("select * from public.provision_approved_member_account($1,$2,$3)", [
        applicationId,
        reviewer.authUserId,
        PROJECT_REF,
      ]),
    );
    expect(repeat.rows[0]).toMatchObject({
      account_id: existingAccountId,
      provisioning_status: "active",
      account_status: "active",
      was_already_active: true,
    });
  }, 60_000);
});
