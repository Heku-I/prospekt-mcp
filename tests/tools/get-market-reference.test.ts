import { describe, it, expect } from "vitest";
import { getMarketReferenceTool } from "../../src/tools/get-market-reference.js";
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

describe("get_market_reference tool", () => {
  it("returns found=true for known kommune+leilighet", async () => {
    const result = await getMarketReferenceTool.handler(
      { kommune: "oslo", property_type: "leilighet" },
      makeCtx(),
    );
    expect(result.found).toBe(true);
    expect(result.ref?.median_price_per_m2).toBe(89500);
    expect(result.ref?.granularity).toBe("kommune");
  });

  it("falls back to fylke when kommune-specific data unavailable", async () => {
    const result = await getMarketReferenceTool.handler(
      { kommune: "oslo", property_type: "enebolig" },
      makeCtx(),
    );
    expect(result.found).toBe(true);
    expect(result.ref?.granularity).toBe("fylke");
    expect(result.notes).toMatch(/fylke/i);
  });

  it("found=false for unknown kommune", async () => {
    const result = await getMarketReferenceTool.handler(
      { kommune: "atlantis", property_type: "leilighet" },
      makeCtx(),
    );
    expect(result.found).toBe(false);
    expect(result.ref).toBeNull();
    expect(result.notes).toMatch(/unknown kommune/i);
  });

  it("found=false when property_type omitted", async () => {
    const result = await getMarketReferenceTool.handler(
      { kommune: "oslo" },
      makeCtx(),
    );
    expect(result.found).toBe(false);
    expect(result.notes).toMatch(/property_type/i);
  });

  it("found=false when kommune omitted", async () => {
    const result = await getMarketReferenceTool.handler(
      { property_type: "leilighet" },
      makeCtx(),
    );
    expect(result.found).toBe(false);
    expect(result.notes).toMatch(/kommune/i);
  });

  it("ref_id includes version + kommune code + property type", async () => {
    const result = await getMarketReferenceTool.handler(
      { kommune: "oslo", property_type: "leilighet" },
      makeCtx(),
    );
    expect(result.ref?.ref_id).toContain("0301");
    expect(result.ref?.ref_id).toContain("leilighet");
  });
});
