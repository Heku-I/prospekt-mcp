import { describe, it, expect } from "vitest";
import { riskAdviser } from "../../../src/domain/advisers/risk-adviser.js";
import type { ListingContext, AdviserOptions } from "../../../src/domain/advisers/types.js";
import type { Profile } from "../../../src/domain/profile.js";
import type { SalgsoppgaveFindings } from "../../../src/domain/types.js";

const baseProfile: Profile = {
  name: "t", created_at: "x", query_type: "buy", diligence_strictness: "for_below_market",
};

const baseListing = {
  id: "finn:1", portal: "finn", url: "u", title: "t",
  price: 5_000_000, totalpris: 5_500_000, fellesgjeld: 200_000, felleskostnad: 3_500,
  area_prom: 60, bedrooms: 2, byggeår: 1990, coordinates: { lat: 59.92, lng: 10.7 },
  address: "Test gate 1", postnr: "0268",
} as any;

function ctx(over: Partial<ListingContext> = {}): ListingContext {
  return { listing: baseListing, tags: [], market: null, renovation: null, findings: null, ...over };
}

const opts: AdviserOptions = { diligenceStrictness: "for_below_market" };

const cleanFindings: SalgsoppgaveFindings = {
  reviewed_at: "x", reviewed_by: "agent",
  tilstandsrapport: { has_tg3: false, tg2_count: 0, affected_areas: [], estimated_remediation_nok: 0, summary: "" },
  fellesgjeld: null, encumbrances: [], energimerke: null, special_clauses: [], red_flags: [], notes: null,
};

describe("risk adviser", () => {
  it("pristine listing without findings is moderate (unknown ≠ clean)", () => {
    const r = riskAdviser.evaluate(ctx(), baseProfile, opts);
    expect(r.score).toBeGreaterThan(0.4);
    expect(r.score).toBeLessThan(0.85);
  });

  it("TG3 in findings drops score sharply", () => {
    const tg3Findings: SalgsoppgaveFindings = {
      ...cleanFindings,
      tilstandsrapport: { has_tg3: true, tg2_count: 0, affected_areas: ["bad"], estimated_remediation_nok: 200_000, summary: "TG3 in bad" },
    };
    const r = riskAdviser.evaluate(ctx({ findings: tg3Findings }), baseProfile, opts);
    expect(r.score).toBeLessThan(0.84);
    expect(r.flags).toContain("tg3_present");
  });

  it("rate_jump_risk:high drops fellesgjeld_trajectory_risk component", () => {
    const findings: SalgsoppgaveFindings = {
      ...cleanFindings,
      fellesgjeld: {
        current: 100_000, monthly_repayment: 500, interest_rate_pct: 5,
        fixed_until: null, upcoming_major_works: [], rate_jump_risk: "high",
      },
    };
    const r = riskAdviser.evaluate(ctx({ findings }), baseProfile, opts);
    const fgComp = r.components.find((c) => c.name === "fellesgjeld_trajectory_risk");
    expect(fgComp?.value).toBeLessThan(0.5);
    expect(r.flags).toContain("rate_jump_high");
  });

  it("below-market without findings flags salgsoppgave_pending_below_market", () => {
    const r = riskAdviser.evaluate(
      ctx({ market: { delta_vs_median_pct: -15, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      baseProfile, opts,
    );
    expect(r.flags).toContain("salgsoppgave_pending_below_market");
  });

  it("at-market with no findings has higher score than below-market without findings", () => {
    const atMarket = riskAdviser.evaluate(
      ctx({ market: { delta_vs_median_pct: 0, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      baseProfile, opts,
    );
    const belowMarket = riskAdviser.evaluate(
      ctx({ market: { delta_vs_median_pct: -15, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      baseProfile, opts,
    );
    expect(atMarket.score).toBeGreaterThan(belowMarket.score);
  });
});
