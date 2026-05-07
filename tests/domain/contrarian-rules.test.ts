import { describe, it, expect } from "vitest";
import { evaluateContrarianRules, _rulesByName, type ContrarianContext } from "../../src/domain/contrarian-rules.js";
import type { ListingContext } from "../../src/domain/advisers/types.js";
import type { Profile } from "../../src/domain/profile.js";

const baseProfile: Profile = {
  name: "t", created_at: "x", query_type: "buy", diligence_strictness: "for_below_market",
  must_have: ["balkong"],
};

function makeListingCtx(over: Partial<ListingContext> & { id?: string; kommune?: string; bedrooms?: number; description?: string } = {}): ListingContext {
  const id = over.id ?? "finn:1";
  const kommune = over.kommune ?? "oslo";
  const bedrooms = over.bedrooms ?? 2;
  const description = over.description ?? "";
  return {
    listing: { id, portal: "finn", url: "u", title: "t", kommune, bedrooms, description } as any,
    tags: [],
    market: null,
    renovation: null,
    findings: null,
    ...over,
  };
}

function makeCtx(over: Partial<ContrarianContext> = {}): ContrarianContext {
  return {
    profile: baseProfile,
    contexts: [],
    rankedByAdviser: { value: [], lifestyle: [], risk: [] },
    paretoFrontier: [],
    ...over,
  };
}

describe("contrarian rules", () => {
  it("filter_bias_kommune fires when top picks share kommune and profile didn't filter by kommune", () => {
    const profileNoKommune: Profile = { ...baseProfile, hard_filters: undefined };
    const ctxs = [
      makeListingCtx({ id: "a", kommune: "frogner" }),
      makeListingCtx({ id: "b", kommune: "frogner" }),
      makeListingCtx({ id: "c", kommune: "frogner" }),
    ];
    const ctx = makeCtx({
      profile: profileNoKommune, contexts: ctxs,
      rankedByAdviser: { value: ["a","b","c"], lifestyle: ["a","b","c"], risk: ["a","b","c"] },
    });
    const result = _rulesByName.filter_bias_kommune.evaluate(ctx);
    expect(result?.rule).toBe("filter_bias_kommune");
    expect(result?.severity).toBe("caution");
  });

  it("filter_bias_kommune does NOT fire when profile DID specify kommune", () => {
    const profileKommune: Profile = { ...baseProfile, hard_filters: { kommune: ["oslo"] } };
    const ctxs = [
      makeListingCtx({ id: "a", kommune: "oslo" }),
      makeListingCtx({ id: "b", kommune: "oslo" }),
      makeListingCtx({ id: "c", kommune: "oslo" }),
    ];
    const ctx = makeCtx({
      profile: profileKommune, contexts: ctxs,
      rankedByAdviser: { value: ["a","b","c"], lifestyle: ["a","b","c"], risk: ["a","b","c"] },
    });
    expect(_rulesByName.filter_bias_kommune.evaluate(ctx)).toBeNull();
  });

  it("price_floor_missing fires when profile has price_max + listings >25% below median", () => {
    const profile: Profile = { ...baseProfile, hard_filters: { price_max: 5_000_000 } };
    const ctx = makeCtx({
      profile,
      contexts: [
        makeListingCtx({ id: "a", market: { delta_vs_median_pct: -30, n_comparables: 50, ref_period: "x", granularity: "kommune" } }),
      ],
    });
    expect(_rulesByName.price_floor_missing.evaluate(ctx)?.severity).toBe("info");
  });

  it("salgsoppgave_unknown_top_value fires when top Value pick has no findings AND below -8%", () => {
    const ctx = makeCtx({
      contexts: [
        makeListingCtx({ id: "a", market: { delta_vs_median_pct: -15, n_comparables: 100, ref_period: "x", granularity: "kommune" } }),
      ],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
    });
    const result = _rulesByName.salgsoppgave_unknown_top_value.evaluate(ctx);
    expect(result?.severity).toBe("block");
  });

  it("salgsoppgave_unknown_top_value does NOT fire when findings are present", () => {
    const findings: any = { reviewed_at: "x", reviewed_by: "agent", tilstandsrapport: null, fellesgjeld: null, encumbrances: [], energimerke: null, special_clauses: [], red_flags: [], notes: null };
    const ctx = makeCtx({
      contexts: [
        makeListingCtx({ id: "a", market: { delta_vs_median_pct: -15, n_comparables: 100, ref_period: "x", granularity: "kommune" }, findings }),
      ],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
    });
    expect(_rulesByName.salgsoppgave_unknown_top_value.evaluate(ctx)).toBeNull();
  });

  it("consensus_suspicious fires when Pareto has 1 entry that all 3 advisers rank #1", () => {
    const ctx = makeCtx({
      contexts: [makeListingCtx({ id: "a" })],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
      paretoFrontier: ["a"],
    });
    expect(_rulesByName.consensus_suspicious.evaluate(ctx)?.severity).toBe("caution");
  });

  it("value_vs_lifestyle_clash fires when top Value is in bottom-third of Lifestyle", () => {
    const ctx = makeCtx({
      contexts: ["a","b","c","d","e","f"].map((id) => makeListingCtx({ id })),
      rankedByAdviser: { value: ["a","b","c"], lifestyle: ["b","c","d","e","f","a"], risk: [] },
    });
    expect(_rulesByName.value_vs_lifestyle_clash.evaluate(ctx)?.severity).toBe("info");
  });

  it("bedroom_house_mismatch fires when bedrooms_min ≤ 2 but ≥ half of listings have ≥4 bedrooms", () => {
    const profile: Profile = { ...baseProfile, hard_filters: { bedrooms_min: 2 } };
    const ctx = makeCtx({
      profile,
      contexts: [
        makeListingCtx({ id: "a", bedrooms: 4 }),
        makeListingCtx({ id: "b", bedrooms: 5 }),
        makeListingCtx({ id: "c", bedrooms: 2 }),
      ],
    });
    expect(_rulesByName.bedroom_house_mismatch.evaluate(ctx)?.severity).toBe("info");
  });

  it("empty_profile fires when no must_have / dealbreakers / byggeår_pref", () => {
    const profile: Profile = { name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never" };
    const ctx = makeCtx({ profile });
    expect(_rulesByName.empty_profile.evaluate(ctx)?.severity).toBe("info");
  });

  it("hot_market fires when every listing is above kommune median", () => {
    const ctx = makeCtx({
      contexts: [
        makeListingCtx({ id: "a", kommune: "oslo", market: { delta_vs_median_pct: 5, n_comparables: 50, ref_period: "x", granularity: "kommune" } }),
        makeListingCtx({ id: "b", kommune: "oslo", market: { delta_vs_median_pct: 12, n_comparables: 50, ref_period: "x", granularity: "kommune" } }),
      ],
    });
    expect(_rulesByName.hot_market.evaluate(ctx)?.severity).toBe("caution");
  });

  it("vague_renovation_top_pick fires when top Value has extensive renovation + sparse description", () => {
    const renovation: any = { level: "extensive", confidence: 0.8, evidence: null };
    const ctx = makeCtx({
      contexts: [
        makeListingCtx({ id: "a", description: "Short.", renovation }),
      ],
      rankedByAdviser: { value: ["a"], lifestyle: [], risk: [] },
    });
    expect(_rulesByName.vague_renovation_top_pick.evaluate(ctx)?.severity).toBe("caution");
  });

  it("intra_kommune_variance fires when a Pareto pick has coarse_market_reference flag from Value adviser", () => {
    const market = { delta_vs_median_pct: -47, n_comparables: 8103, ref_period: "2024", granularity: "kommune" } as const;
    const ctx = makeCtx({
      contexts: [makeListingCtx({ id: "a", kommune: "Oslo", market })],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
      paretoFrontier: ["a"],
    });
    const result = _rulesByName.intra_kommune_variance.evaluate(ctx);
    expect(result?.severity).toBe("caution");
    expect(result?.message).toContain("Oslo");
  });

  it("intra_kommune_variance does NOT fire when n_comparables is small", () => {
    const market = { delta_vs_median_pct: -30, n_comparables: 200, ref_period: "2024", granularity: "kommune" } as const;
    const ctx = makeCtx({
      contexts: [makeListingCtx({ id: "a", kommune: "Slemmestad", market })],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
      paretoFrontier: ["a"],
    });
    expect(_rulesByName.intra_kommune_variance.evaluate(ctx)).toBeNull();
  });

  it("intra_kommune_variance does NOT fire when listing is not a top pick or Pareto", () => {
    const market = { delta_vs_median_pct: -47, n_comparables: 8103, ref_period: "2024", granularity: "kommune" } as const;
    const ctx = makeCtx({
      contexts: [
        makeListingCtx({ id: "a", kommune: "Oslo", market }),
        makeListingCtx({ id: "b", kommune: "Lillestrøm" }),
      ],
      rankedByAdviser: { value: ["b","a"], lifestyle: ["b","a"], risk: ["b","a"] },
      paretoFrontier: ["b"],
    });
    expect(_rulesByName.intra_kommune_variance.evaluate(ctx)).toBeNull();
  });

  it("lifestyle_low_signal fires when ≥half of Pareto picks are scored on compact data", () => {
    // listings with no description and no features → low signal
    const ctxs = [
      makeListingCtx({ id: "a" }),
      makeListingCtx({ id: "b" }),
      makeListingCtx({ id: "c" }),
    ];
    // remove description so listings register as compact
    for (const c of ctxs) delete (c.listing as { description?: string }).description;
    const ctx = makeCtx({
      profile: { ...baseProfile, must_have: ["terrasse", "garasje"] },
      contexts: ctxs,
      paretoFrontier: ["a", "b", "c"],
      rankedByAdviser: { value: ["a","b","c"], lifestyle: ["a","b","c"], risk: ["a","b","c"] },
    });
    const result = _rulesByName.lifestyle_low_signal.evaluate(ctx);
    expect(result?.severity).toBe("caution");
  });

  it("lifestyle_low_signal does NOT fire when must_have list is empty", () => {
    const ctxs = [makeListingCtx({ id: "a" })];
    for (const c of ctxs) delete (c.listing as { description?: string }).description;
    const ctx = makeCtx({
      profile: baseProfile,  // baseProfile has must_have: ["balkong"], replace with empty
      contexts: ctxs,
      paretoFrontier: ["a"],
    });
    ctx.profile = { ...baseProfile, must_have: [] };
    expect(_rulesByName.lifestyle_low_signal.evaluate(ctx)).toBeNull();
  });

  it("suspicious_non_residential fires when a Pareto pick has bedrooms=0 AND area>200", () => {
    const ctxs = [makeListingCtx({ id: "a" })];
    (ctxs[0]!.listing as { bedrooms?: number; area_prom?: number; kommune?: string }).bedrooms = 0;
    (ctxs[0]!.listing as { area_prom?: number }).area_prom = 700;
    const ctx = makeCtx({
      contexts: ctxs,
      paretoFrontier: ["a"],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
    });
    const result = _rulesByName.suspicious_non_residential.evaluate(ctx);
    expect(result?.severity).toBe("caution");
  });

  it("suspicious_non_residential fires when description contains næring/forretning", () => {
    const ctxs = [makeListingCtx({ id: "a", description: "Kombinasjonsbygg med butikk i 1.etg og leilighet i 2.etg" })];
    (ctxs[0]!.listing as { bedrooms?: number; area_prom?: number }).bedrooms = 4;
    (ctxs[0]!.listing as { area_prom?: number }).area_prom = 200;
    const ctx = makeCtx({
      contexts: ctxs,
      paretoFrontier: ["a"],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
    });
    const result = _rulesByName.suspicious_non_residential.evaluate(ctx);
    expect(result?.severity).toBe("caution");
  });

  it("suspicious_non_residential does NOT fire on a normal residential listing", () => {
    const ctxs = [makeListingCtx({ id: "a" })];
    (ctxs[0]!.listing as { bedrooms?: number; area_prom?: number }).bedrooms = 4;
    (ctxs[0]!.listing as { area_prom?: number }).area_prom = 150;
    const ctx = makeCtx({
      contexts: ctxs,
      paretoFrontier: ["a"],
      rankedByAdviser: { value: ["a"], lifestyle: ["a"], risk: ["a"] },
    });
    expect(_rulesByName.suspicious_non_residential.evaluate(ctx)).toBeNull();
  });

  it("evaluateContrarianRules returns all triggered rules", () => {
    const profile: Profile = { name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never" };
    const ctx = makeCtx({ profile });
    // empty_profile should fire
    const challenges = evaluateContrarianRules(ctx);
    expect(challenges.length).toBeGreaterThan(0);
    expect(challenges.some((c) => c.rule === "empty_profile")).toBe(true);
  });
});
