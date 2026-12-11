import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFixedWindowRateLimiter } from "@/infrastructure/http/fixed-window-rate-limit";

describe("fixed-window rate limiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T22:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows up to the limit and rejects subsequent calls until the window resets", () => {
    const limiter = createFixedWindowRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(limiter.consume("client").allowed).toBe(true);
    expect(limiter.consume("client").allowed).toBe(true);
    expect(limiter.consume("client")).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });

    vi.advanceTimersByTime(60_001);
    expect(limiter.consume("client").allowed).toBe(true);
  });

  it("tracks independent keys", () => {
    const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 60_000 });
    expect(limiter.consume("client-a").allowed).toBe(true);
    expect(limiter.consume("client-b").allowed).toBe(true);
    expect(limiter.consume("client-a").allowed).toBe(false);
  });
});
