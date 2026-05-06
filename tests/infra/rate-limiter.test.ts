import { describe, it, expect } from "vitest";
import { createRateLimiter } from "../../src/infra/rate-limiter.js";

describe("createRateLimiter", () => {
  it("permits one request immediately", async () => {
    const now = 1000;
    const limiter = createRateLimiter({ minIntervalMs: 100, now: () => now });
    const wait = await limiter.next();
    expect(wait).toBe(0);
  });

  it("returns wait time for subsequent requests", async () => {
    let now = 1000;
    const limiter = createRateLimiter({ minIntervalMs: 100, now: () => now });
    await limiter.next();
    now += 30;
    const wait = await limiter.next();
    expect(wait).toBe(70);
  });

  it("returns 0 once interval has elapsed", async () => {
    let now = 1000;
    const limiter = createRateLimiter({ minIntervalMs: 100, now: () => now });
    await limiter.next();
    now += 200;
    const wait = await limiter.next();
    expect(wait).toBe(0);
  });
});
