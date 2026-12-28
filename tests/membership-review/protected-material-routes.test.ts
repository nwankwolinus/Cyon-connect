import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPhoto } from "@/app/api/membership-review/[reference]/photo/route";

const mocks = vi.hoisted(() => ({
  getMembershipReviewPhotoPath: vi.fn(),
  readStoredMembershipApplicationPhoto: vi.fn(),
  logReviewServiceException: vi.fn(),
  logReviewServiceFailure: vi.fn(),
}));

vi.mock("@/modules/membership-review/composition", () => ({
  getMembershipReviewPhotoPath: mocks.getMembershipReviewPhotoPath,
  logReviewServiceException: mocks.logReviewServiceException,
  logReviewServiceFailure: mocks.logReviewServiceFailure,
}));
vi.mock("@/modules/membership-application/composition-photo", () => ({
  readStoredMembershipApplicationPhoto: mocks.readStoredMembershipApplicationPhoto,
}));

const reference = "00000000-0000-4000-8000-000000000001";
const params = { params: Promise.resolve({ reference }) };

beforeEach(() => {
  mocks.getMembershipReviewPhotoPath.mockResolvedValue({
    kind: "permitted",
    objectPath: "private/applicant/photo.jpg",
  });
  mocks.readStoredMembershipApplicationPhoto.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]));
});
afterEach(() => vi.resetAllMocks());

describe("protected membership review photo route", () => {
  it("does not read storage for unauthorized or missing photos", async () => {
    mocks.getMembershipReviewPhotoPath.mockResolvedValueOnce({ kind: "denied" });
    const denied = await getPhoto(new Request("http://app/photo"), params);
    expect(denied.status).toBe(403);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.readStoredMembershipApplicationPhoto).not.toHaveBeenCalled();

    mocks.getMembershipReviewPhotoPath.mockResolvedValueOnce({ kind: "missing" });
    const missing = await getPhoto(new Request("http://app/photo"), params);
    expect(missing.status).toBe(404);
    expect(mocks.readStoredMembershipApplicationPhoto).not.toHaveBeenCalled();
  });

  it("serves authorised bytes with private no-store and content-sniffing protections", async () => {
    const response = await getPhoto(new Request("http://app/photo"), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(mocks.readStoredMembershipApplicationPhoto).toHaveBeenCalledWith(
      "private/applicant/photo.jpg",
    );
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([0xff, 0xd8, 0xff]);
  });

  it("surfaces storage failures as a retryable service error", async () => {
    mocks.readStoredMembershipApplicationPhoto.mockRejectedValueOnce(
      new Error("synthetic storage failure"),
    );
    const response = await getPhoto(new Request("http://app/photo"), params);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      message: "The submitted photograph could not be retrieved.",
    });
  });
});
