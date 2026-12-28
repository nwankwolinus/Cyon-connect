import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createAdmin: vi.fn(),
  from: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: mocks.createAdmin,
}));

import { createSupabasePassportPhotoStorage } from "@/modules/membership-application/infrastructure/supabase-passport-photo-storage";

beforeEach(() => {
  mocks.upload.mockResolvedValue({ data: { path: "opaque/path.jpg" }, error: null });
  mocks.download.mockResolvedValue({ data: new Blob(["synthetic"]), error: null });
  mocks.remove.mockResolvedValue({ data: [], error: null });
  mocks.from.mockReturnValue({
    upload: mocks.upload,
    download: mocks.download,
    remove: mocks.remove,
  });
  mocks.createAdmin.mockReturnValue({ storage: { from: mocks.from } });
});

afterEach(() => vi.resetAllMocks());

describe("private Supabase passport-photo storage adapter", () => {
  it("initializes the fixed private bucket and uploads normalized JPEGs without overwrite", async () => {
    const storage = createSupabasePassportPhotoStorage();
    const bytes = Buffer.from("synthetic-jpeg");
    await storage.upload("owner/draft/photo.jpg", bytes);

    expect(mocks.from).toHaveBeenCalledWith("membership-applicant-photos");
    expect(mocks.upload).toHaveBeenCalledWith("owner/draft/photo.jpg", bytes, {
      contentType: "image/jpeg",
      upsert: false,
      cacheControl: "0",
    });
  });

  it("keeps initialization failures unavailable without exposing the provider message", () => {
    mocks.createAdmin.mockImplementationOnce(() => {
      throw new Error("Cloud file provider is not running; secret detail");
    });
    expect(() => createSupabasePassportPhotoStorage()).toThrow(
      "Cloud file provider is not running; secret detail",
    );
  });

  it.each([
    [{ statusCode: "403", error: "AccessDenied" }, "permission_denied"],
    [{ statusCode: "404", error: "NoSuchBucket" }, "bucket_missing"],
    [new TypeError("fetch failed"), "network_failure"],
    [{ statusCode: "500", error: "InternalError" }, "storage_failure"],
  ] as const)(
    "classifies provider failures without retaining their messages",
    async (failure, expected) => {
      mocks.upload.mockResolvedValueOnce({ data: null, error: failure });
      const storage = createSupabasePassportPhotoStorage();
      await expect(
        storage.upload("owner/draft/photo.jpg", Buffer.from("synthetic")),
      ).rejects.toMatchObject({
        name: "PassportPhotoStorageError",
        failure: expected,
        message: "photo_unavailable",
      });
    },
  );
});
