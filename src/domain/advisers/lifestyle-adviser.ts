import type { Adviser, AdviserResult, AdviserComponent, ListingContext, AdviserOptions } from "./types.js";
import type { Profile, Tag } from "../profile.js";
import { isDetails } from "../tag-extraction.js";

const TRANSIT_TAGS: Tag[] = ["near_t-bane", "near_trikk", "near_bybane", "near_train", "near_bus", "near_transit"];

function clamp01(x: number): number { return Math.max(0, Math.min(1, x)); }

function tagCoverage(required: Tag[] | undefined, have: Tag[]): number {
  if (!required || required.length === 0) return 1;
  const matched = required.filter((t) => have.includes(t)).length;
  const missed = required.length - matched;
  // Each missed must-have penalizes 0.15 of the component, on top of the proportion
  return clamp01(matched / required.length - 0.15 * missed);
}

// Compact-mode coverage: missed must-haves are unobservable, not absent.
// Reflect proportion of confirmed matches against neutral baseline (0.5).
function tagCoverageCompact(required: Tag[] | undefined, have: Tag[]): number {
  if (!required || required.length === 0) return 1;
  const matched = required.filter((t) => have.includes(t)).length;
  const proportion = matched / required.length;
  // 0 confirmed → 0.5 neutral; all confirmed → 1.0
  return clamp01(0.5 + proportion * 0.5);
}

function byggeårMatch(actual: number | null | undefined, pref?: Profile["byggeår_pref"]): { value: number; confidence: number } {
  if (!pref || actual === null || actual === undefined) return { value: 0.5, confidence: 0 };
  const min = pref.min ?? -Infinity;
  const max = pref.max ?? Infinity;
  if (actual >= min && actual <= max) return { value: 1, confidence: 0.9 };
  const distance = actual < min ? min - actual : actual - max;
  return { value: clamp01(1 - distance / 30), confidence: 0.9 };
}

function areaMatch(actual: number | null | undefined, hf: Profile["hard_filters"]): { value: number; confidence: number } {
  if (!hf || (hf.area_min === undefined && hf.area_max === undefined) || actual === null || actual === undefined) {
    return { value: 0.5, confidence: 0 };
  }
  const min = hf.area_min ?? 0;
  const max = hf.area_max ?? Infinity;
  if (actual >= min && actual <= max) return { value: 1, confidence: 0.9 };
  return { value: 0.3, confidence: 0.9 };
}

function bedroomMatch(actual: number | null | undefined, hf: Profile["hard_filters"]): { value: number; confidence: number } {
  if (!hf || hf.bedrooms_min === undefined) return { value: 0.5, confidence: 0 };
  if (actual === null || actual === undefined) return { value: 0.5, confidence: 0.3 };
  if (actual >= hf.bedrooms_min) {
    if (actual > hf.bedrooms_min + 2) return { value: 0.7, confidence: 0.9 };
    return { value: 1, confidence: 0.9 };
  }
  return { value: 0.2, confidence: 0.9 };
}

export const lifestyleAdviser: Adviser = {
  id: "lifestyle",
  philosophy: "Optimizes for how well this listing matches the stated profile. Penalizes mismatches with stated soft preferences and hard-excludes on dealbreakers.",
  evaluate(ctx: ListingContext, profile: Profile, _opts: AdviserOptions): AdviserResult {
    const flags: string[] = [];
    const reasons: string[] = [];
    const concerns: string[] = [];

    // Hard exclusion
    const dealbreakerHits = (profile.dealbreakers ?? []).filter((t) => ctx.tags.includes(t));
    if (dealbreakerHits.length > 0) {
      for (const t of dealbreakerHits) flags.push(`dealbreaker_hit:${t}`);
      return {
        score: 0, confidence: 1,
        components: [{ name: "dealbreaker", value: 0, weight: 1, confidence: 1 }],
        reasons, concerns: dealbreakerHits.map((t) => `dealbreaker:${t}`), flags,
      };
    }

    const compactMode = !isDetails(ctx.listing);
    const components: AdviserComponent[] = [];
    const must = profile.must_have as Tag[] | undefined;
    const nice = profile.nice_to_have as Tag[] | undefined;
    if (compactMode) {
      // Compact summaries lack `description` and `features`; tag-extraction can
      // only mine title and transit. Treat unmatched must-haves as unobservable
      // (neutral baseline), not absent (zero), and lower confidence so the
      // signal doesn't dominate the composite.
      components.push({
        name: "must_have_coverage", value: tagCoverageCompact(must, ctx.tags),
        weight: 0.5, confidence: 0.4,
      });
      components.push({
        name: "nice_to_have_coverage", value: tagCoverageCompact(nice, ctx.tags),
        weight: 0.2, confidence: 0.4,
      });
      if ((must?.length ?? 0) > 0 || (nice?.length ?? 0) > 0) {
        flags.push("low_signal_compact_data");
      }
    } else {
      components.push({
        name: "must_have_coverage", value: tagCoverage(must, ctx.tags),
        weight: 0.5, confidence: 1,
      });
      components.push({
        name: "nice_to_have_coverage", value: tagCoverage(nice, ctx.tags),
        weight: 0.2, confidence: 1,
      });
    }
    const by = byggeårMatch((ctx.listing as any).byggeår, profile.byggeår_pref);
    components.push({ name: "byggeår_match", value: by.value, weight: 0.1, confidence: by.confidence });
    const ar = areaMatch((ctx.listing as any).area_prom, profile.hard_filters);
    components.push({ name: "area_match", value: ar.value, weight: 0.1, confidence: ar.confidence });
    const bd = bedroomMatch((ctx.listing as any).bedrooms, profile.hard_filters);
    components.push({ name: "bedroom_match", value: bd.value, weight: 0.1, confidence: bd.confidence });

    // Confidence penalty for missing coords with transit must-haves
    const transitMust = (profile.must_have ?? []).filter((t) => (TRANSIT_TAGS as string[]).includes(t));
    const hasCoords = (ctx.listing as any).coordinates !== null && (ctx.listing as any).coordinates !== undefined;
    if (transitMust.length > 0 && !hasCoords) {
      const mustComp = components.find((c) => c.name === "must_have_coverage");
      if (mustComp) mustComp.confidence *= 0.3;
    }

    const totalWeight = components.reduce((s, c) => s + c.weight * c.confidence, 0);
    const scored = components.reduce((s, c) => s + c.value * c.weight * c.confidence, 0);
    const score = totalWeight > 0 ? scored / totalWeight : 0.5;
    const confidence = Math.min(1, totalWeight);

    // Reason aggregation (top 2 contributors with non-zero confidence)
    const realComponents = components.filter((c) => c.confidence > 0);
    const sorted = [...realComponents].sort((a, b) => b.value * b.weight - a.value * a.weight);
    if (sorted[0]) reasons.push(`${sorted[0].name}: ${sorted[0].value.toFixed(2)}`);
    if (sorted[1]) reasons.push(`${sorted[1].name}: ${sorted[1].value.toFixed(2)}`);

    const matchedNiceMissed = (profile.nice_to_have ?? []).filter((t) => !ctx.tags.includes(t));
    if (matchedNiceMissed.length > 0) concerns.push(`nice_to_have_missed:${matchedNiceMissed.join(",")}`);

    return { score: clamp01(score), confidence, components, reasons, concerns, flags };
  },
};
