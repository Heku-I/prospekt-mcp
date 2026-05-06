/**
 * Live integration test against real Finn.no.
 *
 * Excluded from default `npm test` via vitest.config.ts. Run before each
 * release with:
 *
 *   npm run test:live
 *
 * Hits Finn.no's actual servers — keep this minimal and use the project rate
 * limit. Designed to catch endpoint shape drift, not cover every edge case.
 *
 * If this test fails, do NOT paper over it — re-run the Task 2 research
 * (open Finn in a browser, watch the Network tab, find the search XHR) and
 * update the parser AND fixtures together.
 */
import { describe, expect, it } from "vitest";
import { createFinnAdapter } from "../../src/portals/finn.js";

describe("Finn live search", () => {
  it("returns at least one Oslo listing with required fields", async () => {
    const adapter = createFinnAdapter({});
    const result = await adapter.search({
      query_type: "buy",
      portals: ["finn"],
      location: { kommune: ["Oslo"] },
      sort: "newest",
      limit: 5,
    });

    expect(result.listings.length).toBeGreaterThan(0);
    const first = result.listings[0]!;
    expect(first.portal).toBe("finn");
    expect(first.id).toMatch(/^finn:/);
    expect(first.url).toMatch(/finn\.no/);
    expect(first.title.length).toBeGreaterThan(0);
    // Drift detector: any general Oslo search must surface > 0 total matches.
    // If this asserts 0, Finn renamed `metadata.result_size.match_count` and
    // our parser is silently flooring to 0.
    expect(result.total_estimated).toBeGreaterThan(0);
    // Coordinates should be present on real Finn data (load-bearing for dedup)
    expect(first.coordinates).not.toBeNull();
    expect(first.coordinates!.lat).toBeGreaterThan(59);
    expect(first.coordinates!.lat).toBeLessThan(61);
  }, 30_000);

  it("healthCheck returns ok=true", async () => {
    const adapter = createFinnAdapter({});
    const result = await adapter.healthCheck();
    expect(result.ok).toBe(true);
  }, 15_000);

  it("filters by property_type=leilighet correctly", async () => {
    const adapter = createFinnAdapter({});
    const result = await adapter.search({
      query_type: "buy",
      portals: ["finn"],
      location: { kommune: ["Oslo"] },
      property_type: ["leilighet"],
      sort: "newest",
      limit: 5,
    });

    expect(result.listings.length).toBeGreaterThan(0);
    // All returned listings should be leilighet (or have a slash-separated
    // multi-type description that includes leilighet — Finn occasionally
    // returns these)
    for (const l of result.listings) {
      expect(l.property_type === "leilighet" || l.property_type === null).toBe(true);
    }
  }, 30_000);
});
