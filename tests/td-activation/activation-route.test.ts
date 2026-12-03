import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/technical-director/activation/route";

const mocks = vi.hoisted(() => ({ activate: vi.fn(), origin: vi.fn() }));
vi.mock("@/modules/td-activation/composition", () => ({
  activateTechnicalDirectorAsOwner: mocks.activate,
}));
vi.mock("@/infrastructure/config/public", () => ({ hasTrustedAppOrigin: mocks.origin }));

afterEach(() => vi.clearAllMocks());

function request(body: unknown, origin = "https://cyon.example.invalid") {
  return new Request("https://cyon.example.invalid/api/technical-director/activation", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/technical-director/activation", () => {
  it("requires trusted origin, explicit confirmation and a v4 operation ID", async () => {
    mocks.origin.mockReturnValue(false);
    expect(
      (await POST(request({ confirmed: true, operationId: crypto.randomUUID() }))).status,
    ).toBe(403);
    mocks.origin.mockReturnValue(true);
    expect(
      (await POST(request({ confirmed: false, operationId: crypto.randomUUID() }))).status,
    ).toBe(400);
    expect((await POST(request({ confirmed: true, operationId: "not-a-uuid" }))).status).toBe(400);
    expect(mocks.activate).not.toHaveBeenCalled();
  });

  it("returns success only for verified server read-back", async () => {
    mocks.origin.mockReturnValue(true);
    const operationId = crypto.randomUUID();
    mocks.activate.mockResolvedValue({
      kind: "verified",
      accountId: "account-id",
      appointmentId: "appointment-id",
      permissionCodes: ["executive.role.assign"],
      idempotent: false,
    });
    const response = await POST(request({ confirmed: true, operationId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verified: true,
      appointmentId: "appointment-id",
    });
    expect(mocks.activate).toHaveBeenCalledWith(operationId);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not claim success on authorization or verification failure", async () => {
    mocks.origin.mockReturnValue(true);
    mocks.activate.mockResolvedValue({ kind: "unauthenticated" });
    expect(
      (await POST(request({ confirmed: true, operationId: crypto.randomUUID() }))).status,
    ).toBe(401);
    mocks.activate.mockResolvedValue({ kind: "denied" });
    expect(
      (await POST(request({ confirmed: true, operationId: crypto.randomUUID() }))).status,
    ).toBe(403);
    mocks.activate.mockResolvedValue({ kind: "unavailable" });
    expect(
      (await POST(request({ confirmed: true, operationId: crypto.randomUUID() }))).status,
    ).toBe(503);
  });
});
