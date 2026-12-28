import "server-only";
import { createAdminSupabaseClient } from "@/infrastructure/supabase/admin";

const bucket = "membership-applicant-photos";

export type PassportPhotoStorageFailure =
  "permission_denied" | "bucket_missing" | "network_failure" | "storage_failure";

export class PassportPhotoStorageError extends Error {
  constructor(readonly failure: PassportPhotoStorageFailure) {
    super("photo_unavailable");
    this.name = "PassportPhotoStorageError";
  }
}

function classifyStorageFailure(error: unknown): PassportPhotoStorageError {
  if (error instanceof PassportPhotoStorageError) return error;
  const fields =
    typeof error === "object" && error !== null
      ? (error as { status?: unknown; statusCode?: unknown; code?: unknown; error?: unknown })
      : {};
  const status = Number(fields.statusCode ?? fields.status);
  const code = String(fields.code ?? fields.error ?? "");
  if (status === 403 || code === "AccessDenied" || code === "Unauthorized") {
    return new PassportPhotoStorageError("permission_denied");
  }
  if (status === 404 && (code === "NoSuchBucket" || code === "BucketNotFound")) {
    return new PassportPhotoStorageError("bucket_missing");
  }
  if (error instanceof TypeError || (error instanceof Error && /fetch|network/i.test(error.name))) {
    return new PassportPhotoStorageError("network_failure");
  }
  return new PassportPhotoStorageError("storage_failure");
}

export function createSupabasePassportPhotoStorage(fetchImplementation?: typeof fetch) {
  const storage = createAdminSupabaseClient(fetchImplementation).storage.from(bucket);
  async function removeObject(path: string): Promise<"deleted" | "already_absent"> {
    const { error } = await storage.remove([path]);
    if (!error) return "deleted";
    const candidate = error as unknown as { status?: unknown; code?: unknown };
    if (candidate.status === 404 && candidate.code === "NoSuchKey") return "already_absent";
    throw new Error("photo_unavailable");
  }
  return {
    async upload(path: string, bytes: Buffer) {
      try {
        const { error } = await storage.upload(path, bytes, {
          contentType: "image/jpeg",
          upsert: false,
          cacheControl: "0",
        });
        if (error) throw classifyStorageFailure(error);
      } catch (error) {
        throw classifyStorageFailure(error);
      }
    },
    async download(path: string): Promise<Buffer> {
      const { data, error } = await storage.download(path);
      if (error || !data) throw new Error("photo_unavailable");
      return Buffer.from(await data.arrayBuffer());
    },
    async remove(path: string) {
      await removeObject(path);
    },
    async removeForCleanup(path: string) {
      return removeObject(path);
    },
  };
}
