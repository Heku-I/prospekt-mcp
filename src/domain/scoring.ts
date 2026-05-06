import type { ListingSummary, ListingDetails, MarketPosition } from "./types.js";
import type { Profile } from "./profile.js";
import { extractTags } from "./tag-extraction.js";
import { type MarketReference, lookupMarketReference } from "./market-reference.js";
import { type TransitData } from "./transit.js";
import { type RenovationPatterns, classifyRenovation } from "./renovation-classifier.js";
import { type FindingsStore } from "./findings-store.js";
import { valueAdviser } from "./advisers/value-adviser.js";
import { lifestyleAdviser } from "./advisers/lifestyle-adviser.js";
import { riskAdviser } from "./advisers/risk-adviser.js";
import type { Adviser, AdviserComponent, AdviserResult, ListingContext, AdviserOptions } from "./advisers/types.js";
import { evaluateContrarianRules, type Challenge } from "./contrarian-rules.js";

export type AdviserId = "value" | "lifestyle" | "risk";

export type AdviserEnableId = AdviserId | "contrarian";

export type AdviserRank = {
  id: string;
  rank: number;
  score: number;
  confidence: number;
  components: AdviserComponent[];
  reasons: string[] | null;
  concerns: string[] | null;
  flags: string[];
};

export type AdviserView = {
  philosophy: string;
  ranked: AdviserRank[];
};

export type Disagreement = {
  listing_id: string;
  spread: number;
  views: { adviser: AdviserId; rank: number; score: number }[];
};

export type ScoringOptions = {
  explain?: boolean;
  weights?: Partial<Record<AdviserId, Record<string, number>>>;
  enable?: AdviserEnableId[];
  diligence_strictness?: Profile["diligence_strictness"];
  disagreements_limit?: number;
};

export type ScoringInput = {
  listings: (ListingSummary | ListingDetails)[];
  profile: Profile;
  reference: {
    market: MarketReference;
    transit: TransitData;
    renovation: RenovationPatterns;
    kommuneResolver: (name: string | null | undefined) => { kommuneCode?: string; fylkeCode?: string } | null;
  };
  findings: FindingsStore;
  options?: ScoringOptions;
};

export type ScoringResult = {
  per_adviser: { value: AdviserView; lifestyle: AdviserView; risk: AdviserView };
  contrarian: { challenges: Challenge[] };
  pareto_frontier: string[];
  disagreements: Disagreement[];
  consensus: { top_picks: string[]; bottom_picks: string[] };
  used_market_refs: { kommune: string; property_type: string; period: string; n_ref: number }[];
  diligence_applied: { listing_id: string; recorded_at: string }[];
  warnings: string[];
};

const ADVISER_REGISTRY: Record<AdviserId, Adviser> = {
  value: valueAdviser,
  lifestyle: lifestyleAdviser,
  risk: riskAdviser,
};

const ALL_ADVISERS: AdviserId[] = ["value", "lifestyle", "risk"];

function buildListingContext(
  listing: ListingSummary | ListingDetails,
  ref: ScoringInput["reference"],
  findings: FindingsStore,
): { ctx: ListingContext; usedRef?: { kommune: string; property_type: string; period: string; n_ref: number } } {
  const tags = extractTags(listing, ref.transit);

  // Market position lookup
  let market: MarketPosition | null = null;
  let usedRef: { kommune: string; property_type: string; period: string; n_ref: number } | undefined;
  const propertyType = listing.property_type;
  if (propertyType) {
    const codes = ref.kommuneResolver(listing.kommune);
    if (codes && (codes.kommuneCode || codes.fylkeCode)) {
      const lookupQ: Parameters<typeof lookupMarketReference>[1] = { propertyType: propertyType as any };
      if (codes.kommuneCode) lookupQ.kommuneCode = codes.kommuneCode;
      if (codes.fylkeCode) lookupQ.fylkeCode = codes.fylkeCode;
      const result = lookupMarketReference(ref.market, lookupQ);
      if (result.found && result.ref) {
        const ppm = listing.price && listing.area_prom
          ? listing.price / listing.area_prom
          : null;
        if (ppm !== null) {
          const median = result.ref.median_price_per_m2;
          const delta = ((ppm - median) / median) * 100;
          market = {
            delta_vs_median_pct: delta,
            n_comparables: result.ref.n_observations,
            ref_period: ref.market.source.period,
            granularity: result.ref.granularity,
          };
          usedRef = {
            kommune: result.ref.kommune_name ?? result.ref.fylke_name ?? "unknown",
            property_type: result.ref.property_type,
            period: ref.market.source.period,
            n_ref: result.ref.n_observations,
          };
        }
      }
    }
  }

  // Renovation classification
  const description = "description" in listing && listing.description ? listing.description : "";
  const byggeår = listing.byggeår ?? null;
  const renovation = classifyRenovation({ description, byggeår }, ref.renovation, market);

  // Findings lookup
  const f = findings.get(listing.id);

  const out: { ctx: ListingContext; usedRef?: { kommune: string; property_type: string; period: string; n_ref: number } } = {
    ctx: { listing, tags, market, renovation, findings: f },
  };
  if (usedRef !== undefined) out.usedRef = usedRef;
  return out;
}

function computeParetoFrontier(
  listings: ListingContext[],
  scores: Record<string, Record<AdviserId, AdviserResult>>,
  enabledAdvisers: AdviserId[],
): string[] {
  if (enabledAdvisers.length === 0) return [];
  const ids = listings.map((l) => l.listing.id);
  const dominated = new Set<string>();
  for (const a of ids) {
    for (const b of ids) {
      if (a === b) continue;
      let allGteOrEq = true;
      let oneStrict = false;
      for (const adviser of enabledAdvisers) {
        const sa = scores[a]?.[adviser]?.score ?? 0;
        const sb = scores[b]?.[adviser]?.score ?? 0;
        if (sb < sa) { allGteOrEq = false; break; }
        if (sb > sa) oneStrict = true;
      }
      if (allGteOrEq && oneStrict) dominated.add(a);
    }
  }
  return ids.filter((id) => !dominated.has(id));
}

function computeDisagreements(
  scores: Record<string, Record<AdviserId, AdviserResult>>,
  listingIds: string[],
  enabledAdvisers: AdviserId[],
  ranked: Record<AdviserId, string[]>,
  limit: number,
): Disagreement[] {
  if (enabledAdvisers.length < 2) return [];
  const items: Disagreement[] = [];
  for (const id of listingIds) {
    const adviserScores = enabledAdvisers.map((a) => scores[id]?.[a]?.score ?? 0);
    const max = Math.max(...adviserScores);
    const min = Math.min(...adviserScores);
    const spread = max - min;
    items.push({
      listing_id: id,
      spread,
      views: enabledAdvisers.map((a) => ({
        adviser: a,
        rank: ranked[a].indexOf(id) + 1,
        score: scores[id]?.[a]?.score ?? 0,
      })),
    });
  }
  items.sort((a, b) => b.spread - a.spread);
  return items.slice(0, limit);
}

function computeConsensus(ranked: Record<AdviserId, string[]>, enabledAdvisers: AdviserId[]): { top_picks: string[]; bottom_picks: string[] } {
  if (enabledAdvisers.length < 2) return { top_picks: [], bottom_picks: [] };
  const topCount = new Map<string, number>();
  const bottomCount = new Map<string, number>();
  for (const a of enabledAdvisers) {
    const r = ranked[a];
    for (const id of r.slice(0, 3)) topCount.set(id, (topCount.get(id) ?? 0) + 1);
    for (const id of r.slice(-3)) bottomCount.set(id, (bottomCount.get(id) ?? 0) + 1);
  }
  const min = 2; // ≥2 advisers must agree
  const top_picks = [...topCount.entries()].filter(([, c]) => c >= min).map(([id]) => id);
  const bottom_picks = [...bottomCount.entries()].filter(([, c]) => c >= min).map(([id]) => id);
  return { top_picks, bottom_picks };
}

export function runScoring(input: ScoringInput): ScoringResult {
  const opts = input.options ?? {};
  const enabledAdvisers: AdviserId[] = opts.enable && opts.enable.length > 0
    ? opts.enable.filter((a): a is AdviserId => a === "value" || a === "lifestyle" || a === "risk")
    : ALL_ADVISERS;

  const warnings: string[] = [];
  const usedRefs = new Map<string, { kommune: string; property_type: string; period: string; n_ref: number }>();
  const contexts: ListingContext[] = [];
  for (const listing of input.listings) {
    const { ctx, usedRef } = buildListingContext(listing, input.reference, input.findings);
    contexts.push(ctx);
    if (usedRef) {
      const key = `${usedRef.kommune}:${usedRef.property_type}:${usedRef.period}`;
      if (!usedRefs.has(key)) usedRefs.set(key, usedRef);
    } else {
      const k = listing.kommune ?? "unknown";
      warnings.push(`no market reference for ${k} / ${listing.property_type ?? "?"}`);
    }
  }

  const adviserOpts: AdviserOptions = {
    diligenceStrictness: opts.diligence_strictness ?? input.profile.diligence_strictness,
  };

  // Score each listing × each adviser
  const scores: Record<string, Record<AdviserId, AdviserResult>> = {};
  for (const ctx of contexts) {
    const byAdviser: Record<AdviserId, AdviserResult> = {} as Record<AdviserId, AdviserResult>;
    for (const a of enabledAdvisers) {
      const adviserOptsLocal: AdviserOptions = { ...adviserOpts };
      const w = opts.weights?.[a];
      if (w) adviserOptsLocal.weights = w;
      byAdviser[a] = ADVISER_REGISTRY[a].evaluate(ctx, input.profile, adviserOptsLocal);
    }
    scores[ctx.listing.id] = byAdviser;
  }

  // Build ranked arrays per adviser (sorted by score desc, ties broken by id alphabetical)
  const ranked: Record<AdviserId, string[]> = { value: [], lifestyle: [], risk: [] };
  for (const a of enabledAdvisers) {
    ranked[a] = contexts.map((c) => c.listing.id).sort((x, y) => {
      const sx = scores[x]?.[a]?.score ?? 0; const sy = scores[y]?.[a]?.score ?? 0;
      if (sy !== sx) return sy - sx;
      return x.localeCompare(y);
    });
  }

  // Build per-adviser views with rank assigned
  const buildView = (a: AdviserId): AdviserView => {
    const philo = ADVISER_REGISTRY[a].philosophy;
    const list: AdviserRank[] = ranked[a].map((id, idx) => {
      const r = scores[id]?.[a];
      const score = r?.score ?? 0;
      const confidence = r?.confidence ?? 0;
      const flags = r?.flags ?? [];
      const reasons = r?.reasons ?? [];
      const concerns = r?.concerns ?? [];
      const components = r?.components ?? [];
      return {
        id, rank: idx + 1,
        score, confidence,
        components,
        reasons: opts.explain ? reasons : null,
        concerns: opts.explain ? concerns : null,
        flags,
      };
    });
    return { philosophy: philo, ranked: list };
  };

  const per_adviser = {
    value: buildView("value"),
    lifestyle: buildView("lifestyle"),
    risk: buildView("risk"),
  };

  // Pareto, disagreements, consensus
  const pareto_frontier = computeParetoFrontier(contexts, scores, enabledAdvisers);
  const disagreementLimit = opts.disagreements_limit ?? 5;
  const disagreements = computeDisagreements(
    scores,
    contexts.map((c) => c.listing.id),
    enabledAdvisers,
    ranked,
    disagreementLimit,
  );
  const consensus = computeConsensus(ranked, enabledAdvisers);

  // Contrarian
  const enableContrarian = opts.enable === undefined || opts.enable.includes("contrarian");
  const challenges: Challenge[] = enableContrarian
    ? evaluateContrarianRules({
        profile: input.profile,
        contexts,
        rankedByAdviser: ranked,
        paretoFrontier: pareto_frontier,
      })
    : [];

  // diligence_applied
  const allFindings = new Map(input.findings.all().map(x => [x.id, x]));
  const diligence_applied: { listing_id: string; recorded_at: string }[] = [];
  for (const ctx of contexts) {
    if (ctx.findings) {
      const all = allFindings.get(ctx.listing.id);
      if (all) diligence_applied.push({ listing_id: ctx.listing.id, recorded_at: all.recordedAt });
    }
  }

  return {
    per_adviser,
    contrarian: { challenges },
    pareto_frontier,
    disagreements,
    consensus,
    used_market_refs: [...usedRefs.values()],
    diligence_applied,
    warnings,
  };
}
