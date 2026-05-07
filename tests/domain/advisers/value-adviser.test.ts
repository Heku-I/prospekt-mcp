import { describe, it, expect } from "vitest";
import { valueAdviser } from "../../../src/domain/advisers/value-adviser.js";
import type { ListingContext, AdviserOptions } from "../../../src/domain/advisers/types.js";
import type { Profile } from "../../../src/domain/profile.js";

const baseProfile: Profile = {
  name: "t", created_at: "2026-05-06T00:00:00Z", query_type: "buy", diligence_strictness: "for_below_market",
};

const baseListing = {
  id: "finn:1", portal: "finn", url: "u", title: "t",
  price: 5_000_000, totalpris: 5_500_000, fellesgjeld: 200_000, felleskostnad: 3_500,
  area_prom: 60, byggeår: 1990, coordinates: null,
} as any;

function makeCtx(over: Partial<ListingContext> = {}): ListingContext {
  return { listing: baseListing, tags: [], market: null, renovation: null, findings: null, ...over };
}

const baseOpts: AdviserOptions = { diligenceStrictness: "for_below_market" };

describe("value adviser", () => {
  it("scores at-market neutrally", () => {
    const r = valueAdviser.evaluate(
      makeCtx({ market: { delta_vs_median_pct: 0, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      baseProfile, baseOpts,
    );
    expect(r.score).toBeGreaterThan(0.4);
    expect(r.score).toBeLessThan(0.65);
  });

  it("rewards 15% below-market WITH findings", () => {
    const r = valueAdviser.evaluate(
      makeCtx({
        market: { delta_vs_median_pct: -15, n_comparables: 100, ref_period: "x", granularity: "kommune" },
        findings: {
          reviewed_at: "2026-05-06T00:00:00Z", reviewed_by: "agent",
          tilstandsrapport: { has_tg3: false, tg2_count: 0, affected_areas: [], estimated_remediation_nok: 0, summary: "" },
          fellesgjeld: null, encumbrances: [], energimerke: null, special_clauses: [], red_flags: [], notes: null,
        },
      }),
      baseProfile, baseOpts,
    );
    expect(r.score).toBeGreaterThan(0.7);
    expect(r.flags).toContain("below_market");
  });

  it("CAPS score at 0.5 when below-market AND no findings (diligence gate)", () => {
    const r = valueAdviser.evaluate(
      makeCtx({ market: { delta_vs_median_pct: -15, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      baseProfile, baseOpts,
    );
    expect(r.score).toBeLessThanOrEqual(0.5);
    expect(r.concerns.some((c) => c.includes("salgsoppgave_not_reviewed"))).toBe(true);
    expect(r.flags).toContain("deal_claim_blocked");
  });

  it("penalizes high fellesgjeld_ratio", () => {
    const heavy = { ...baseListing, fellesgjeld: 2_000_000, totalpris: 5_500_000 };
    const r = valueAdviser.evaluate(
      makeCtx({ listing: heavy, market: { delta_vs_median_pct: 0, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      baseProfile, baseOpts,
    );
    const fellesComp = r.components.find((c) => c.name === "fellesgjeld_burden");
    expect(fellesComp?.value).toBeLessThan(0.3);
  });

  it("low confidence when market ref missing", () => {
    const r = valueAdviser.evaluate(makeCtx({ market: null }), baseProfile, baseOpts);
    expect(r.confidence).toBeLessThanOrEqual(0.4);
  });

  it("flags coarse_market_reference when granularity=kommune AND n_comparables ≥1000 AND |delta|>15%", () => {
    const r = valueAdviser.evaluate(
      makeCtx({ market: { delta_vs_median_pct: -47, n_comparables: 8103, ref_period: "2024", granularity: "kommune" } }),
      baseProfile, baseOpts,
    );
    expect(r.flags).toContain("coarse_market_reference");
  });

  it("does NOT flag coarse_market_reference for small kommunes", () => {
    const r = valueAdviser.evaluate(
      makeCtx({ market: { delta_vs_median_pct: -47, n_comparables: 200, ref_period: "2024", granularity: "kommune" } }),
      baseProfile, baseOpts,
    );
    expect(r.flags).not.toContain("coarse_market_reference");
  });

  it("does NOT flag coarse_market_reference when delta is small", () => {
    const r = valueAdviser.evaluate(
      makeCtx({ market: { delta_vs_median_pct: -5, n_comparables: 8103, ref_period: "2024", granularity: "kommune" } }),
      baseProfile, baseOpts,
    );
    expect(r.flags).not.toContain("coarse_market_reference");
  });

  it("does NOT flag coarse_market_reference when granularity is fylke", () => {
    const r = valueAdviser.evaluate(
      makeCtx({ market: { delta_vs_median_pct: -47, n_comparables: 8103, ref_period: "2024", granularity: "fylke" } }),
      baseProfile, baseOpts,
    );
    expect(r.flags).not.toContain("coarse_market_reference");
  });
});
