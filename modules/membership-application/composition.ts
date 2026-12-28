import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { getServerEnv } from "@/infrastructure/config/server";
import { resolveOperationalParish } from "@/infrastructure/organization/operational-parish";
import {
  membershipApplicationSubmissionSchema,
  toPersistedApplicationPayload,
} from "./domain/submission";
import {
  createSupabaseSubmissionRepository,
  type SubmissionResult,
} from "./infrastructure/supabase-submission-repository";
import { membershipApplicationDraftPayloadSchema } from "./domain/draft";
import { createSupabaseApplicantApplicationRepository } from "./infrastructure/supabase-applicant-application-repository";
import { verifyApplicantPassportPhotoForSubmission } from "./composition-photo";
import { z } from "zod";
import { createConsoleLogger } from "@/infrastructure/logging/console-logger";
import { describeError } from "@/shared/logging/logger";
import { encryptDateOfBirth } from "./infrastructure/dob-envelope";
import { getDobKeyProvider } from "./infrastructure/dob-key-provider";
import { getSubmissionIntegrityHmacKey } from "./infrastructure/submission-integrity-key-provider";
import {
  createDobSubmissionCommitment,
  SUBMISSION_DIGEST_VERSION,
} from "./infrastructure/submission-integrity";
import {
  decideMembershipApplication as decideMembershipApplicationRepository,
  readMembershipReviewEligibilityDisplay,
  type MembershipDecisionInput,
} from "./infrastructure/supabase-membership-approval-repository";
import { withdrawApplication } from "./infrastructure/supabase-withdrawal-repository";

export async function withdrawMyMembershipApplication(reference: string, operationId: string) {
  return withdrawApplication(reference, operationId);
}

export async function decideMembershipApplication(input: MembershipDecisionInput) {
  return decideMembershipApplicationRepository(input);
}

export async function getMembershipReviewEligibilityDisplay(applicationId: string) {
  return readMembershipReviewEligibilityDisplay(applicationId);
}

const applicantApplicationLogger = createConsoleLogger({ module: "applicant-application" });

export type MembershipSubmissionOutcome =
  | { readonly kind: "submitted"; readonly result: SubmissionResult }
  | { readonly kind: "invalid" }
  | { readonly kind: "invalid_photo" }
  | { readonly kind: "legacy_retry_unavailable" }
  | { readonly kind: "disabled" }
  | { readonly kind: "conflict" }
  | { readonly kind: "unavailable" };

/** Dedicated composition-boundary access to the server-only cleanup HMAC setting. */
export function getMembershipPhotoCleanupSecret(): string | undefined {
  return getServerEnv().MEMBERSHIP_PHOTO_CLEANUP_HMAC_SECRET;
}

/** Dedicated composition-boundary access to the server-only account provisioning HMAC secret. */
export function getMemberAccountProvisioningSecret(): string | undefined {
  return getServerEnv().MEMBER_ACCOUNT_PROVISIONING_HMAC_SECRET;
}

/** Dedicated composition-boundary access to the explicit Supabase project ref override. */
export function getConfiguredSupabaseProjectRef(): string | undefined {
  return getServerEnv().CYON_SUPABASE_PROJECT_REF;
}

function submissionConfigIsEnabled(): boolean {
  try {
    const env = getServerEnv();
    return (
      env.APP_ENV === "development" &&
      env.MEMBERSHIP_APPLICATION_SUBMISSION_ENABLED === "true" &&
      Boolean(env.CYON_ACTIVE_PARISH_ID)
    );
  } catch {
    return false;
  }
}

/** Read-only dashboard/status access is independent of whether intake is enabled. */
export async function isMembershipApplicationOverviewAvailable(): Promise<boolean> {
  let parishConfigured = false;
  try {
    parishConfigured = Boolean(getServerEnv().CYON_ACTIVE_PARISH_ID);
  } catch {
    // Fail closed when server configuration is malformed.
  }
  if (!parishConfigured) {
    applicantApplicationLogger.warn("applicant application access is disabled by configuration", {
      failureStage: "overview_configuration",
    });
    return false;
  }
  try {
    await resolveOperationalParish();
    return true;
  } catch (error) {
    applicantApplicationLogger.error("applicant application parish resolution failed", {
      failureStage: "overview_parish_resolution",
      ...describeError(error),
    });
    return false;
  }
}

/** Submission/draft intake remains gated by the explicit development feature flag. */
export async function isMembershipApplicationSubmissionAvailable(): Promise<boolean> {
  if (!submissionConfigIsEnabled()) return false;
  return isMembershipApplicationOverviewAvailable();
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(object[key])}`)
    .join(",")}}`;
}

const SAFE_SUBMISSION_ERROR_CODES = new Set([
  "dob_key_provider_unavailable",
  "dob_kms_provider_unavailable",
  "dob_key_unavailable",
  "dob_key_invalid",
  "dob_key_id_invalid",
  "submission_integrity_key_unavailable",
  "submission_integrity_key_invalid",
  "submission_unavailable",
]);

type SubmissionFailureStage =
  | "dob_key_provider"
  | "submission_integrity_key"
  | "parish_resolution"
  | "photo_verification"
  | "dob_encryption"
  | "dob_commitment"
  | "submission_rpc";

function safeSubmissionErrorMetadata(error: unknown): {
  readonly errorCode: string;
  readonly sqlstate?: string;
} {
  const errorCode =
    error instanceof Error && SAFE_SUBMISSION_ERROR_CODES.has(error.message)
      ? error.message
      : "unexpected_error";
  const rawSqlstate =
    error && typeof error === "object" && "sqlstate" in error
      ? (error as { sqlstate?: unknown }).sqlstate
      : undefined;
  if (typeof rawSqlstate === "string" && /^[A-Z0-9]{5}$/.test(rawSqlstate)) {
    return { errorCode, sqlstate: rawSqlstate };
  }
  return { errorCode };
}

export async function submitMembershipApplication(input: {
  readonly applicantAuthId: string;
  readonly verifiedEmail: string;
  readonly idempotencyKey: string;
  readonly draft: unknown;
  readonly passportPhotoId: string;
  readonly guidanceConsentRequired: boolean;
}): Promise<MembershipSubmissionOutcome> {
  if (!submissionConfigIsEnabled()) return { kind: "disabled" };

  const parsed = membershipApplicationSubmissionSchema.safeParse(input.draft);
  if (!parsed.success) return { kind: "invalid" };
  if (!z.string().uuid().safeParse(input.passportPhotoId).success) return { kind: "invalid_photo" };

  let failureStage: SubmissionFailureStage = "dob_key_provider";
  try {
    // Submission crypto is independent from approval assertion signing.
    const dobKeyProvider = getDobKeyProvider();
    failureStage = "submission_integrity_key";
    const submissionIntegrityKey = getSubmissionIntegrityHmacKey();
    failureStage = "parish_resolution";
    const parish = await resolveOperationalParish();
    failureStage = "photo_verification";
    const passportPhotoVerified = await verifyApplicantPassportPhotoForSubmission({
      applicantAuthId: input.applicantAuthId,
      parishId: parish.id,
      photoId: input.passportPhotoId,
    });
    failureStage = "dob_encryption";
    const dob = await encryptDateOfBirth(parsed.data.dateOfBirth, dobKeyProvider, {
      applicantAuthId: input.applicantAuthId,
      parishId: parish.id,
    });
    const payload = toPersistedApplicationPayload(parsed.data, input.verifiedEmail);
    // A dedicated server-keyed commitment binds same-key retries to DOB without storing
    // a reversible/plain DOB digest. Randomized ciphertext cannot provide stable retry identity.
    failureStage = "dob_commitment";
    let dobCommitment: string;
    try {
      dobCommitment = createDobSubmissionCommitment(
        parsed.data.dateOfBirth,
        submissionIntegrityKey,
      );
    } finally {
      submissionIntegrityKey.fill(0);
    }
    const requestDigest = canonicalize({
      payload,
      passportPhotoId: input.passportPhotoId,
      guidanceConsentRequired: input.guidanceConsentRequired,
      dobCommitment,
    });
    const keyDigest = createHash("sha256")
      .update(`${input.applicantAuthId}:membership_application.submit:${input.idempotencyKey}`)
      .digest();
    // The per-operation random key keeps the persisted payload digest non-reversible.
    const payloadDigest = createHmac("sha256", input.idempotencyKey).update(requestDigest).digest();
    failureStage = "submission_rpc";
    const result = await createSupabaseSubmissionRepository().submit({
      applicantAuthId: input.applicantAuthId,
      parishId: parish.id,
      payload,
      idempotencyKeyDigest: keyDigest,
      payloadDigest,
      correlationId: randomUUID(),
      passportPhotoId: input.passportPhotoId,
      passportPhotoVerified,
      guidanceConsentRequired: input.guidanceConsentRequired,
      dobEnvelope: dob.envelope,
      dobKeyVersion: dob.keyVersion,
      digestVersion: SUBMISSION_DIGEST_VERSION,
    });
    return { kind: "submitted", result };
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_photo")
      return { kind: "invalid_photo" };
    if (error instanceof Error && error.message === "submission_conflict")
      return { kind: "conflict" };
    if (error instanceof Error && error.message === "idempotency_conflict")
      return { kind: "conflict" };
    if (error instanceof Error && error.message === "legacy_submission_retry_unavailable")
      return { kind: "legacy_retry_unavailable" };
    applicantApplicationLogger.error("membership application submission failed", {
      failureStage,
      ...safeSubmissionErrorMetadata(error),
    });
    return { kind: "unavailable" };
  }
}

export type DraftSaveOutcome =
  | {
      readonly kind: "saved";
      readonly result: {
        readonly draftId: string;
        readonly activeStep: number;
        readonly lastActivityAt: string;
        readonly expiresAt: string;
        readonly updatedAt: string;
      };
    }
  | { readonly kind: "invalid" | "disabled" | "conflict" | "application_open" | "unavailable" };

function applicationAccessIsEnabled(): boolean {
  return submissionConfigIsEnabled();
}

export async function saveMembershipApplicationDraft(input: {
  readonly applicantAuthId: string;
  readonly payload: unknown;
  readonly activeStep: number;
  readonly expectedUpdatedAt: string | null;
}): Promise<DraftSaveOutcome> {
  if (!applicationAccessIsEnabled()) return { kind: "disabled" };
  const parsed = membershipApplicationDraftPayloadSchema.safeParse(input.payload);
  if (
    !parsed.success ||
    !Number.isInteger(input.activeStep) ||
    input.activeStep < 0 ||
    input.activeStep > 9
  ) {
    return { kind: "invalid" };
  }
  try {
    const parish = await resolveOperationalParish();
    const result = await createSupabaseApplicantApplicationRepository().saveDraft({
      applicantAuthId: input.applicantAuthId,
      parishId: parish.id,
      payload: parsed.data,
      activeStep: input.activeStep,
      expectedUpdatedAt: input.expectedUpdatedAt,
      correlationId: randomUUID(),
    });
    return { kind: "saved", result };
  } catch (error) {
    if (error instanceof Error && error.message === "draft_version_conflict")
      return { kind: "conflict" };
    if (error instanceof Error && error.message === "application_already_open")
      return { kind: "application_open" };
    return { kind: "unavailable" };
  }
}

export async function getMyMembershipApplicationOverview() {
  const parish = await resolveOperationalParish();
  return createSupabaseApplicantApplicationRepository().getOverview({
    parishId: parish.id,
    correlationId: randomUUID(),
  });
}

export async function getMyMembershipApplicationDraft(applicantAuthId: string) {
  if (!applicationAccessIsEnabled()) return null;
  const parish = await resolveOperationalParish();
  return createSupabaseApplicantApplicationRepository().getDraft({
    applicantAuthId,
    parishId: parish.id,
    correlationId: randomUUID(),
  });
}
