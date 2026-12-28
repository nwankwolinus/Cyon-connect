// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WithdrawApplicationAction } from "@/components/applicant/withdraw-application-action";

vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function success(replay = true) {
  return { ok: true, status: 200, json: async () => ({ status: "withdrawn", replay }) };
}

function key(applicant: string, reference: string) {
  return `cyon:membership-application.withdraw:v1:${applicant}:${reference}`;
}

function sentOperationId(callIndex = vi.mocked(fetch).mock.calls.length - 1): string {
  const init = vi.mocked(fetch).mock.calls[callIndex]?.[1];
  return JSON.parse(String(init?.body)).operationId;
}

async function clickWithdraw() {
  const expectedCalls = vi.mocked(fetch).mock.calls.length + 1;
  fireEvent.click(screen.getByRole("button", { name: "Withdraw Application" }));
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(expectedCalls));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Withdraw Application" }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
}

describe("withdrawal operation recovery", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => success()),
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("persists the generated ID before sending the request and clears it on confirmed replay", async () => {
    const applicant = "owner-a";
    const ref = "app-a";
    let capturedId = "";
    vi.mocked(fetch).mockImplementationOnce(async (_input, init) => {
      capturedId = JSON.parse(String(init?.body)).operationId;
      expect(capturedId).toMatch(UUID_PATTERN);
      expect(sessionStorage.getItem(key(applicant, ref))).toBe(capturedId);
      return success() as never;
    });

    render(
      React.createElement(WithdrawApplicationAction, { applicantId: applicant, reference: ref }),
    );
    await clickWithdraw();

    expect(sentOperationId(0)).toBe(capturedId);
    expect(sessionStorage.getItem(key(applicant, ref))).toBeNull();
  });

  it("recovers the same ID after remount and retries a lost response", async () => {
    const applicant = "owner-a";
    const ref = "app-a";
    let calls = 0;
    let firstId = "";
    vi.mocked(fetch).mockImplementation(async (_input, init) => {
      calls++;
      const id = JSON.parse(String(init?.body)).operationId;
      if (calls === 1) {
        firstId = id;
        expect(firstId).toMatch(UUID_PATTERN);
        expect(sessionStorage.getItem(key(applicant, ref))).toBe(firstId);
        throw new TypeError("network lost");
      }
      expect(id).toBe(firstId);
      return success() as never;
    });

    const first = render(
      React.createElement(WithdrawApplicationAction, { applicantId: applicant, reference: ref }),
    );
    await clickWithdraw();
    expect(sessionStorage.getItem(key(applicant, ref))).toBe(firstId);
    expect(sentOperationId(0)).toBe(firstId);

    first.unmount();
    render(
      React.createElement(WithdrawApplicationAction, { applicantId: applicant, reference: ref }),
    );
    await clickWithdraw();
    expect(sentOperationId(1)).toBe(firstId);
    expect(sessionStorage.getItem(key(applicant, ref))).toBeNull();
  });

  it("reuses an existing pending ID stored for the same applicant and application", async () => {
    const applicant = "owner-a";
    const ref = "app-a";
    const existingId = "11111111-1111-4111-8111-111111111111";
    sessionStorage.setItem(key(applicant, ref), existingId);

    render(
      React.createElement(WithdrawApplicationAction, { applicantId: applicant, reference: ref }),
    );
    await clickWithdraw();

    expect(sentOperationId(0)).toBe(existingId);
    expect(sessionStorage.getItem(key(applicant, ref))).toBeNull();
  });

  it.each([
    [
      "401 unauthenticated",
      { ok: false, status: 401, json: async () => ({ message: "sign in" }) },
      "sign in",
    ],
    [
      "403 authorization failure",
      { ok: false, status: 403, json: async () => ({ message: "denied" }) },
      "denied",
    ],
    [
      "404 not found",
      { ok: false, status: 404, json: async () => ({ message: "unavailable" }) },
      "unavailable",
    ],
    [
      "409 conflict",
      { ok: false, status: 409, json: async () => ({ message: "state changed" }) },
      "state changed",
    ],
    [
      "503 temporary server failure",
      { ok: false, status: 503, json: async () => ({ message: "retry" }) },
      "retry",
    ],
    [
      "unexpected response status field",
      { ok: true, status: 200, json: async () => ({ status: "unknown" }) },
      "The result is uncertain. Retry to check the same withdrawal request.",
    ],
    [
      "malformed JSON body",
      {
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token");
        },
      },
      "The result is uncertain. Retry to check the same withdrawal request.",
    ],
  ])("preserves the exact pending ID after %s", async (_label, response, expectedMessage) => {
    const applicant = "owner-a";
    const ref = "app-a";
    vi.mocked(fetch).mockResolvedValueOnce(response as never);

    render(
      React.createElement(WithdrawApplicationAction, { applicantId: applicant, reference: ref }),
    );
    await clickWithdraw();

    const submittedId = sentOperationId(0);
    expect(submittedId).toMatch(UUID_PATTERN);
    expect(sessionStorage.getItem(key(applicant, ref))).toBe(submittedId);
    expect(screen.getByRole("alert").textContent).toBe(expectedMessage);

    // A subsequent retry for the same scope must reuse the exact preserved ID.
    vi.mocked(fetch).mockResolvedValueOnce(success() as never);
    await clickWithdraw();
    expect(sentOperationId(1)).toBe(submittedId);
    expect(sessionStorage.getItem(key(applicant, ref))).toBeNull();
  });

  it("isolates operation IDs by applicant and application across prop changes without unmounting", async () => {
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError("network lost");
    });

    const view = render(
      React.createElement(WithdrawApplicationAction, {
        applicantId: "owner-a",
        reference: "app-a",
      }),
    );
    await clickWithdraw();
    const idAA = sentOperationId(0);
    expect(idAA).toMatch(UUID_PATTERN);
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBe(idAA);

    // Applicant changes without unmount.
    view.rerender(
      React.createElement(WithdrawApplicationAction, {
        applicantId: "owner-b",
        reference: "app-a",
      }),
    );
    await clickWithdraw();
    const idBA = sentOperationId(1);
    expect(idBA).toMatch(UUID_PATTERN);
    expect(idBA).not.toBe(idAA);
    expect(sessionStorage.getItem(key("owner-b", "app-a"))).toBe(idBA);
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBe(idAA);

    // Application reference changes without unmount.
    view.rerender(
      React.createElement(WithdrawApplicationAction, {
        applicantId: "owner-a",
        reference: "app-b",
      }),
    );
    await clickWithdraw();
    const idAB = sentOperationId(2);
    expect(idAB).toMatch(UUID_PATTERN);
    expect(idAB).not.toBe(idAA);
    expect(idAB).not.toBe(idBA);
    expect(sessionStorage.getItem(key("owner-a", "app-b"))).toBe(idAB);
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBe(idAA);
    expect(sessionStorage.getItem(key("owner-b", "app-a"))).toBe(idBA);

    // Returning to owner-a/app-a must recover its original pending ID.
    view.rerender(
      React.createElement(WithdrawApplicationAction, {
        applicantId: "owner-a",
        reference: "app-a",
      }),
    );
    await clickWithdraw();
    expect(sentOperationId(3)).toBe(idAA);
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBe(idAA);
  });

  it("clears only the confirmed scope and does not leave a stale in-memory ID", async () => {
    const preExistingOtherId = "22222222-2222-4222-8222-222222222222";
    sessionStorage.setItem(key("owner-b", "app-a"), preExistingOtherId);

    const view = render(
      React.createElement(WithdrawApplicationAction, {
        applicantId: "owner-a",
        reference: "app-a",
      }),
    );
    vi.mocked(fetch).mockResolvedValueOnce(success(false) as never);
    await clickWithdraw();

    const firstId = sentOperationId(0);
    expect(firstId).toMatch(UUID_PATTERN);
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBeNull();
    expect(sessionStorage.getItem(key("owner-b", "app-a"))).toBe(preExistingOtherId);

    // Even if reload does not tear down the component, a later call on the same scope
    // must not reuse the cleared in-memory operation ID.
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("network lost") as never);
    await clickWithdraw();
    const secondId = sentOperationId(1);
    expect(secondId).toMatch(UUID_PATTERN);
    expect(secondId).not.toBe(firstId);
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBe(secondId);

    // Switching to owner-b/app-a must pick up its existing pending ID, not owner-a's.
    view.rerender(
      React.createElement(WithdrawApplicationAction, {
        applicantId: "owner-b",
        reference: "app-a",
      }),
    );
    vi.mocked(fetch).mockResolvedValueOnce(success() as never);
    await clickWithdraw();
    expect(sentOperationId(2)).toBe(preExistingOtherId);
    expect(sessionStorage.getItem(key("owner-b", "app-a"))).toBeNull();
    expect(sessionStorage.getItem(key("owner-a", "app-a"))).toBe(secondId);
  });
});
