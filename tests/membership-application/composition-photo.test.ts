import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveParish: vi.fn(),
  normalize: vi.fn(),
  storageFactory: vi.fn(),
  storageUpload: vi.fn(),
  storageRemove: vi.fn(),
  draftFactory: vi.fn(),
  getDraft: vi.fn(),
  photoFactory: vi.fn(),
  register: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("node:crypto", () => ({ randomUUID: vi.fn(() => "55555555-5555-4555-8555-555555555555") }));
vi.mock("@/infrastructure/organization/operational-parish", () => ({
  resolveOperationalParish: mocks.resolveParish,
}));
vi.mock("@/modules/membership-application/infrastructure/passport-photo", () => ({
  normalizePassportPhoto: mocks.normalize,
  passportPhotoLimits: { maxUploadBytes: 4 * 1024 * 1024 },
}));
vi.mock("@/modules/membership-application/infrastructure/supabase-passport-photo-storage", () => ({
  createSupabasePassportPhotoStorage: mocks.storageFactory,
  PassportPhotoStorageError: class PassportPhotoStorageError extends Error {
    constructor(readonly failure: string) {
      super("photo_unavailable");
    }
  },
}));
vi.mock(
  "@/modules/membership-application/infrastructure/supabase-passport-photo-repository",
  () => ({
    createSupabasePassportPhotoRepository: mocks.photoFactory,
    PassportPhotoRegistrationFailure: class PassportPhotoRegistrationFailure extends Error {
      constructor(readonly commitState: "not_committed" | "unknown") {
        super("photo_unavailable");
        this.name = "PassportPhotoRegistrationFailure";
      }
    },
  }),
);
vi.mock(
  "@/modules/membership-application/infrastructure/supabase-applicant-application-repository",
  () => ({
    createSupabaseApplicantApplicationRepository: mocks.draftFactory,
  }),
);
vi.mock("@/infrastructure/logging/console-logger", () => ({
  createConsoleLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { uploadApplicantPassportPhoto } from "@/modules/membership-application/composition-photo";
import { PassportPhotoRegistrationFailure } from "@/modules/membership-application/infrastructure/supabase-passport-photo-repository";

const applicantAuthId = "11111111-1111-4111-8111-111111111111";
const draftId = "22222222-2222-4222-8222-222222222222";
const parishId = "33333333-3333-4333-8333-333333333333";
const photoId = "55555555-5555-4555-8555-555555555555";
const normalized = Buffer.from("synthetic-normalized-jpeg");

beforeEach(() => {
  mocks.resolveParish.mockResolvedValue({ id: parishId });
  mocks.normalize.mockResolvedValue(normalized);
  mocks.storageUpload.mockResolvedValue(undefined);
  mocks.storageRemove.mockResolvedValue(undefined);
  mocks.storageFactory.mockReturnValue({
    upload: mocks.storageUpload,
    remove: mocks.storageRemove,
  });
  mocks.getDraft.mockResolvedValue({ draftId, passportPhotoId: null, updatedAt: "before" });
  mocks.draftFactory.mockReturnValue({ getDraft: mocks.getDraft });
  mocks.register.mockResolvedValue({ photoId, previousObjectPath: null, draftUpdatedAt: "after" });
  mocks.photoFactory.mockReturnValue({ register: mocks.register });
});

afterEach(() => vi.resetAllMocks());

describe("membership photograph upload orchestration", () => {
  it("uploads privately and returns the database-registered photograph reference", async () => {
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).resolves.toEqual({ photoId, draftUpdatedAt: "after" });
    expect(mocks.storageUpload).toHaveBeenCalledWith(
      `${applicantAuthId}/${draftId}/${photoId}.jpg`,
      normalized,
    );
    expect(mocks.register).toHaveBeenCalledWith(
      expect.objectContaining({
        applicantAuthId,
        parishId,
        draftId,
        photoId,
        objectPath: `${applicantAuthId}/${draftId}/${photoId}.jpg`,
        byteSize: normalized.byteLength,
      }),
    );
  });

  it("maps a provider initialization failure to a safe unavailable error", async () => {
    mocks.storageFactory.mockImplementationOnce(() => {
      throw new Error("Cloud file provider is not running; private detail");
    });
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).rejects.toThrow("photo_unavailable");
    expect(mocks.storageUpload).not.toHaveBeenCalled();
  });

  it("cleans up an unregistered object after a network/provider upload failure", async () => {
    mocks.storageUpload.mockRejectedValueOnce(new TypeError("private fetch detail"));
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).rejects.toThrow("photo_unavailable");
    expect(mocks.storageRemove).toHaveBeenCalledWith(
      `${applicantAuthId}/${draftId}/${photoId}.jpg`,
    );
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("reconciles an ambiguous registration response and preserves the committed object", async () => {
    mocks.register.mockRejectedValueOnce(new Error("synthetic timeout after commit"));
    mocks.getDraft
      .mockResolvedValueOnce({ draftId, passportPhotoId: null, updatedAt: "before" })
      .mockResolvedValueOnce({ draftId, passportPhotoId: photoId, updatedAt: "committed" });
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).resolves.toEqual({ photoId, draftUpdatedAt: "committed" });
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });

  it("removes a new object after the RPC definitively reports rollback", async () => {
    mocks.register.mockRejectedValueOnce(new PassportPhotoRegistrationFailure("not_committed"));
    mocks.getDraft
      .mockResolvedValueOnce({ draftId, passportPhotoId: null, updatedAt: "before" })
      .mockResolvedValueOnce({ draftId, passportPhotoId: null, updatedAt: "before" });
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).rejects.toThrow("photo_unavailable");
    expect(mocks.storageRemove).toHaveBeenCalledWith(
      `${applicantAuthId}/${draftId}/${photoId}.jpg`,
    );
  });

  it("preserves an ambiguous object when a committed application may have consumed the draft", async () => {
    mocks.register.mockRejectedValueOnce(new Error("ambiguous registration failure"));
    mocks.getDraft
      .mockResolvedValueOnce({ draftId, passportPhotoId: null, updatedAt: "before" })
      .mockResolvedValueOnce(null);
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).rejects.toThrow("photo_unavailable");
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });

  it("leaves an uploaded object intact when registration state cannot be reconciled", async () => {
    mocks.register.mockRejectedValueOnce(new Error("ambiguous registration failure"));
    mocks.getDraft
      .mockResolvedValueOnce({ draftId, passportPhotoId: null, updatedAt: "before" })
      .mockRejectedValueOnce(new Error("database read unavailable"));
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).rejects.toThrow("photo_unavailable");
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });

  it("does not upload for a missing or mismatched applicant draft", async () => {
    mocks.getDraft.mockResolvedValueOnce(null);
    await expect(
      uploadApplicantPassportPhoto({ applicantAuthId, draftId, bytes: Buffer.from("input") }),
    ).rejects.toThrow("photo_draft_unavailable");
    expect(mocks.storageUpload).not.toHaveBeenCalled();
  });
});
