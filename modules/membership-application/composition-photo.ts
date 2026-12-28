import "server-only";
import { randomUUID } from "node:crypto";
import { resolveOperationalParish } from "@/infrastructure/organization/operational-parish";
import { normalizePassportPhoto, passportPhotoLimits } from "./infrastructure/passport-photo";
import {
  createSupabasePassportPhotoStorage,
  PassportPhotoStorageError,
  type PassportPhotoStorageFailure,
} from "./infrastructure/supabase-passport-photo-storage";
import {
  createSupabasePassportPhotoRepository,
  PassportPhotoRegistrationFailure,
} from "./infrastructure/supabase-passport-photo-repository";
import { createSupabaseApplicantApplicationRepository } from "./infrastructure/supabase-applicant-application-repository";
import { createConsoleLogger } from "@/infrastructure/logging/console-logger";
import { describeError } from "@/shared/logging/logger";

export { passportPhotoLimits } from "./infrastructure/passport-photo";

const photoLogger = createConsoleLogger({ module: "membership-photo" });

function storageFailure(
  error: unknown,
): PassportPhotoStorageFailure | "provider_initialization_failed" {
  if (error instanceof PassportPhotoStorageError) return error.failure;
  return "provider_initialization_failed";
}

async function deletePendingObject(objectPath: string) {
  await createSupabasePassportPhotoStorage().remove(objectPath);
  await createSupabasePassportPhotoRepository().finalizeDeletion(objectPath);
}

export async function uploadApplicantPassportPhoto(input: {
  readonly applicantAuthId: string;
  readonly draftId: string;
  readonly bytes: Buffer;
}) {
  const normalized = await normalizePassportPhoto(input.bytes);
  if (normalized.byteLength > passportPhotoLimits.maxUploadBytes) throw new Error("photo_invalid");
  const parish = await resolveOperationalParish();
  const draft = await createSupabaseApplicantApplicationRepository().getDraft({
    applicantAuthId: input.applicantAuthId,
    parishId: parish.id,
    correlationId: randomUUID(),
  });
  if (!draft || !("draftId" in draft) || draft.draftId !== input.draftId) {
    throw new Error("photo_draft_unavailable");
  }

  const photoId = randomUUID();
  const objectPath = `${input.applicantAuthId}/${input.draftId}/${photoId}.jpg`;
  let storage: ReturnType<typeof createSupabasePassportPhotoStorage>;
  try {
    storage = createSupabasePassportPhotoStorage();
  } catch (error) {
    photoLogger.error("membership photograph storage initialization failed", {
      stage: "provider_initialization",
      failure: "provider_initialization_failed",
      ...describeError(error),
    });
    throw new Error("photo_unavailable");
  }
  try {
    await storage.upload(objectPath, normalized);
  } catch (error) {
    photoLogger.error("membership photograph storage upload failed", {
      stage: "storage_upload",
      failure: storageFailure(error),
      ...describeError(error),
    });
    // The object path is unique and has not yet been registered in the database.
    await storage.remove(objectPath).catch((cleanupError) => {
      photoLogger.error("unregistered photograph cleanup failed", {
        stage: "upload_cleanup",
        ...describeError(cleanupError),
      });
    });
    throw new Error("photo_unavailable");
  }

  try {
    const registered = await createSupabasePassportPhotoRepository().register({
      applicantAuthId: input.applicantAuthId,
      parishId: parish.id,
      draftId: input.draftId,
      photoId,
      objectPath,
      byteSize: normalized.byteLength,
      correlationId: randomUUID(),
    });
    if (registered.previousObjectPath) {
      // Replacement already detached the previous object transactionally. Removal uses
      // the Storage API; a failure leaves only an inaccessible cleanup-queue item.
      await deletePendingObject(registered.previousObjectPath).catch(() => undefined);
    }
    return { photoId, draftUpdatedAt: registered.draftUpdatedAt };
  } catch (error) {
    photoLogger.error("membership photograph registration failed", {
      stage: "database_registration",
      ...describeError(error),
    });
    if (
      error instanceof PassportPhotoRegistrationFailure &&
      error.commitState === "not_committed"
    ) {
      await storage.remove(objectPath).catch((cleanupError) => {
        photoLogger.error("unregistered photograph cleanup failed", {
          stage: "registration_cleanup",
          ...describeError(cleanupError),
        });
      });
      throw new Error("photo_unavailable");
    }
    // A network timeout can occur after the registration transaction committed.
    // Reconcile before deleting so a committed draft reference never points at a
    // removed object. If reconciliation is unavailable or finds no draft reference,
    // preserve the object because submission may already have attached it.
    try {
      const latestDraft = await createSupabaseApplicantApplicationRepository().getDraft({
        applicantAuthId: input.applicantAuthId,
        parishId: parish.id,
        correlationId: randomUUID(),
      });
      if (
        latestDraft &&
        "draftId" in latestDraft &&
        latestDraft.draftId === input.draftId &&
        latestDraft.passportPhotoId === photoId
      ) {
        return { photoId, draftUpdatedAt: latestDraft.updatedAt };
      }
    } catch (reconcileError) {
      photoLogger.error("photograph registration could not be reconciled", {
        stage: "registration_reconciliation",
        ...describeError(reconcileError),
      });
    }
    throw new Error("photo_unavailable");
  }
}

export async function readApplicantPassportPhoto(input: {
  readonly applicantAuthId: string;
  readonly draftId: string;
}): Promise<Buffer | null> {
  const parish = await resolveOperationalParish();
  const photo = await createSupabasePassportPhotoRepository().get({
    applicantAuthId: input.applicantAuthId,
    parishId: parish.id,
    draftId: input.draftId,
    correlationId: randomUUID(),
  });
  if (!photo) return null;
  const bytes = await createSupabasePassportPhotoStorage().download(photo.objectPath);
  // Re-decode on every server read so missing, inaccessible, or corrupted objects fail closed.
  return normalizePassportPhoto(bytes);
}

export async function readStoredMembershipApplicationPhoto(objectPath: string): Promise<Buffer> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/i.test(
      objectPath,
    )
  ) {
    throw new Error("photo_unavailable");
  }
  const bytes = await createSupabasePassportPhotoStorage().download(objectPath);
  return normalizePassportPhoto(bytes);
}

export async function verifyApplicantPassportPhotoForSubmission(input: {
  readonly applicantAuthId: string;
  readonly parishId: string;
  readonly photoId: string;
}): Promise<boolean> {
  const photo = await createSupabasePassportPhotoRepository().getForSubmission({
    ...input,
    correlationId: randomUUID(),
  });
  if (!photo) return false;
  let bytes: Buffer;
  try {
    bytes = await createSupabasePassportPhotoStorage().download(photo.objectPath);
  } catch {
    return false;
  }
  try {
    await normalizePassportPhoto(bytes);
    return true;
  } catch {
    return false;
  }
}

export async function removeApplicantPassportPhoto(input: {
  readonly applicantAuthId: string;
  readonly draftId: string;
}): Promise<boolean> {
  const parish = await resolveOperationalParish();
  const objectPath = await createSupabasePassportPhotoRepository().remove({
    applicantAuthId: input.applicantAuthId,
    parishId: parish.id,
    draftId: input.draftId,
    correlationId: randomUUID(),
  });
  if (!objectPath) return false;
  await deletePendingObject(objectPath);
  return true;
}
