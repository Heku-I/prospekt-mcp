import { describe, it, expect } from "vitest";
import { scoreListingsTool } from "../../src/tools/score-listings.js";
import { loadMarketReference } from "../../src/domain/market-reference.js";
import { loadTransitStations } from "../../src/domain/transit.js";
import { loadRenovationPatterns } from "../../src/domain/renovation-classifier.js";
import { createFindingsStore } from "../../src/domain/findings-store.js";
import { createLogger } from "../../src/infra/logger.js";
import type { ToolContext } from "../../src/tools/types.js";
import marketSample from "../fixtures/ssb-prices-sample.json" with { type: "json" };
import transitSample from "../fixtures/transit-stations-sample.json" with { type: "json" };
import patternsSample from "../fixtures/renovation-patterns-sample.json" with { type: "json" };

const market = loadMarketReference(marketSample);
const transit = loadTransitStations(transitSample);
const renovation = loadRenovationPatterns(patternsSample);
const kommuneResolver = (name: string | null | undefined) => {
  if (!name) return null;
  if (name.toLowerCase() === "oslo") return { kommuneCode: "0301", fylkeCode: "03" };
  return null;
};

function makeCtx(): ToolContext {
  return {
    logger: createLogger(),
    gates: [],
    market, transit, renovation,
    findings: createFindingsStore(),
    kommuneResolver,
  };
}

const baseInput = {
  listings: [{
    id: "finn:1", portal: "finn" as const, url: "u", title: "Test",
    price: 5_000_000, totalpris: 5_500_000, fellesgjeld: 200_000, felleskostnad: 3_500,
    area_prom: 60, bedrooms: 2, byggeår: 2000, coordinates: null,
    kommune: "oslo", postnr: "0268", property_type: "leilighet",
  }],
  profile: {
    name: "t", created_at: "2026-05-06T00:00:00Z", query_type: "buy" as const,
    diligence_strictness: "never" as const,
    must_have: ["balkong"] as any,
  },
};

describe("score_listings tool", () => {
  it("validates input and returns ScoringResult shape", async () => {
    const result = await scoreListingsTool.handler(baseInput, makeCtx());
    expect(result.per_adviser.value.ranked).toHaveLength(1);
    expect(Array.isArray(result.contrarian.challenges)).toBe(true);
    expect(Array.isArray(result.pareto_frontier)).toBe(true);
  });

  it("rejects empty listings array via zod", () => {
    const parsed = scoreListingsTool.inputSchema.safeParse({ ...baseInput, listings: [] });
    expect(parsed.success).toBe(false);
  });

  it("throws when enable: ['contrarian'] only (no ranking adviser)", async () => {
    const input = { ...baseInput, options: { enable: ["contrarian" as const] } };
    await expect(scoreListingsTool.handler(input, makeCtx())).rejects.toThrow(/ranking adviser/i);
  });

  it("accepts enable: ['value']", async () => {
    const input = { ...baseInput, options: { enable: ["value" as const] } };
    const result = await scoreListingsTool.handler(input, makeCtx());
    expect(result.per_adviser.value.ranked).toHaveLength(1);
  });

  it("explain=false produces null reasons", async () => {
    const input = { ...baseInput, options: { explain: false } };
    const result = await scoreListingsTool.handler(input, makeCtx());
    expect(result.per_adviser.value.ranked[0].reasons).toBeNull();
  });

  it("diligence_strictness option overrides Profile.diligence_strictness", async () => {
    const profileFor = { ...baseInput.profile, diligence_strictness: "never" as const };
    // Listing 15% below market; with diligence "for_below_market" and no findings, value should cap at 0.5
    const listing = { ...baseInput.listings[0], price: 4_250_000 };
    // delta = (price/area) vs median 89500 → (70833 - 89500)/89500 = -20.85% — well below -8%
    const input = {
      listings: [listing],
      profile: profileFor,
      options: { diligence_strictness: "for_below_market" as const },
    };
    const result = await scoreListingsTool.handler(input, makeCtx());
    const valueRank = result.per_adviser.value.ranked[0];
    expect(valueRank.score).toBeLessThanOrEqual(0.5);
    expect(valueRank.flags).toContain("deal_claim_blocked");
  });
});
