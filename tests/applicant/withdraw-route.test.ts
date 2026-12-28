import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/applicant/membership-applications/[reference]/withdraw/route";
import { withdrawApplication } from "@/modules/membership-application/infrastructure/supabase-withdrawal-repository";
import { verifyApplicantSession } from "@/modules/applicant-auth/application/verify-applicant-session";

const mocks = vi.hoisted(() => ({
  getVerifiedApplicant: vi.fn(),
  withdrawMyMembershipApplication: vi.fn(),
  createServerSupabaseClient: vi.fn(),
  createAdminSupabaseClient: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/modules/applicant-auth/composition", () => ({
  getVerifiedApplicant: mocks.getVerifiedApplicant,
}));
vi.mock("@/modules/membership-application/composition", () => ({
  withdrawMyMembershipApplication: mocks.withdrawMyMembershipApplication,
}));
vi.mock("@/infrastructure/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
}));
vi.mock("@/infrastructure/supabase/admin", () => ({
  createAdminSupabaseClient: mocks.createAdminSupabaseClient,
}));

const VALID_REFERENCE = "9c98d5f5-7e65-4cc3-a333-7bfbec7aa1c5";
const VALID_OPERATION_ID = "63d7d3b6-2d7a-42de-a0e4-8d099aa33c12";

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(
    `http://localhost:3000/api/applicant/membership-applications/${VALID_REFERENCE}/withdraw`,
    {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
  );
}

function streamedRequest(chunks: Uint8Array[], contentLength?: string) {
  let index = 0;
  let canceled = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (index < chunks.length) controller.enqueue(chunks[index++]!);
        else controller.close();
      },
      cancel() {
        canceled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const headers: Record<string, string> = {
    origin: "http://localhost:3000",
    "content-type": "application/json",
  };
  if (contentLength !== undefined) headers["content-length"] = contentLength;
  return {
    request: new Request(
      `http://localhost:3000/api/applicant/membership-applications/${VALID_REFERENCE}/withdraw`,
      {
        method: "POST",
        headers,
        body: stream,
        duplex: "half",
      } as RequestInit,
    ),
    canceled: () => canceled,
  };
}

function context(reference = VALID_REFERENCE) {
  return { params: Promise.resolve({ reference }) };
}

function expectNoStoreHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("vary")).toBe("cookie");
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  mocks.getVerifiedApplicant.mockResolvedValue({
    id: "verified-user-id",
    email: "verified@example.test",
    emailConfirmedAt: "2026-11-16T09:00:00.000Z",
  });
  mocks.withdrawMyMembershipApplication.mockResolvedValue({
    data: [
      {
        application_id: "internal-app-id-must-not-leak",
        application_status: "withdrawn",
        was_replay: false,
      },
    ],
    error: null,
  });
  mocks.rpc.mockResolvedValue({
    data: [
      {
        application_id: "internal-app-id",
        application_status: "withdrawn",
        was_replay: false,
      },
    ],
    error: null,
  });
  mocks.createServerSupabaseClient.mockResolvedValue({ rpc: mocks.rpc });
});

afterEach(() => vi.clearAllMocks());

describe("applicant withdrawal route", () => {
  it("rejects untrusted or missing origins before calling auth or RPC", async () => {
    const crossOrigin = await POST(
      post({ operationId: VALID_OPERATION_ID }, { origin: "https://attacker.test" }),
      context(),
    );
    expect(crossOrigin.status).toBe(403);
    expectNoStoreHeaders(crossOrigin);

    const missingOrigin = await POST(
      new Request(
        `http://localhost:3000/api/applicant/membership-applications/${VALID_REFERENCE}/withdraw`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ operationId: VALID_OPERATION_ID }),
        },
      ),
      context(),
    );
    expect(missingOrigin.status).toBe(403);
    expectNoStoreHeaders(missingOrigin);
    expect(mocks.getVerifiedApplicant).not.toHaveBeenCalled();
    expect(mocks.withdrawMyMembershipApplication).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests and auth lookup failures with 401", async () => {
    mocks.getVerifiedApplicant.mockResolvedValueOnce(null);
    const unauthenticated = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(unauthenticated.status).toBe(401);
    expectNoStoreHeaders(unauthenticated);

    mocks.getVerifiedApplicant.mockRejectedValueOnce(new Error("auth unavailable"));
    const failedAuth = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(failedAuth.status).toBe(401);
    expectNoStoreHeaders(failedAuth);
    expect(mocks.withdrawMyMembershipApplication).not.toHaveBeenCalled();
  });

  it("rejects authenticated applicants whose email is not confirmed", async () => {
    mocks.getVerifiedApplicant.mockImplementationOnce(() =>
      verifyApplicantSession({
        async getCurrentAuthUser() {
          return {
            id: "unconfirmed-user-id",
            email: "pending@example.test",
            emailConfirmedAt: null,
          };
        },
      }),
    );

    const response = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(response.status).toBe(401);
    expectNoStoreHeaders(response);
    expect(await response.json()).toEqual({ message: "Sign in to withdraw your application." });
    expect(mocks.withdrawMyMembershipApplication).not.toHaveBeenCalled();
  });

  it("rejects invalid application references with generic 404", async () => {
    const response = await POST(post({ operationId: VALID_OPERATION_ID }), context("not-a-uuid"));
    expect(response.status).toBe(404);
    expectNoStoreHeaders(response);
    expect(await response.json()).toEqual({ message: "Application could not be withdrawn." });
    expect(mocks.withdrawMyMembershipApplication).not.toHaveBeenCalled();
  });

  it.each([
    ["missing operationId", {}],
    ["invalid operationId", { operationId: "not-a-uuid" }],
    ["non-string operationId", { operationId: 12345 }],
    ["unexpected extra fields", { operationId: VALID_OPERATION_ID, applicantId: "forged" }],
    ["null JSON body", null],
    ["array JSON body", [VALID_OPERATION_ID]],
    ["malformed JSON text", "{invalid"],
  ])("rejects %s with 400", async (_label, body) => {
    const response = await POST(post(body), context());
    expect(response.status).toBe(400);
    expectNoStoreHeaders(response);
    expect(await response.json()).toEqual({ message: "The withdrawal request is invalid." });
    expect(mocks.withdrawMyMembershipApplication).not.toHaveBeenCalled();
  });

  it("rejects oversized and interrupted streamed request bodies without calling RPC", async () => {
    const oversized = streamedRequest([new Uint8Array(4 * 1024), new Uint8Array(1)]);
    const oversizedResponse = await POST(oversized.request, context());
    expect(oversizedResponse.status).toBe(413);
    expectNoStoreHeaders(oversizedResponse);
    expect(oversized.canceled()).toBe(true);

    const misleadingLength = streamedRequest([new Uint8Array(4 * 1024), new Uint8Array(1)], "10");
    const misleadingResponse = await POST(misleadingLength.request, context());
    expect(misleadingResponse.status).toBe(413);
    expectNoStoreHeaders(misleadingResponse);
    expect(misleadingLength.canceled()).toBe(true);

    const brokenStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{"));
        controller.error(new Error("synthetic stream interruption"));
      },
    });
    const interrupted = new Request(
      `http://localhost:3000/api/applicant/membership-applications/${VALID_REFERENCE}/withdraw`,
      {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: brokenStream,
        duplex: "half",
      } as RequestInit,
    );
    const interruptedResponse = await POST(interrupted, context());
    expect(interruptedResponse.status).toBe(400);
    expectNoStoreHeaders(interruptedResponse);
    expect(mocks.withdrawMyMembershipApplication).not.toHaveBeenCalled();
  });

  it("returns confirmed withdrawal status and replay flag without leaking internal application_id", async () => {
    const first = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(first.status).toBe(200);
    expectNoStoreHeaders(first);
    const firstJson = await first.json();
    expect(firstJson).toEqual({ status: "withdrawn", replay: false });
    expect(firstJson).not.toHaveProperty("application_id");
    expect(mocks.withdrawMyMembershipApplication).toHaveBeenCalledWith(
      VALID_REFERENCE,
      VALID_OPERATION_ID,
    );

    mocks.withdrawMyMembershipApplication.mockResolvedValueOnce({
      data: {
        application_id: "internal-app-id-must-not-leak",
        application_status: "withdrawn",
        was_replay: true,
      },
      error: null,
    });
    const replay = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(replay.status).toBe(200);
    expectNoStoreHeaders(replay);
    expect(await replay.json()).toEqual({ status: "withdrawn", replay: true });
  });

  it.each([
    [
      "ineligible or already withdrawn state (23514)",
      { code: "23514", message: "withdrawal_state_conflict: internal detail" },
      409,
      "This application can no longer be withdrawn.",
    ],
    [
      "non-owner or unavailable application (P0002)",
      { code: "P0002", message: "withdrawal_application_unavailable: secret-ref" },
      404,
      "Application could not be withdrawn.",
    ],
    [
      "operation conflict (23505)",
      { code: "23505", message: "withdrawal_operation_conflict: owner-uuid" },
      409,
      "This withdrawal request conflicts with an earlier request.",
    ],
    [
      "authorization denial from RPC (42501)",
      { code: "42501", message: "verified_applicant_required: auth.users" },
      403,
      "Withdrawal is not authorized.",
    ],
    [
      "invalid RPC arguments (22023)",
      { code: "22023", message: "withdrawal_request_invalid" },
      400,
      "The withdrawal request is invalid.",
    ],
    [
      "unexpected database error",
      { code: "XX000", message: "stack trace secret postgres detail" },
      503,
      "Withdrawal is temporarily unavailable. Please retry.",
    ],
  ])("safely maps %s without leaking internals", async (_label, error, status, message) => {
    mocks.withdrawMyMembershipApplication.mockResolvedValueOnce({ data: null, error });
    const response = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(response.status).toBe(status);
    expectNoStoreHeaders(response);
    const json = await response.json();
    expect(json).toEqual({ message });
    expect(JSON.stringify(json)).not.toMatch(/internal detail|secret-ref|owner-uuid|postgres/i);
  });

  it("maps thrown repository exceptions to generic 503 without leaking details", async () => {
    mocks.withdrawMyMembershipApplication.mockRejectedValueOnce(
      new Error("connection refused: postgresql://secret"),
    );
    const response = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(response.status).toBe(503);
    expectNoStoreHeaders(response);
    const json = await response.json();
    expect(json).toEqual({ message: "Withdrawal is temporarily unavailable. Please retry." });
    expect(JSON.stringify(json)).not.toMatch(/postgresql|connection refused/i);
  });

  it.each([
    ["null data", null],
    ["empty array", []],
    ["wrong status", [{ application_status: "submitted", was_replay: false }]],
    ["missing replay flag", [{ application_status: "withdrawn" }]],
    [
      "multiple rows",
      [
        { application_status: "withdrawn", was_replay: false },
        { application_status: "withdrawn", was_replay: true },
      ],
    ],
    ["string payload", "unexpected"],
  ])("fails closed with 503 for unexpected repository response (%s)", async (_label, data) => {
    mocks.withdrawMyMembershipApplication.mockResolvedValueOnce({ data, error: null });
    const response = await POST(post({ operationId: VALID_OPERATION_ID }), context());
    expect(response.status).toBe(503);
    expectNoStoreHeaders(response);
    expect(await response.json()).toEqual({
      message: "Withdrawal could not be confirmed. Please refresh.",
    });
  });

  it("invokes withdraw_my_membership_application through the caller-JWT server client only", async () => {
    await withdrawApplication(VALID_REFERENCE, VALID_OPERATION_ID);
    expect(mocks.createServerSupabaseClient).toHaveBeenCalledTimes(1);
    expect(mocks.createAdminSupabaseClient).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("withdraw_my_membership_application", {
      p_application_reference: VALID_REFERENCE,
      p_operation_id: VALID_OPERATION_ID,
    });
  });
});
