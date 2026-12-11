import { createFixedWindowRateLimiter } from "@/infrastructure/http/fixed-window-rate-limit";

const qrCheckInLimiter = createFixedWindowRateLimiter({
  limit: 10,
  windowMs: 60_000,
});
const qrIssueLimiter = createFixedWindowRateLimiter({
  limit: 10,
  windowMs: 60_000,
});

function clientKey(request: Request, sessionReference?: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") ?? "unknown";
  return sessionReference ? `${ip}:${sessionReference}` : ip;
}

export function consumeQrCheckInRateLimit(request: Request, sessionReference?: string) {
  return qrCheckInLimiter.consume(clientKey(request, sessionReference));
}

export function consumeQrIssueRateLimit(request: Request, sessionReference?: string) {
  return qrIssueLimiter.consume(clientKey(request, sessionReference));
}

export function resetAttendanceRequestRateLimits(): void {
  qrCheckInLimiter.reset();
  qrIssueLimiter.reset();
}
