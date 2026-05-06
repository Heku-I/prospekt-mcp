import { describe, it, expect, vi } from "vitest";
import { createPortalHealthGate } from "../../src/portals/health-gate.js";
import type { PortalAdapter } from "../../src/portals/types.js";

function mockAdapter(overrides: Partial<PortalAdapter> = {}): PortalAdapter {
  const base: PortalAdapter = {
    name: "hjem",
    supportedSorts: new Set(["price_asc", "price_desc", "newest", "area_desc"]),
    search: vi.fn().mockResolvedValue({ listings: [], total_estimated: 0 }),
    getDetails: vi.fn(),
    resolveLocation: vi.fn().mockResolvedValue([]),
    parseUrl: vi.fn().mockReturnValue(null),
    healthCheck: vi.fn().mockResolvedValue({ ok: true }),
  };
  return { ...base, ...overrides };
}

const dummyCriteria = {
  query_type: "buy" as const,
  portals: ["hjem" as const],
  sort: "newest" as const,
  limit: 20,
};

describe("createPortalHealthGate", () => {
  it("forwards search calls when healthy", async () => {
    const adapter = mockAdapter();
    const gate = await createPortalHealthGate(adapter, { trip: "one_shot" });
    const result = await gate.searchSafe(dummyCriteria);
    expect(result.warning).toBeUndefined();
    expect(adapter.search).toHaveBeenCalledOnce();
  });

  it("trips on first error in one_shot mode", async () => {
    const adapter = mockAdapter({
      search: vi.fn().mockRejectedValue(new Error("boom")),
    });
    const gate = await createPortalHealthGate(adapter, { trip: "one_shot" });

    const r1 = await gate.searchSafe(dummyCriteria);
    expect(r1.warning?.reason).toBe("fetch_failed");
    expect(gate.isEnabled()).toBe(false);

    const r2 = await gate.searchSafe(dummyCriteria);
    expect(r2.warning?.reason).toBe("circuit_open");
    expect(adapter.search).toHaveBeenCalledOnce(); // not called the second time
  });

  it("disables via env override 'off'", async () => {
    const adapter = mockAdapter();
    const gate = await createPortalHealthGate(adapter, { trip: "one_shot", envOverride: "off" });
    expect(gate.isEnabled()).toBe(false);
    const result = await gate.searchSafe(dummyCriteria);
    expect(result.warning?.reason).toBe("disabled");
    expect(adapter.search).not.toHaveBeenCalled();
  });

  it("trips after startup health check fails", async () => {
    const adapter = mockAdapter({
      healthCheck: vi.fn().mockResolvedValue({ ok: false, reason: "down" }),
    });
    const gate = await createPortalHealthGate(adapter, { trip: "one_shot" });
    expect(gate.isEnabled()).toBe(false);
  });

  it("skips startup health check when envOverride is 'force'", async () => {
    const adapter = mockAdapter({
      healthCheck: vi.fn().mockResolvedValue({ ok: false, reason: "would-fail" }),
    });
    const gate = await createPortalHealthGate(adapter, { trip: "one_shot", envOverride: "force" });
    expect(gate.isEnabled()).toBe(true);
    expect(adapter.healthCheck).not.toHaveBeenCalled();
  });
});

function makeMockAdapter(overrides: Partial<PortalAdapter> = {}): PortalAdapter {
  return {
    name: "finn",
    supportedSorts: new Set(),
    search: vi.fn().mockResolvedValue({ listings: [], total_estimated: 0 }),
    getDetails: vi.fn().mockRejectedValue(new Error("not impl")),
    resolveLocation: vi.fn().mockResolvedValue([]),
    parseUrl: vi.fn().mockReturnValue(null),
    healthCheck: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  };
}

describe("createPortalHealthGate (time_window mode)", () => {
  it("starts enabled when startup health check passes", async () => {
    const adapter = makeMockAdapter();
    const gate = await createPortalHealthGate(adapter, {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000, 900_000, 1_800_000, 3_600_000],
    });
    expect(gate.isEnabled()).toBe(true);
  });

  it("stays enabled after a single failure (below threshold)", async () => {
    const now = 1_000_000_000_000;
    const clock = () => new Date(now);
    let calls = 0;
    const adapter = makeMockAdapter({
      search: vi.fn().mockImplementation(async () => {
        calls += 1;
        if (calls === 1) throw new Error("429");
        return { listings: [], total_estimated: 0 };
      }),
    });
    const gate = await createPortalHealthGate(adapter, {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000],
      now: clock,
    });

    const r1 = await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    expect(r1.warning?.reason).toBe("fetch_failed");
    expect(gate.isEnabled()).toBe(true);
  });

  it("trips after N failures within the window", async () => {
    let now = 1_000_000_000_000;
    const clock = () => new Date(now);
    const adapter = makeMockAdapter({
      search: vi.fn().mockRejectedValue(new Error("429")),
    });
    const gate = await createPortalHealthGate(adapter, {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000],
      now: clock,
    });

    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    now += 30_000;
    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    expect(gate.isEnabled()).toBe(false);
  });

  it("does not trip when failures fall outside the window", async () => {
    let now = 1_000_000_000_000;
    const clock = () => new Date(now);
    const adapter = makeMockAdapter({
      search: vi.fn().mockRejectedValue(new Error("429")),
    });
    const gate = await createPortalHealthGate(adapter, {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000],
      now: clock,
    });

    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    now += 90_000; // outside the 60s window
    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    expect(gate.isEnabled()).toBe(true);
  });

  it("re-enables after cooldown expiry via half-open probe", async () => {
    let now = 1_000_000_000_000;
    const clock = () => new Date(now);
    let failures = 2;
    const adapter = makeMockAdapter({
      search: vi.fn().mockImplementation(async () => {
        if (failures > 0) {
          failures -= 1;
          throw new Error("429");
        }
        return { listings: [], total_estimated: 0 };
      }),
    });
    const gate = await createPortalHealthGate(adapter, {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000],
      now: clock,
    });

    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    expect(gate.isEnabled()).toBe(false);

    now += 300_001;
    expect(gate.isEnabled()).toBe(true);

    const r = await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    expect(r.warning).toBeUndefined();
    expect(gate.isEnabled()).toBe(true);
  });

  it("advances cooldown on failed half-open probe", async () => {
    let now = 1_000_000_000_000;
    const clock = () => new Date(now);
    const adapter = makeMockAdapter({
      search: vi.fn().mockRejectedValue(new Error("429")),
    });
    const gate = await createPortalHealthGate(adapter, {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000, 900_000],
      now: clock,
    });

    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });

    now += 300_001;
    await gate.searchSafe({ query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 });
    expect(gate.isEnabled()).toBe(false);

    now += 300_000;
    expect(gate.isEnabled()).toBe(false);

    now += 600_001;
    expect(gate.isEnabled()).toBe(true);
  });
});
