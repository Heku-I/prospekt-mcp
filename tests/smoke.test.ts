import { describe, it, expect, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { searchListingsTool } from "../src/tools/search-listings.js";
import { createHjemAdapter } from "../src/portals/hjem.js";
import { createPortalHealthGate } from "../src/portals/health-gate.js";
import { createLogger } from "../src/infra/logger.js";
import { loadMarketReference } from "../src/domain/market-reference.js";
import { loadTransitStations } from "../src/domain/transit.js";
import { loadRenovationPatterns } from "../src/domain/renovation-classifier.js";
import { createFindingsStore } from "../src/domain/findings-store.js";
import marketSample from "./fixtures/ssb-prices-sample.json" with { type: "json" };
import transitSample from "./fixtures/transit-stations-sample.json" with { type: "json" };
import patternsSample from "./fixtures/renovation-patterns-sample.json" with { type: "json" };

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "fixtures");

describe("smoke: full search_listings tool path against Hjem fixture", () => {
  it("returns shaped, sorted, truncated results from a single search call", async () => {
    const sampleHtml = await readFile(join(fixturesDir, "hjem-search-sample.html"), "utf8");
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("<html></html>", { status: 200 })) // health check
      .mockResolvedValue(new Response(sampleHtml, { status: 200, headers: { "content-type": "text/html" } }));

    const adapter = createHjemAdapter({ fetch, baseUrl: "https://www.hjem.no", rateLimitMinIntervalMs: 0 });
    const gate = await createPortalHealthGate(adapter, { trip: "one_shot" });
    const logger = createLogger({ stream: { write: () => {} } });
    const market = loadMarketReference(marketSample);
    const transit = loadTransitStations(transitSample);
    const renovation = loadRenovationPatterns(patternsSample);
    const findings = createFindingsStore();
    const kommuneResolver = () => null;

    const result = await searchListingsTool.handler(
      { query_type: "buy", portals: ["hjem"], sort: "newest", limit: 10, response_mode: "compact" },
      { logger, gates: [gate], market, transit, renovation, findings, kommuneResolver },
    );

    expect(result.listings).toHaveLength(2);
    const [first] = result.listings as Record<string, unknown>[];
    expect(first?.["id"]).toBe("hjem:def-456"); // newer of the two by datePosted
    expect(first?.["price"]).toBe(12950000);
    expect(first?.["address"]).toBe("Mockgate 5");
    expect(result.per_portal_counts).toEqual({ hjem: 2 });
    expect(result.warnings).toEqual([]);
  });
});
