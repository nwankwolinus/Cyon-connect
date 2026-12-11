export interface FixedWindowRateLimitResult {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

interface FixedWindowBucket {
  readonly expiresAt: number;
  count: number;
}

export function createFixedWindowRateLimiter(options: {
  readonly limit: number;
  readonly windowMs: number;
  readonly maxEntries?: number;
}) {
  const buckets = new Map<string, FixedWindowBucket>();
  const maxEntries = options.maxEntries ?? 10_000;

  return {
    consume(key: string): FixedWindowRateLimitResult {
      const now = Date.now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.expiresAt <= now) {
        bucket = { count: 0, expiresAt: now + options.windowMs };
        buckets.set(key, bucket);
      }

      if (bucket.count >= options.limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)),
        };
      }

      bucket.count += 1;
      if (buckets.size > maxEntries) {
        const oldestKey = buckets.keys().next().value as string | undefined;
        if (oldestKey) buckets.delete(oldestKey);
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },

    reset(): void {
      buckets.clear();
    },
  };
}
