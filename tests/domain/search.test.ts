import { describe, it, expect, vi } from "vitest";
import { runSearch } from "../../src/domain/search.js";
import type { ListingSummary, SearchCriteria, PortalName } from "../../src/domain/types.js";
import type { PortalGate, SafeSearchResult } from "../../src/portals/types.js";

function listing(id: string, posted_at: string, price: number): ListingSummary {
  return {
    id, portal: "hjem", url: `https://www.hjem.no/eiendom/${id.split(":")[1]}`,
    title: id, address: null, postnr: null, kommune: null, coordinates: null,
    price, totalpris: null, fellesgjeld: null, felleskostnad: null,
    area_prom: null, area_bra: null, bedrooms: null,
    property_type: null, ownership_type: null, byggeår: null,
    primary_image: null, visning_next: null, posted_at, also_listed_on: [],
  };
}

function fakeGate(name: "hjem" | "finn" | "tass", listings: ListingSummary[], total: number, enabled = true): PortalGate {
  return {
    name,
    isEnabled: () => enabled,
    async searchSafe() {
      if (!enabled) return { listings: [], total_estimated: 0, warning: { portal: name, reason: "disabled" } };
      return { listings, total_estimated: total };
    },
    async getDetailsSafe() { return {}; },
  };
}

const baseCriteria: SearchCriteria = {
  query_type: "buy",
  portals: ["hjem"],
  sort: "newest",
  limit: 10,
};

describe("runSearch (single-portal, M1)", () => {
  it("returns all listings sorted by `newest` when below limit", async () => {
    const a = listing("hjem:a", "2026-05-01T08:00:00Z", 5_000_000);
    const b = listing("hjem:b", "2026-05-03T08:00:00Z", 8_000_000);
    const result = await runSearch(baseCriteria, [fakeGate("hjem", [a, b], 2)]);
    expect(result.listings.map((l) => l.id)).toEqual(["hjem:b", "hjem:a"]);
    expect(result.per_portal_counts).toEqual({ hjem: 2 });
    expect(result.total_estimated_pre_dedup).toBe(2);
    expect(result.truncated).toBe(false);
    expect(result.refine_hint).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it("truncates when result count exceeds limit and emits refine_hint", async () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      listing(`hjem:${i}`, `2026-05-${String(10 + i).padStart(2, "0")}T08:00:00Z`, 1_000_000 + i),
    );
    const criteria: SearchCriteria = { ...baseCriteria, limit: 2 };
    const result = await runSearch(criteria, [fakeGate("hjem", items, 100)]);
    expect(result.listings).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.refine_hint).toContain("narrow");
  });

  it("sorts by price_asc when requested", async () => {
    const a = listing("hjem:a", "2026-05-01T08:00:00Z", 5_000_000);
    const b = listing("hjem:b", "2026-05-03T08:00:00Z", 3_000_000);
    const result = await runSearch({ ...baseCriteria, sort: "price_asc" }, [fakeGate("hjem", [a, b], 2)]);
    expect(result.listings.map((l) => l.id)).toEqual(["hjem:b", "hjem:a"]);
  });

  it("propagates warnings from gates", async () => {
    const result = await runSearch(baseCriteria, [fakeGate("hjem", [], 0, false)]);
    expect(result.warnings).toEqual([{ portal: "hjem", reason: "disabled" }]);
  });
});

function mockGate(
  name: PortalName,
  result: SafeSearchResult,
  opts: { isEnabled?: boolean } = {},
): PortalGate {
  return {
    name,
    isEnabled: () => opts.isEnabled ?? true,
    searchSafe: vi.fn().mockResolvedValue(result),
    getDetailsSafe: vi.fn().mockResolvedValue({}),
  };
}

function listingFor(overrides: Partial<ListingSummary>): ListingSummary {
  return {
    id: "x:1", portal: "hjem", url: "https://example.com", title: "t",
    address: null, postnr: null, kommune: null, coordinates: null,
    price: null, totalpris: null, fellesgjeld: null, felleskostnad: null,
    area_prom: null, area_bra: null, bedrooms: null,
    property_type: null, ownership_type: null, byggeår: null,
    primary_image: null, visning_next: null, posted_at: null,
    also_listed_on: [], ...overrides,
  };
}

describe("runSearch — multi-portal fanout with dedup", () => {
  it("merges results from multiple portals and applies dedup", async () => {
    const hjemListing = listingFor({
      id: "hjem:1", portal: "hjem", url: "https://hjem.no/1",
      kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000,
    });
    const finnListing = listingFor({
      id: "finn:99", portal: "finn", url: "https://finn.no/99",
      kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7157 }, price: 5_050_000,
    });
    const hjem = mockGate("hjem", { listings: [hjemListing], total_estimated: 1 });
    const finn = mockGate("finn", { listings: [finnListing], total_estimated: 1 });

    const result = await runSearch(
      { query_type: "buy", portals: ["hjem", "finn"], sort: "newest", limit: 10 },
      [hjem, finn],
    );

    expect(result.listings.length).toBe(1);
    expect(result.listings[0]!.portal).toBe("hjem");
    expect(result.listings[0]!.also_listed_on).toEqual([
      { portal: "finn", url: "https://finn.no/99" },
    ]);
    expect(result.per_portal_counts).toEqual({ hjem: 1, finn: 1 });
    expect(result.warnings).toEqual([]);
  });

  it("returns only Hjem results when Finn gate is disabled, with circuit_open warning", async () => {
    const hjem = mockGate("hjem", { listings: [listingFor({ id: "hjem:1" })], total_estimated: 1 });
    const finn = mockGate(
      "finn",
      { listings: [], total_estimated: 0, warning: { portal: "finn", reason: "circuit_open", since: "2026-04-30T00:00:00Z" } },
      { isEnabled: false },
    );

    const result = await runSearch(
      { query_type: "buy", portals: ["hjem", "finn"], sort: "newest", limit: 10 },
      [hjem, finn],
    );

    expect(result.listings.length).toBe(1);
    expect(result.warnings).toContainEqual(expect.objectContaining({ portal: "finn", reason: "circuit_open" }));
  });

  it("returns empty result with all warnings when all portals fail", async () => {
    const hjem = mockGate("hjem", { listings: [], total_estimated: 0, warning: { portal: "hjem", reason: "fetch_failed" } });
    const finn = mockGate("finn", { listings: [], total_estimated: 0, warning: { portal: "finn", reason: "circuit_open" } });

    const result = await runSearch(
      { query_type: "buy", portals: ["hjem", "finn"], sort: "newest", limit: 10 },
      [hjem, finn],
    );

    expect(result.listings).toEqual([]);
    expect(result.warnings.length).toBe(2);
    expect(result.truncated).toBe(false);
  });

  it("computes per-portal fetch limit as ceil(limit*1.5/N_enabled)", async () => {
    const hjem = mockGate("hjem", { listings: [], total_estimated: 0 });
    const finn = mockGate("finn", { listings: [], total_estimated: 0 });

    await runSearch(
      { query_type: "buy", portals: ["hjem", "finn"], sort: "newest", limit: 50 },
      [hjem, finn],
    );

    // ceil(50 * 1.5 / 2) = 38
    expect(hjem.searchSafe).toHaveBeenCalledWith(expect.objectContaining({ limit: 38 }));
    expect(finn.searchSafe).toHaveBeenCalledWith(expect.objectContaining({ limit: 38 }));
  });

  it("post-filters listings by property_type when criteria.property_type is set", async () => {
    const a = listingFor({ id: "finn:1", property_type: "enebolig" });
    const b = listingFor({ id: "finn:2", property_type: "tomt" });
    const c = listingFor({ id: "finn:3", property_type: null });  // unknown classification
    const finn = mockGate("finn", { listings: [a, b, c], total_estimated: 3 });
    const result = await runSearch(
      { query_type: "buy", portals: ["finn"], sort: "newest", limit: 10, property_type: ["enebolig"] },
      [finn],
    );
    const ids = result.listings.map((l) => l.id);
    expect(ids).toContain("finn:1");
    expect(ids).not.toContain("finn:2");
    // Null property_type listings pass through — no signal, conservative behavior
    expect(ids).toContain("finn:3");
  });

  it("does NOT filter by property_type when criteria.property_type is empty/undefined", async () => {
    const a = listingFor({ id: "finn:1", property_type: "tomt" });
    const finn = mockGate("finn", { listings: [a], total_estimated: 1 });
    const result = await runSearch(
      { query_type: "buy", portals: ["finn"], sort: "newest", limit: 10 },
      [finn],
    );
    expect(result.listings.map((l) => l.id)).toContain("finn:1");
  });

  it("post-filters listings by bedrooms_min strict (drops bedrooms < min, keeps null)", async () => {
    const a = listingFor({ id: "finn:1", bedrooms: 3 });
    const b = listingFor({ id: "finn:2", bedrooms: 4 });
    const c = listingFor({ id: "finn:3", bedrooms: 5 });
    const d = listingFor({ id: "finn:4", bedrooms: null });
    const finn = mockGate("finn", { listings: [a, b, c, d], total_estimated: 4 });
    const result = await runSearch(
      { query_type: "buy", portals: ["finn"], sort: "newest", limit: 10, bedrooms_min: 4 },
      [finn],
    );
    const ids = result.listings.map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining(["finn:2", "finn:3", "finn:4"]));
    expect(ids).not.toContain("finn:1");
  });

  it("post-filters listings by area_min strict (drops below, keeps null)", async () => {
    const a = listingFor({ id: "finn:1", area_prom: 50 });
    const b = listingFor({ id: "finn:2", area_prom: 90 });
    const c = listingFor({ id: "finn:3", area_prom: null });
    const finn = mockGate("finn", { listings: [a, b, c], total_estimated: 3 });
    const result = await runSearch(
      { query_type: "buy", portals: ["finn"], sort: "newest", limit: 10, area_min: 80 },
      [finn],
    );
    const ids = result.listings.map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining(["finn:2", "finn:3"]));
    expect(ids).not.toContain("finn:1");
  });

  it("post-filters listings by kommune_exclude (case-insensitive)", async () => {
    const a = listingFor({ id: "finn:1", kommune: "Asker" });
    const b = listingFor({ id: "finn:2", kommune: "Lillestrøm" });
    const c = listingFor({ id: "finn:3", kommune: "BÆRUM" });
    const d = listingFor({ id: "finn:4", kommune: "Oslo" });
    const finn = mockGate("finn", { listings: [a, b, c, d], total_estimated: 4 });

    const result = await runSearch(
      {
        query_type: "buy", portals: ["finn"], sort: "newest", limit: 10,
        kommune_exclude: ["asker", "bærum"],
      },
      [finn],
    );

    const ids = result.listings.map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining(["finn:2", "finn:4"]));
    expect(ids).not.toContain("finn:1");
    expect(ids).not.toContain("finn:3");
  });

  it("kommune_exclude does not drop listings with null kommune", async () => {
    const a = listingFor({ id: "finn:1", kommune: null });
    const finn = mockGate("finn", { listings: [a], total_estimated: 1 });

    const result = await runSearch(
      {
        query_type: "buy", portals: ["finn"], sort: "newest", limit: 10,
        kommune_exclude: ["asker"],
      },
      [finn],
    );
    expect(result.listings.map((l) => l.id)).toEqual(["finn:1"]);
  });

  it("uses a higher per-portal fetch limit when only one portal is enabled", async () => {
    const hjem = mockGate("hjem", { listings: [], total_estimated: 0 });
    const finn = mockGate("finn", { listings: [], total_estimated: 0 }, { isEnabled: false });

    await runSearch(
      { query_type: "buy", portals: ["hjem", "finn"], sort: "newest", limit: 50 },
      [hjem, finn],
    );

    // ceil(50 * 1.5 / 1) = 75 (only hjem is enabled)
    expect(hjem.searchSafe).toHaveBeenCalledWith(expect.objectContaining({ limit: 75 }));
  });
});
