// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  decodeFromConstraints: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("@zxing/browser", () => ({
  BrowserQRCodeReader: class {
    decodeFromConstraints(...args: unknown[]) {
      return mocks.decodeFromConstraints(...args);
    }
  },
}));

import { AttendanceQrScanner } from "@/modules/attendance/presentation/attendance-qr-scanner";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AttendanceQrScanner", () => {
  it("starts on explicit request, prefers the rear camera, submits once, and stops scanning", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    let onDecode: ((result: { getText: () => string } | undefined) => void) | undefined;
    mocks.decodeFromConstraints.mockImplementation(
      async (
        constraints: MediaStreamConstraints,
        video: HTMLVideoElement,
        callback: typeof onDecode,
      ) => {
        expect(video.tagName).toBe("VIDEO");
        onDecode = callback;
        return { stop: mocks.stop };
      },
    );
    const onScan = vi.fn();
    render(React.createElement(AttendanceQrScanner, { onScan }));

    expect(mocks.decodeFromConstraints).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
    await waitFor(() => expect(mocks.decodeFromConstraints).toHaveBeenCalledOnce());
    expect(mocks.decodeFromConstraints.mock.calls[0]?.[0]).toEqual({
      audio: false,
      video: { facingMode: { ideal: "environment" } },
    });

    const payload = `${window.location.origin}/attendance/scan#session=3f1937e0-5f82-44d9-b919-7189649763b2&token=0123456789abcdef0123456789abcdef`;
    onDecode?.({ getText: () => payload });
    onDecode?.({ getText: () => payload });
    expect(onScan).toHaveBeenCalledOnce();
    expect(onScan).toHaveBeenCalledWith({
      sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
      token: "0123456789abcdef0123456789abcdef",
    });
    await waitFor(() => expect(mocks.stop).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Stop camera" })).toBeNull();
  });

  it("reports camera permission failures and leaves the manual fallback available", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    const denied = Object.assign(new Error("camera permission denied"), {
      name: "NotAllowedError",
    });
    mocks.decodeFromConstraints.mockRejectedValue(denied);
    render(React.createElement(AttendanceQrScanner, { onScan: vi.fn() }));

    fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
    expect(await screen.findByText(/Camera access was denied/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start camera" })).toBeTruthy();
  });
});
