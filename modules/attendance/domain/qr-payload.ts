import { z } from "zod";

const sessionReferenceSchema = z.string().uuid();
const tokenSchema = z.string().min(16).max(256);

export interface AttendanceQrPayload {
  readonly sessionReference: string;
  readonly token: string;
}

export type AttendanceQrPayloadResult =
  | { readonly ok: true; readonly value: AttendanceQrPayload }
  | { readonly ok: false; readonly message: string };

export function parseAttendanceQrPayload(
  value: string,
  expectedOrigin: string,
): AttendanceQrPayloadResult {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, message: "This is not a valid CYON Connect attendance QR code." };
  }

  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.origin !== expectedOrigin ||
    url.username ||
    url.password ||
    url.search ||
    url.pathname !== "/attendance/scan"
  ) {
    return { ok: false, message: "This is not a CYON Connect attendance session QR code." };
  }

  const params = new URLSearchParams(url.hash.slice(1));
  const sessionReference = params.get("session");
  const token = params.get("token");
  if (
    params.size !== 2 ||
    sessionReference === null ||
    token === null ||
    !sessionReferenceSchema.safeParse(sessionReference).success ||
    !tokenSchema.safeParse(token).success
  ) {
    return {
      ok: false,
      message: "This QR code does not contain valid attendance session details.",
    };
  }

  return { ok: true, value: { sessionReference, token } };
}
