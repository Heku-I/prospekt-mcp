import { describe, it, expect } from "vitest";
import { createLru } from "../../src/infra/lru.js";

describe("createLru", () => {
  it("stores and retrieves values", () => {
    const cache = createLru<string, number>({ max: 3 });
    cache.set("a", 1);
    expect(cache.get("a")).toBe(1);
    expect(cache.get("missing")).toBeUndefined();
  });

  it("evicts least-recently-used when full", () => {
    const cache = createLru<string, number>({ max: 2 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a"); // touch a
    cache.set("c", 3); // evicts b (LRU)
    expect(cache.get("a")).toBe(1);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("c")).toBe(3);
  });

  it("expires entries past TTL", () => {
    let now = 1000;
    const cache = createLru<string, number>({ max: 10, ttlMs: 100, now: () => now });
    cache.set("a", 1);
    expect(cache.get("a")).toBe(1);
    now += 200;
    expect(cache.get("a")).toBeUndefined();
  });
});
