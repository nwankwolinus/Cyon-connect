import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getQueue } from "@/app/api/membership-review/route";
import { GET as getDetail } from "@/app/api/membership-review/[reference]/route";

const mocks = vi.hoisted(() => ({
  getMembershipReviewQueue: vi.fn(),
  parseReviewQueueQuery: vi.fn(),
  getMembershipReviewApplicationDetail: vi.fn(),
}));

vi.mock("@/modules/membership-review/composition", () => ({
  getMembershipReviewQueue: mocks.getMembershipReviewQueue,
  parseReviewQueueQuery: mocks.parseReviewQueueQuery,
  getMembershipReviewApplicationDetail: mocks.getMembershipReviewApplicationDetail,
}));

beforeEach(() => {
  mocks.parseReviewQueueQuery.mockReturnValue({ limit: 25 });
  mocks.getMembershipReviewQueue.mockResolvedValue({
    kind: "permitted",
    value: { items: [], nextCursor: null },
  });
  mocks.getMembershipReviewApplicationDetail.mockResolvedValue({
    kind: "permitted",
    value: {
      applicationReference: "00000000-0000-4000-8000-000000000001",
      applicant: { identity: {} },
    },
  });
});

afterEach(() => {
  mocks.parseReviewQueueQuery.mockReset();
  mocks.getMembershipReviewQueue.mockReset();
  mocks.getMembershipReviewApplicationDetail.mockReset();
});

describe("membership review read routes", () => {
  it("returns an uncached queue projection and validates query input", async () => {
    const response = await getQueue(new Request("http://app/api/membership-review"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("vary")).toBe("cookie");
    expect(await response.json()).toEqual({ items: [], nextCursor: null });

    mocks.parseReviewQueueQuery.mockReturnValueOnce(null);
    const invalid = await getQueue(new Request("http://app/api/membership-review?limit=999"));
    expect(invalid.status).toBe(400);
    expect(mocks.getMembershipReviewQueue).toHaveBeenCalledOnce();
  });

  it.each([
    ["unauthenticated", 401],
    ["denied", 403],
    ["invalid", 400],
    ["unavailable", 503],
  ] as const)("maps queue %s to %i without leaking details", async (kind, status) => {
    mocks.getMembershipReviewQueue.mockResolvedValueOnce({ kind });
    const response = await getQueue(new Request("http://app/api/membership-review"));
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.text()).toLowerCase()).not.toContain("sql");
  });

  it("distinguishes detail authorization failure from missing and malformed references", async () => {
    mocks.getMembershipReviewApplicationDetail.mockResolvedValueOnce({ kind: "denied" });
    const denied = await getDetail(new Request("http://app/api/detail"), {
      params: Promise.resolve({ reference: "not-a-uuid" }),
    });
    expect(denied.status).toBe(403);
    expect((await denied.json()).message).toContain("cannot read application details");

    for (const kind of ["not_found", "invalid"] as const) {
      mocks.getMembershipReviewApplicationDetail.mockResolvedValueOnce({ kind });
      const response = await getDetail(new Request("http://app/api/detail"), {
        params: Promise.resolve({ reference: "not-a-uuid" }),
      });
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        message: "No application is available in your parish review scope.",
      });
    }
  });

  it("returns generic status codes for detail authentication and infrastructure failures", async () => {
    mocks.getMembershipReviewApplicationDetail.mockResolvedValueOnce({ kind: "unauthenticated" });
    const unauthenticated = await getDetail(new Request("http://app/api/detail"), {
      params: Promise.resolve({ reference: "00000000-0000-4000-8000-000000000001" }),
    });
    expect(unauthenticated.status).toBe(401);

    mocks.getMembershipReviewApplicationDetail.mockResolvedValueOnce({ kind: "unavailable" });
    const unavailable = await getDetail(new Request("http://app/api/detail"), {
      params: Promise.resolve({ reference: "00000000-0000-4000-8000-000000000001" }),
    });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("cache-control")).toBe("no-store");
  });
});
