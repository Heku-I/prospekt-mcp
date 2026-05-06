// Min-interval rate primitive. Single-instance, host-unaware.

export type RateLimiter = {
  /** Returns the number of milliseconds the caller should wait before issuing the request. 0 = go now. */
  next: () => Promise<number>;
};

/**
 * Min-interval rate primitive. Each call to `next()` returns the milliseconds
 * the caller must wait before issuing its request, then reserves the next slot.
 * For per-host limiting, callers maintain a `Map<host, RateLimiter>` themselves;
 * this primitive is intentionally single-instance and unaware of hosts.
 *
 * Not a token bucket: there's no burst capacity and no token accumulation.
 */
export function createRateLimiter(opts: { minIntervalMs: number; now?: () => number }): RateLimiter {
  const now = opts.now ?? Date.now;
  let lastAt = 0;
  return {
    async next(): Promise<number> {
      const t = now();
      const wait = Math.max(0, lastAt + opts.minIntervalMs - t);
      lastAt = t + wait;
      return wait;
    },
  };
}
