import { describe, expect, it } from "vitest";
import { parseAttendanceQrPayload } from "@/modules/attendance/domain/qr-payload";

const sessionReference = "3f1937e0-5f82-44d9-b919-7189649763b2";
const token = "0123456789abcdef0123456789abcdef";

describe("parseAttendanceQrPayload", () => {
  it("extracts the existing attendance URL fragment payload", () => {
    expect(
      parseAttendanceQrPayload(
        `https://connect.example/attendance/scan#session=${sessionReference}&token=${token}`,
        "https://connect.example",
      ),
    ).toEqual({ ok: true, value: { sessionReference, token } });
  });

  it.each([
    ["not a URL", "https://connect.example"],
    [
      `https://connect.example/attendance/scan?session=${sessionReference}&token=${token}`,
      "https://connect.example",
    ],
    [
      `https://evil.example/attendance/scan#session=${sessionReference}&token=${token}`,
      "https://connect.example",
    ],
    [
      `https://connect.example/other#session=${sessionReference}&token=${token}`,
      "https://connect.example",
    ],
    [
      `https://connect.example/attendance/scan#session=invalid&token=${token}`,
      "https://connect.example",
    ],
    [
      `https://connect.example/attendance/scan#session=${sessionReference}&token=short`,
      "https://connect.example",
    ],
    [
      `https://connect.example/attendance/scan#session=${sessionReference}&token=${token}&extra=1`,
      "https://connect.example",
    ],
  ])("rejects malformed or unrelated QR data without returning it", (value, origin) => {
    expect(parseAttendanceQrPayload(value, origin)).toMatchObject({ ok: false });
  });
});
