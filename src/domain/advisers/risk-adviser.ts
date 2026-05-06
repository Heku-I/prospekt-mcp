import type { Adviser, AdviserResult, AdviserComponent, ListingContext, AdviserOptions } from "./types.js";
import { BELOW_MARKET_THRESHOLD_PCT } from "./types.js";
import type { Profile } from "../profile.js";

function clamp01(x: number): number { return Math.max(0, Math.min(1, x)); }

const EXPECTED_LISTING_FIELDS = [
  "price", "totalpris", "fellesgjeld", "felleskostnad",
  "area_prom", "bedrooms", "byggeår", "coordinates", "address", "postnr",
] as const;

function disclosureCompleteness(listing: ListingContext["listing"]): { value: number; confidence: number } {
  const l = listing as any;
  const present = EXPECTED_LISTING_FIELDS.filter((f) => l[f] !== null && l[f] !== undefined).length;
  const fraction = present / EXPECTED_LISTING_FIELDS.length;
  return { value: fraction, confidence: 0.9 };
}

function tilstandsrapportSeverity(ctx: ListingContext): { value: number; confidence: number } {
  if (!ctx.findings) return { value: 0.5, confidence: 0.3 };  // unknown ≠ clean
  const tr = ctx.findings.tilstandsrapport;
  if (!tr) return { value: 0.6, confidence: 0.4 };
  let score = 1.0;
  if (tr.has_tg3) score -= 0.5;
  if (tr.tg2_count > 3) score -= 0.2;
  return { value: clamp01(score), confidence: 0.95 };
}

function fellesgjeldTrajectoryRisk(ctx: ListingContext): { value: number; confidence: number } {
  if (!ctx.findings) return { value: 0.5, confidence: 0.3 };  // unknown ≠ clean
  const fg = ctx.findings.fellesgjeld;
  if (!fg) return { value: 0.7, confidence: 0.5 };
  let score = 0.9;
  if (fg.rate_jump_risk === "high") score = Math.min(score, 0.4);
  if (fg.rate_jump_risk === "moderate") score = Math.min(score, 0.7);
  const recentWorks = fg.upcoming_major_works.length;
  score -= 0.15 * Math.min(recentWorks, 3);
  return { value: clamp01(score), confidence: 0.9 };
}

function salgsoppgavePending(ctx: ListingContext): { value: number; confidence: number } {
  if (ctx.findings) return { value: 1.0, confidence: 0.95 };
  const delta = ctx.market?.delta_vs_median_pct ?? null;
  if (delta === null) return { value: 0.6, confidence: 0.4 };
  if (delta >= 0) return { value: 0.6, confidence: 0.7 };
  if (delta <= -20) return { value: 0.0, confidence: 0.95 };
  // Linear interp from delta=0 → 0.6 to delta=-20 → 0.0
  const v = 0.6 * (1 - Math.abs(delta) / 20);
  return { value: clamp01(v), confidence: 0.85 };
}

function byggeårAnomaly(ctx: ListingContext): { value: number; confidence: number } {
  const byggeår = (ctx.listing as any).byggeår;
  if (typeof byggeår !== "number") return { value: 0.5, confidence: 0.3 };
  if (byggeår > 1940) return { value: 1.0, confidence: 0.9 };
  // Very old building. Check for renovation mentions in the renovation signal evidence
  // (we only have the level/confidence here, not the description). Use renovation level as proxy.
  if (ctx.renovation && (ctx.renovation.level === "extensive" || ctx.renovation.level === "likely")) {
    return { value: 0.3, confidence: 0.8 };
  }
  if (!ctx.market) return { value: 0.6, confidence: 0.4 };
  if (ctx.market.delta_vs_median_pct < -10) return { value: 0.3, confidence: 0.8 };
  return { value: 0.7, confidence: 0.7 };
}

function dealbreakerProximity(_ctx: ListingContext, profile: Profile): { value: number; confidence: number } {
  if (!profile.dealbreakers || profile.dealbreakers.length === 0) return { value: 1.0, confidence: 0.5 };
  // "almost a dealbreaker" — check if listing has any near-dealbreaker tags
  // For v0.2: simple check — if the listing has a related-but-not-identical tag pattern, flag
  const opposites: Record<string, string[]> = {
    "ground_floor": ["1.etg"],   // already same; sentinel
    "top_floor": [],
    "north_facing": ["nordvendt"],
  };
  void opposites;
  // For v0.2, we don't have a sophisticated near-match — return neutral
  return { value: 0.9, confidence: 0.4 };
}

export const riskAdviser: Adviser = {
  id: "risk",
  philosophy: "Optimizes for what we don't know that could hurt. High score = low risk. Penalizes sparse disclosure, TG3 findings, fellesgjeld rate-jump risk, and below-market without diligence.",
  evaluate(ctx: ListingContext, profile: Profile, _opts: AdviserOptions): AdviserResult {
    const w = {
      disclosure_completeness: 0.20,
      tilstandsrapport_severity: 0.30,
      fellesgjeld_trajectory_risk: 0.20,
      salgsoppgave_pending: 0.15,
      byggeår_anomaly: 0.10,
      dealbreaker_proximity: 0.05,
    };
    const components: AdviserComponent[] = [];

    const dc = disclosureCompleteness(ctx.listing);
    components.push({ name: "disclosure_completeness", value: dc.value, weight: w.disclosure_completeness, confidence: dc.confidence });

    const tr = tilstandsrapportSeverity(ctx);
    components.push({ name: "tilstandsrapport_severity", value: tr.value, weight: w.tilstandsrapport_severity, confidence: tr.confidence });

    const fg = fellesgjeldTrajectoryRisk(ctx);
    components.push({ name: "fellesgjeld_trajectory_risk", value: fg.value, weight: w.fellesgjeld_trajectory_risk, confidence: fg.confidence });

    const sp = salgsoppgavePending(ctx);
    components.push({ name: "salgsoppgave_pending", value: sp.value, weight: w.salgsoppgave_pending, confidence: sp.confidence });

    const ba = byggeårAnomaly(ctx);
    components.push({ name: "byggeår_anomaly", value: ba.value, weight: w.byggeår_anomaly, confidence: ba.confidence });

    const dp = dealbreakerProximity(ctx, profile);
    components.push({ name: "dealbreaker_proximity", value: dp.value, weight: w.dealbreaker_proximity, confidence: dp.confidence });

    const totalWeight = components.reduce((s, c) => s + c.weight * c.confidence, 0);
    const scored = components.reduce((s, c) => s + c.value * c.weight * c.confidence, 0);
    const score = totalWeight > 0 ? scored / totalWeight : 0.5;
    const confidence = Math.min(1, totalWeight);

    const flags: string[] = [];
    const reasons: string[] = [];
    const concerns: string[] = [];

    // FILTER: only consider components with confidence > 0 for reasons
    // (zero-confidence components are no-data placeholders, not real signals)
    const realComponents = components.filter((c) => c.confidence > 0);
    const sorted = [...realComponents].sort((a, b) => a.value * a.weight - b.value * b.weight);
    // Risk: surface the WORST contributors as concerns/reasons (lowest score = highest risk)
    if (sorted[0]) concerns.push(`${sorted[0].name}: ${sorted[0].value.toFixed(2)}`);
    if (sorted[1]) concerns.push(`${sorted[1].name}: ${sorted[1].value.toFixed(2)}`);
    // For positive reasons, surface the BEST contributors
    const sortedDesc = [...realComponents].sort((a, b) => b.value * b.weight - a.value * a.weight);
    if (sortedDesc[0]) reasons.push(`${sortedDesc[0].name}: ${sortedDesc[0].value.toFixed(2)}`);

    if (ctx.findings?.tilstandsrapport?.has_tg3) flags.push("tg3_present");
    if (ctx.findings?.fellesgjeld?.rate_jump_risk === "high") flags.push("rate_jump_high");
    if (!ctx.findings && (ctx.market?.delta_vs_median_pct ?? 0) < BELOW_MARKET_THRESHOLD_PCT) {
      flags.push("salgsoppgave_pending_below_market");
    }

    return { score: clamp01(score), confidence, components, reasons, concerns, flags };
  },
};
