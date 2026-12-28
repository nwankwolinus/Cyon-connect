import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveParish: vi.fn(),
  verifyPhoto: vi.fn(),
  getDobKeyProvider: vi.fn(),
  getSubmissionKey: vi.fn(),
  encryptDob: vi.fn(),
  submit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/organization/operational-parish", () => ({
  resolveOperationalParish: mocks.resolveParish,
}));
vi.mock("@/modules/membership-application/composition-photo", () => ({
  verifyApplicantPassportPhotoForSubmission: mocks.verifyPhoto,
}));
vi.mock("@/modules/membership-application/infrastructure/dob-key-provider", () => ({
  getDobKeyProvider: mocks.getDobKeyProvider,
}));
vi.mock(
  "@/modules/membership-application/infrastructure/submission-integrity-key-provider",
  () => ({
    getSubmissionIntegrityHmacKey: mocks.getSubmissionKey,
  }),
);
vi.mock("@/modules/membership-application/infrastructure/dob-envelope", () => ({
  encryptDateOfBirth: mocks.encryptDob,
}));
vi.mock("@/modules/membership-application/infrastructure/supabase-submission-repository", () => ({
  createSupabaseSubmissionRepository: () => ({ submit: mocks.submit }),
}));
vi.mock(
  "@/modules/membership-application/infrastructure/supabase-applicant-application-repository",
  () => ({
    createSupabaseApplicantApplicationRepository: vi.fn(),
  }),
);
vi.mock(
  "@/modules/membership-application/infrastructure/supabase-membership-approval-repository",
  () => ({
    decideMembershipApplication: vi.fn(),
    readMembershipReviewEligibilityDisplay: vi.fn(),
  }),
);
vi.mock("@/infrastructure/logging/console-logger", () => ({
  createConsoleLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: mocks.logError,
  }),
}));

import { submitMembershipApplication } from "@/modules/membership-application/composition";

const applicantAuthId = "11111111-1111-4111-8111-111111111111";
const parishId = "22222222-2222-4222-8222-222222222222";
const passportPhotoId = "33333333-3333-4333-8333-333333333333";
const originalEnv = new Map<string, string | undefined>();
const configKeys = [
  "APP_ENV",
  "MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED",
  "CYON_ACTIVE_PARISH_ID",
  "CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64",
  "CYON_SUBMISSION_INTEGRITY_HMAC_KEY_BASE64",
];

function validDraft() {
  return {
    firstName: "Synthetic",
    middleName: "",
    surname: "Applicant",
    dateOfBirth: "2000-01-01",
    sex: "female",
    maritalStatus: "single",
    phone: "+2348012345678",
    residential: {
      street: "1 Road",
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
  };
}

beforeEach(() => {
  for (const key of configKeys) {
    originalEnv.set(key, process.env[key]);
  }
  process.env.APP_ENV = "development";
  process.env.MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED = "true";
  process.env.CYON_ACTIVE_PARISH_ID = parishId;
  delete process.env.CYON_ELIGIBILITY_ASSERTION_HMAC_KEY_BASE64;
  mocks.resolveParish.mockResolvedValue({ id: parishId });
  mocks.verifyPhoto.mockResolvedValue(true);
  mocks.getDobKeyProvider.mockReturnValue({ activeKeyId: "dev-test-v1" });
  mocks.getSubmissionKey.mockImplementation(() => Buffer.alloc(32, 1));
  mocks.encryptDob.mockResolvedValue({ envelope: Buffer.alloc(32, 2), keyVersion: "dev-test-v1" });
  mocks.submit.mockResolvedValue({
    applicationId: "44444444-4444-4444-8444-444444444444",
    applicationReference: "55555555-5555-4555-8555-555555555555",
    status: "submitted",
    replay: false,
  });
});

afterEach(() => {
  for (const key of configKeys) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  originalEnv.clear();
  vi.resetAllMocks();
});

describe("submission cryptographic preflight", () => {
  it("fails before parish, photo verification, or repository calls when DOB key configuration is missing", async () => {
    mocks.getDobKeyProvider.mockImplementationOnce(() => {
      throw new Error("dob_key_provider_unavailable");
    });
    await expect(
      submitMembershipApplication({
        applicantAuthId,
        verifiedEmail: "synthetic@example.test",
        idempotencyKey: "66666666-6666-4666-8666-666666666666",
        draft: validDraft(),
        passportPhotoId,
        guidanceConsentRequired: false,
      }),
    ).resolves.toEqual({ kind: "unavailable" });
    expect(mocks.getSubmissionKey).not.toHaveBeenCalled();
    expect(mocks.resolveParish).not.toHaveBeenCalled();
    expect(mocks.verifyPhoto).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("initializes both providers before photo verification and repository submission", async () => {
    const result = await submitMembershipApplication({
      applicantAuthId,
      verifiedEmail: "synthetic@example.test",
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
      draft: validDraft(),
      passportPhotoId,
      guidanceConsentRequired: false,
    });
    expect(result).toMatchObject({ kind: "submitted" });
    expect(mocks.getDobKeyProvider.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.getSubmissionKey.mock.invocationCallOrder[0]!,
    );
    expect(mocks.getSubmissionKey.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.resolveParish.mock.invocationCallOrder[0]!,
    );
    expect(mocks.resolveParish.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.verifyPhoto.mock.invocationCallOrder[0]!,
    );
    expect(mocks.verifyPhoto.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.submit.mock.invocationCallOrder[0]!,
    );
  });

  it("fails closed before repository submission when the independent submission key is missing", async () => {
    mocks.getSubmissionKey.mockImplementationOnce(() => {
      throw new Error("submission_integrity_key_unavailable");
    });
    const result = await submitMembershipApplication({
      applicantAuthId,
      verifiedEmail: "synthetic@example.test",
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
      draft: validDraft(),
      passportPhotoId,
      guidanceConsentRequired: false,
    });
    expect(result).toEqual({ kind: "unavailable" });
    expect(mocks.resolveParish).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("keeps equal retries stable and changes the digest when DOB or request context changes", async () => {
    const submit = (
      options: {
        dob?: string;
        name?: string;
        photoId?: string;
        consent?: boolean;
      } = {},
    ) =>
      submitMembershipApplication({
        applicantAuthId,
        verifiedEmail: "synthetic@example.test",
        idempotencyKey: "66666666-6666-4666-8666-666666666666",
        draft: {
          ...validDraft(),
          firstName: options.name ?? "Synthetic",
          dateOfBirth: options.dob ?? "2000-01-01",
        },
        passportPhotoId: options.photoId ?? passportPhotoId,
        guidanceConsentRequired: options.consent ?? false,
      });
    await submit();
    const baseline = Buffer.from(mocks.submit.mock.calls[0]![0].payloadDigest);
    await submit();
    expect(Buffer.from(mocks.submit.mock.calls[1]![0].payloadDigest)).toEqual(baseline);
    await submit({ dob: "2000-01-02" });
    await submit({ name: "Changed" });
    await submit({ photoId: "77777777-7777-4777-8777-777777777777" });
    await submit({ consent: true });
    for (const [record] of mocks.submit.mock.calls.slice(2)) {
      expect(Buffer.from(record.payloadDigest)).not.toEqual(baseline);
    }
  });

  it("logs safe failure stage and code without PII or secrets when crypto config is missing", async () => {
    mocks.getDobKeyProvider.mockImplementationOnce(() => {
      throw new Error("dob_key_provider_unavailable");
    });
    const result = await submitMembershipApplication({
      applicantAuthId,
      verifiedEmail: "private-synthetic@example.test",
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
      draft: validDraft(),
      passportPhotoId,
      guidanceConsentRequired: false,
    });
    expect(result).toEqual({ kind: "unavailable" });
    expect(mocks.logError).toHaveBeenCalledWith("membership application submission failed", {
      failureStage: "dob_key_provider",
      errorCode: "dob_key_provider_unavailable",
    });
    const logged = JSON.stringify(mocks.logError.mock.calls);
    expect(logged).not.toContain("2000-01-01");
    expect(logged).not.toContain("private-synthetic@example.test");
    expect(logged).not.toContain("Synthetic");
  });

  it("logs safe SQLSTATE and hides raw database messages on submission RPC failure", async () => {
    const rpcError = Object.assign(new Error("submission_unavailable"), { sqlstate: "42883" });
    mocks.submit.mockRejectedValueOnce(rpcError);
    const result = await submitMembershipApplication({
      applicantAuthId,
      verifiedEmail: "private-synthetic@example.test",
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
      draft: validDraft(),
      passportPhotoId,
      guidanceConsentRequired: false,
    });
    expect(result).toEqual({ kind: "unavailable" });
    expect(mocks.logError).toHaveBeenCalledWith("membership application submission failed", {
      failureStage: "submission_rpc",
      errorCode: "submission_unavailable",
      sqlstate: "42883",
    });
  });

  it("sanitizes unknown error messages and malformed SQLSTATE values in logs", async () => {
    const unexpected = Object.assign(new Error("sensitive payload leaked 2000-01-01"), {
      sqlstate: "not-a-sqlstate",
    });
    mocks.submit.mockRejectedValueOnce(unexpected);
    const result = await submitMembershipApplication({
      applicantAuthId,
      verifiedEmail: "private-synthetic@example.test",
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
      draft: validDraft(),
      passportPhotoId,
      guidanceConsentRequired: false,
    });
    expect(result).toEqual({ kind: "unavailable" });
    expect(mocks.logError).toHaveBeenCalledWith("membership application submission failed", {
      failureStage: "submission_rpc",
      errorCode: "unexpected_error",
    });
  });
});
