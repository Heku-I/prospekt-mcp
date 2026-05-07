import type { Adviser, AdviserResult, AdviserComponent, ListingContext, AdviserOptions } from "./types.js";
import {
  BELOW_MARKET_THRESHOLD_PCT,
  COARSE_REFERENCE_N_THRESHOLD,
  COARSE_REFERENCE_ABS_DELTA_PCT,
} from "./types.js";
import type { Profile } from "../profile.js";

function clamp01(x: number): number { return Math.max(0, Math.min(1, x)); }

function marketDiscountScore(deltaPct: number | null): { value: number; confidence: number } {
  if (deltaPct === null) return { value: 0.5, confidence: 0.4 };
  // sigmoid: -15% → 0.85; 0% → 0.5; +15% → 0.15
  const k = 0.18;
  const v = 1 / (1 + Math.exp(k * deltaPct));
  // Cap upside: extreme negative discount caps at 0.85 (extreme is risk, not reward)
  return { value: Math.min(0.85, v), confidence: 0.95 };
}

function fellesgjeldBurdenScore(listing: ListingContext["listing"]): { value: number; confidence: number } {
  const totalpris = (listing as any).totalpris;
  const fellesgjeld = (listing as any).fellesgjeld;
  if (typeof totalpris !== "number" || totalpris === 0 || typeof fellesgjeld !== "number") {
    return { value: 0.5, confidence: 0.5 };
  }
  const ratio = fellesgjeld / totalpris;
  if (ratio <= 0.02) return { value: 1.0, confidence: 0.9 };
  if (ratio >= 0.20) return { value: 0.0, confidence: 0.9 };
  return { value: 1 - (ratio - 0.02) / 0.18, confidence: 0.9 };
}

function monthlyCostRealismScore(listing: ListingContext["listing"]): { value: number; confidence: number } {
  const fk = (listing as any).felleskostnad;
  const area = (listing as any).area_prom;
  if (typeof fk !== "number" || typeof area !== "number" || area === 0) {
    return { value: 0.5, confidence: 0.4 };
  }
  // Norwegian typical felleskostnad/m²/month: ~20-80 NOK range; >80 is heavy.
  const perM2 = fk / area;
  if (perM2 <= 20) return { value: 1.0, confidence: 0.7 };
  if (perM2 >= 80) return { value: 0.2, confidence: 0.7 };
  return { value: 1 - ((perM2 - 20) / 60) * 0.8, confidence: 0.7 };
}

function conditionRealizedDiscount(ctx: ListingContext): { value: number; confidence: number } {
  const market = ctx.market;
  if (!market || !ctx.findings) return { value: 0.5, confidence: 0.3 };
  const totalpris = (ctx.listing as any).totalpris ?? 0;
  if (totalpris === 0) return { value: 0.5, confidence: 0.3 };
  const remediation = ctx.findings.tilstandsrapport?.estimated_remediation_nok ?? 0;
  const planned = (ctx.findings.fellesgjeld?.upcoming_major_works ?? []).reduce(
    (s, w) => s + (w.est_cost_per_unit_nok ?? 0), 0,
  );
  const liabilities = remediation + planned;
  // Realized discount = nominal discount minus liabilities-as-fraction-of-price
  const liabilityPct = (liabilities / totalpris) * 100;
  const realizedPct = market.delta_vs_median_pct + liabilityPct;
  // Map: realized -10% → 0.7, 0% → 0.5, +10% → 0.3
  const v = clamp01(0.5 + (-realizedPct) * 0.02);
  return { value: v, confidence: 0.85 };
}

function totalCostSignal(listing: ListingContext["listing"]): { value: number; confidence: number } {
  const price = (listing as any).price;
  const total = (listing as any).totalpris;
  if (typeof price !== "number" || typeof total !== "number" || price === 0) {
    return { value: 0.5, confidence: 0.4 };
  }
  const gap = (total - price) / price;
  // 0% gap = 1.0, 10%+ gap = 0.5
  return { value: clamp01(1 - gap * 5), confidence: 0.7 };
}

export const valueAdviser: Adviser = {
  id: "value",
  philosophy: "Optimizes for price-realism after costs and condition. Penalizes overpaying for cosmetic features and high common debt.",
  evaluate(ctx: ListingContext, _profile: Profile, opts: AdviserOptions): AdviserResult {
    const w = {
      market_discount: opts.weights?.market_discount ?? 0.40,
      fellesgjeld_burden: opts.weights?.fellesgjeld_burden ?? 0.20,
      monthly_cost_realism: opts.weights?.monthly_cost_realism ?? 0.10,
      condition_realized_discount: opts.weights?.condition_realized_discount ?? 0.20,
      total_cost_signal: opts.weights?.total_cost_signal ?? 0.10,
    };
    const components: AdviserComponent[] = [];
    const md = marketDiscountScore(ctx.market?.delta_vs_median_pct ?? null);
    components.push({ name: "market_discount", value: md.value, weight: w.market_discount, confidence: md.confidence });
    const fg = fellesgjeldBurdenScore(ctx.listing);
    components.push({ name: "fellesgjeld_burden", value: fg.value, weight: w.fellesgjeld_burden, confidence: fg.confidence });
    const mc = monthlyCostRealismScore(ctx.listing);
    components.push({ name: "monthly_cost_realism", value: mc.value, weight: w.monthly_cost_realism, confidence: mc.confidence });
    const cr = conditionRealizedDiscount(ctx);
    components.push({ name: "condition_realized_discount", value: cr.value, weight: w.condition_realized_discount, confidence: cr.confidence });
    const tc = totalCostSignal(ctx.listing);
    components.push({ name: "total_cost_signal", value: tc.value, weight: w.total_cost_signal, confidence: tc.confidence });

    const totalWeight = components.reduce((s, c) => s + c.weight * c.confidence, 0);
    const scored = components.reduce((s, c) => s + c.value * c.weight * c.confidence, 0);
    let score = totalWeight > 0 ? scored / totalWeight : 0.5;
    let confidence = clamp01(totalWeight);
    // Without market reference the whole estimate is unreliable
    if (!ctx.market) confidence = Math.min(confidence, 0.4);

    const flags: string[] = [];
    const reasons: string[] = [];
    const concerns: string[] = [];
    const deltaPct = ctx.market?.delta_vs_median_pct ?? null;

    if (deltaPct !== null && deltaPct < BELOW_MARKET_THRESHOLD_PCT) {
      flags.push("below_market");
    }

    // Coarse market reference: kommune-level median masks neighborhood variance.
    // Fires only when delta is large enough that intra-kommune positioning is plausible.
    const market = ctx.market;
    if (
      market !== null &&
      market.granularity === "kommune" &&
      market.n_comparables >= COARSE_REFERENCE_N_THRESHOLD &&
      Math.abs(market.delta_vs_median_pct) > COARSE_REFERENCE_ABS_DELTA_PCT
    ) {
      flags.push("coarse_market_reference");
    }

    // Diligence gate
    const gates = {
      never: false,
      for_below_market: deltaPct !== null && deltaPct < BELOW_MARKET_THRESHOLD_PCT,
      for_top_picks: opts.isTopPick === true,
      always: true,
    };
    const gateActive = gates[opts.diligenceStrictness];
    if (gateActive && !ctx.findings) {
      score = Math.min(score, 0.5);
      confidence = Math.min(confidence, 0.5);
      flags.push("deal_claim_blocked");
      concerns.push("deal_claim_blocked: salgsoppgave_not_reviewed");
    }

    // Reason aggregation (top 2 contributors with non-zero confidence)
    const realComponents = components.filter((c) => c.confidence > 0);
    const sorted = [...realComponents].sort((a, b) => b.value * b.weight - a.value * a.weight);
    if (sorted[0]) reasons.push(`${sorted[0].name}: ${sorted[0].value.toFixed(2)}`);
    if (sorted[1]) reasons.push(`${sorted[1].name}: ${sorted[1].value.toFixed(2)}`);

    return { score: clamp01(score), confidence, components, reasons, concerns, flags };
  },
};
