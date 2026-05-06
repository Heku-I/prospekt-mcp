import { describe, it, expect, vi } from "vitest";
import { searchListingsTool } from "../../src/tools/search-listings.js";
import type { PortalGate } from "../../src/portals/types.js";
import type { ListingSummary } from "../../src/domain/types.js";
import { createLogger } from "../../src/infra/logger.js";
import { loadMarketReference } from "../../src/domain/market-reference.js";
import { loadTransitStations } from "../../src/domain/transit.js";
import { loadRenovationPatterns } from "../../src/domain/renovation-classifier.js";
import { createFindingsStore } from "../../src/domain/findings-store.js";
import marketSample from "../fixtures/ssb-prices-sample.json" with { type: "json" };
import transitSample from "../fixtures/transit-stations-sample.json" with { type: "json" };
import patternsSample from "../fixtures/renovation-patterns-sample.json" with { type: "json" };

function listing(id: string, price: number): ListingSummary {
  return {
    id, portal: "hjem", url: "https://x", title: id,
    address: "Adresse 1", postnr: "0271", kommune: "Oslo",
    coordinates: null, price, totalpris: null, fellesgjeld: null, felleskostnad: null,
    area_prom: null, area_bra: null, bedrooms: null,
    property_type: null, ownership_type: null, byggeår: null,
    primary_image: null, visning_next: null, posted_at: "2026-05-01T08:00:00Z",
    also_listed_on: [],
  };
}

function fakeGate(): PortalGate {
  return {
    name: "hjem",
    isEnabled: () => true,
    searchSafe: vi.fn().mockResolvedValue({
      listings: [listing("hjem:a", 5_000_000), listing("hjem:b", 7_000_000)],
      total_estimated: 2,
    }),
    getDetailsSafe: async () => ({}),
  };
}

describe("searchListingsTool", () => {
  const noopLogger = createLogger({ stream: { write: () => {} } });
  const market = loadMarketReference(marketSample);
  const transit = loadTransitStations(transitSample);
  const renovation = loadRenovationPatterns(patternsSample);
  const findings = createFindingsStore();
  const kommuneResolver = () => null;

  it("validates input via zod and rejects bad shapes", async () => {
    const result = searchListingsTool.inputSchema.safeParse({ query_type: "buy" });
    expect(result.success).toBe(true); // portals/sort/limit have defaults
    const bad = searchListingsTool.inputSchema.safeParse({ query_type: "borrow" });
    expect(bad.success).toBe(false);
  });

  it("executes a search and returns shaped listings", async () => {
    const out = await searchListingsTool.handler(
      { query_type: "buy", portals: ["hjem", "finn", "tass"], sort: "newest", limit: 20, response_mode: "compact" },
      { logger: noopLogger, gates: [fakeGate()], market, transit, renovation, findings, kommuneResolver },
    );
    expect(out.listings).toHaveLength(2);
    // Null fields are omitted in shaped output:
    expect((out.listings[0] as Record<string, unknown>)["coordinates"]).toBeUndefined();
    // Required fields are present:
    expect((out.listings[0] as Record<string, unknown>)["id"]).toBe("hjem:a");
    expect(out.per_portal_counts).toEqual({ hjem: 2 });
    expect(out.warnings).toEqual([]);
  });
});
