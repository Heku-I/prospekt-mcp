import { describe, it, expect } from "vitest";
import { recordSalgsoppgaveFindingsTool } from "../../src/tools/record-salgsoppgave-findings.js";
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

function makeCtx(): { ctx: ToolContext; findings: ReturnType<typeof createFindingsStore> } {
  const findings = createFindingsStore();
  return {
    findings,
    ctx: {
      logger: createLogger(), gates: [],
      market, transit, renovation, findings,
      kommuneResolver: () => null,
    },
  };
}

const validFindings = {
  reviewed_at: "2026-05-06T12:00:00Z",
  reviewed_by: "agent" as const,
  tilstandsrapport: {
    has_tg3: false, tg2_count: 1, affected_areas: ["bad"],
    estimated_remediation_nok: 50000, summary: "minor wear",
  },
  fellesgjeld: null,
  encumbrances: [],
  energimerke: { rating: "C" as const, year: 2020 },
  special_clauses: [],
  red_flags: [],
  notes: null,
};

describe("record_salgsoppgave_findings tool", () => {
  it("records and returns acknowledged + recorded_at", async () => {
    const { ctx, findings } = makeCtx();
    const result = await recordSalgsoppgaveFindingsTool.handler(
      { listing_id: "finn:1", findings: validFindings },
      ctx,
    );
    expect(result.acknowledged).toBe(true);
    expect(result.listing_id).toBe("finn:1");
    expect(result.recorded_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(findings.get("finn:1")).toEqual(validFindings);
  });

  it("rejects empty listing_id via zod", () => {
    const parsed = recordSalgsoppgaveFindingsTool.inputSchema.safeParse({
      listing_id: "", findings: validFindings,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects malformed findings (missing required field)", () => {
    const malformed = { ...validFindings, reviewed_by: undefined };
    const parsed = recordSalgsoppgaveFindingsTool.inputSchema.safeParse({
      listing_id: "x", findings: malformed,
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts null tilstandsrapport / fellesgjeld / energimerke / notes", async () => {
    const { ctx } = makeCtx();
    const minimalFindings = {
      reviewed_at: "2026-05-06T12:00:00Z", reviewed_by: "user" as const,
      tilstandsrapport: null, fellesgjeld: null, encumbrances: [],
      energimerke: null, special_clauses: [], red_flags: [], notes: null,
    };
    const result = await recordSalgsoppgaveFindingsTool.handler(
      { listing_id: "x:1", findings: minimalFindings },
      ctx,
    );
    expect(result.acknowledged).toBe(true);
  });

  it("overwrites existing findings on second call with same listing_id", async () => {
    const { ctx, findings } = makeCtx();
    await recordSalgsoppgaveFindingsTool.handler(
      { listing_id: "x:1", findings: validFindings },
      ctx,
    );
    await recordSalgsoppgaveFindingsTool.handler(
      { listing_id: "x:1", findings: { ...validFindings, notes: "updated" } },
      ctx,
    );
    expect(findings.get("x:1")?.notes).toBe("updated");
  });

  it("rejects invalid energimerke rating", () => {
    const bad = { ...validFindings, energimerke: { rating: "Z", year: 2020 } as any };
    const parsed = recordSalgsoppgaveFindingsTool.inputSchema.safeParse({
      listing_id: "x", findings: bad,
    });
    expect(parsed.success).toBe(false);
  });
});
