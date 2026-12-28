import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSecret: vi.fn(),
  getProjectRef: vi.fn(),
  getSupabaseUrl: vi.fn(),
  consumeRequest: vi.fn(),
  claimJobs: vi.fn(),
  reconcile: vi.fn(),
  releaseClaim: vi.fn(),
}));

vi.mock("@/modules/membership-application/composition", () => ({
  getMemberAccountProvisioningSecret: mocks.getSecret,
  getConfiguredSupabaseProjectRef: mocks.getProjectRef,
}));
vi.mock("@/infrastructure/config/public", () => ({
  getSupabaseUrl: mocks.getSupabaseUrl,
}));
vi.mock(
  "@/modules/membership-application/infrastructure/supabase-account-provisioning-repository",
  () => ({
    createSupabaseAccountProvisioningRepository: () => ({
      consumeRequest: mocks.consumeRequest,
      claimJobs: mocks.claimJobs,
      reconcile: mocks.reconcile,
      releaseClaim: mocks.releaseClaim,
    }),
  }),
);

import { POST } from "@/app/api/internal/member-account-provisioning/route";

const url = "http://localhost:3000/api/internal/member-account-provisioning";
const testSecret = "s".repeat(48);
const requestId = "8c2f75f3-b61b-4a2c-bf88-1fe5a6ab8946";

function sign(timestamp: string, id: string, secret = testSecret): string {
  return createHmac("sha256", secret).update(`${timestamp}.${id}`, "utf8").digest("hex");
}

function makeSignedRequest(
  options: {
    timestamp?: string;
    id?: string;
    signature?: string | null;
    body?: string;
    extraHeaders?: Record<string, string>;
  } = {},
) {
  const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
  const id = options.id ?? requestId;
  const sig = options.signature === undefined ? sign(timestamp, id) : options.signature;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-cyon-provisioning-timestamp": timestamp,
    "x-cyon-provisioning-request-id": id,
    ...(sig !== null ? { "x-cyon-provisioning-signature": sig } : {}),
    ...options.extraHeaders,
  };
  const body = options.body ?? JSON.stringify({ timestamp, requestId: id });
  return new Request(url, { method: "POST", headers, body });
}

describe("POST /api/internal/member-account-provisioning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSecret.mockReturnValue(testSecret);
    mocks.getProjectRef.mockReturnValue("stagingprojectref1234");
    mocks.getSupabaseUrl.mockReturnValue("https://stagingprojectref1234.supabase.co");
    mocks.consumeRequest.mockResolvedValue(true);
    mocks.claimJobs.mockResolvedValue([]);
  });

  it("returns 200 with aggregate counts and no-store/nosniff headers for a valid signed request", async () => {
    mocks.claimJobs.mockResolvedValue([
      {
        applicationId: "00000000-0000-4000-8000-000000000010",
        approvedByAuthId: "00000000-0000-4000-8000-000000000011",
        claimToken: "00000000-0000-4000-8000-000000000012",
        attemptCount: 0,
        status: "pending",
      },
    ]);
    mocks.reconcile.mockResolvedValue({ kind: "active", wasAlreadyActive: false });

    const response = await POST(makeSignedRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const json = await response.json();
    expect(json).toEqual({
      claimed: 1,
      activated: 1,
      alreadyActive: 0,
      blocked: 0,
      failed: 0,
      exhausted: 0,
      claimLost: 0,
      released: 0,
    });
    expect(mocks.reconcile).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000010",
      "00000000-0000-4000-8000-000000000011",
      "stagingprojectref1234",
      "00000000-0000-4000-8000-000000000012",
    );
  });

  it("returns 401 and skips claimJobs when signature is missing or invalid", async () => {
    const missing = await POST(makeSignedRequest({ signature: null }));
    expect(missing.status).toBe(401);
    const bad = await POST(makeSignedRequest({ signature: "b".repeat(64) }));
    expect(bad.status).toBe(401);
    expect(mocks.consumeRequest).not.toHaveBeenCalled();
    expect(mocks.claimJobs).not.toHaveBeenCalled();
  });

  it("returns 401 when timestamp is outside the 300-second window", async () => {
    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 600);
    const response = await POST(makeSignedRequest({ timestamp: staleTimestamp }));
    expect(response.status).toBe(401);
    expect(mocks.consumeRequest).not.toHaveBeenCalled();
    expect(mocks.claimJobs).not.toHaveBeenCalled();
  });

  it("returns 401 when requestId is replayed", async () => {
    mocks.consumeRequest.mockResolvedValue(false);
    const response = await POST(makeSignedRequest());
    expect(response.status).toBe(401);
    expect(mocks.consumeRequest).toHaveBeenCalledOnce();
    expect(mocks.claimJobs).not.toHaveBeenCalled();
  });

  it("returns 503 when HMAC secret or project ref is unconfigured", async () => {
    mocks.getSecret.mockReturnValue(undefined);
    mocks.getProjectRef.mockReturnValue(undefined);
    const noSecret = await POST(makeSignedRequest());
    expect(noSecret.status).toBe(503);
    expect(mocks.claimJobs).not.toHaveBeenCalled();

    mocks.getSecret.mockReturnValue(testSecret);
    mocks.getProjectRef.mockReturnValue(undefined);
    mocks.getSupabaseUrl.mockReturnValue("http://127.0.0.1:54321");
    const noRef = await POST(makeSignedRequest());
    expect(noRef.status).toBe(503);
    expect(mocks.claimJobs).not.toHaveBeenCalled();
  });

  it("returns 413 for oversized bodies and 400 for malformed or interrupted bodies", async () => {
    const oversized = await POST(
      makeSignedRequest({
        body: " ".repeat(1100),
        extraHeaders: { "content-length": "1100" },
      }),
    );
    expect(oversized.status).toBe(413);

    const malformed = await POST(makeSignedRequest({ body: "{invalid" }));
    expect(malformed.status).toBe(400);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{"));
        controller.error(new Error("synthetic stream interruption"));
      },
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const interrupted = await POST(
      new Request(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cyon-provisioning-timestamp": timestamp,
          "x-cyon-provisioning-request-id": requestId,
          "x-cyon-provisioning-signature": sign(timestamp, requestId),
        },
        body: stream,
        duplex: "half",
      } as RequestInit),
    );
    expect(interrupted.status).toBe(400);
    expect(mocks.claimJobs).not.toHaveBeenCalled();
  });

  it("returns 503 with generic message when repository throws", async () => {
    mocks.claimJobs.mockRejectedValue(new Error("secret database stack trace"));
    const response = await POST(makeSignedRequest());
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(text).not.toContain("secret database stack trace");
    expect(text).not.toContain(testSecret);
  });
});
