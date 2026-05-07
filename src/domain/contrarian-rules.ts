import type { Profile } from "./profile.js";
import type { ListingContext } from "./advisers/types.js";
import {
  COARSE_REFERENCE_N_THRESHOLD,
  COARSE_REFERENCE_ABS_DELTA_PCT,
} from "./advisers/types.js";
import { isDetails } from "./tag-extraction.js";

export type Challenge = {
  target: "top_pick" | "consensus" | "user_profile" | "market_assumption" | "process";
  rule: string;
  severity: "info" | "caution" | "block";
  message: string;
};

export type ContrarianContext = {
  profile: Profile;
  contexts: ListingContext[];
  rankedByAdviser: { value: string[]; lifestyle: string[]; risk: string[] };  // ids sorted desc
  paretoFrontier: string[];
};

type Rule = { name: string; evaluate: (c: ContrarianContext) => Challenge | null };

const BELOW_MARKET_THRESHOLD_PCT = -8;

function getListing(c: ContrarianContext, id: string): ListingContext | undefined {
  return c.contexts.find((x) => x.listing.id === id);
}

const filterBiasKommune: Rule = {
  name: "filter_bias_kommune",
  evaluate(c) {
    const profileHasKommune = (c.profile.hard_filters?.kommune?.length ?? 0) > 0;
    if (profileHasKommune) return null;
    const top3Ids = new Set([
      ...c.rankedByAdviser.value.slice(0, 3),
      ...c.rankedByAdviser.lifestyle.slice(0, 3),
      ...c.rankedByAdviser.risk.slice(0, 3),
    ]);
    if (top3Ids.size < 3) return null;
    const kommuner = new Set<string>();
    for (const id of top3Ids) {
      const ctx = getListing(c, id);
      const k = (ctx?.listing as any)?.kommune;
      if (k) kommuner.add(k);
    }
    if (kommuner.size === 1) {
      const k = [...kommuner][0];
      return {
        target: "user_profile", rule: "filter_bias_kommune", severity: "caution",
        message: `All top picks are in ${k}. You didn't filter by kommune — your taste profile may bias toward neighborhoods you haven't named. Consider sampling adjacent kommuner.`,
      };
    }
    return null;
  },
};

const priceFloorMissing: Rule = {
  name: "price_floor_missing",
  evaluate(c) {
    const hasMax = c.profile.hard_filters?.price_max !== undefined;
    if (!hasMax) return null;
    let cheapBelowMedian = 0;
    for (const ctx of c.contexts) {
      const delta = ctx.market?.delta_vs_median_pct;
      if (typeof delta === "number" && delta < -25) cheapBelowMedian += 1;
    }
    if (cheapBelowMedian === 0) return null;
    return {
      target: "user_profile", rule: "price_floor_missing", severity: "info",
      message: `You didn't set a price floor. ${cheapBelowMedian} listing(s) in this set are >25% below market — usually that means structural issues hidden in the salgsoppgave.`,
    };
  },
};

const salgsoppgaveUnknownTopValue: Rule = {
  name: "salgsoppgave_unknown_top_value",
  evaluate(c) {
    const topValueId = c.rankedByAdviser.value[0];
    if (!topValueId) return null;
    const ctx = getListing(c, topValueId);
    if (!ctx) return null;
    const delta = ctx.market?.delta_vs_median_pct;
    if (typeof delta !== "number" || delta >= BELOW_MARKET_THRESHOLD_PCT) return null;
    if (ctx.findings) return null;
    return {
      target: "top_pick", rule: "salgsoppgave_unknown_top_value", severity: "block",
      message: `I cannot defend the top Value pick as a deal. Listing ${topValueId} is ${Math.abs(delta).toFixed(0)}% below market and the salgsoppgave hasn't been read. Read it before bidding.`,
    };
  },
};

const consensusSuspicious: Rule = {
  name: "consensus_suspicious",
  evaluate(c) {
    if (c.paretoFrontier.length !== 1) return null;
    const top = c.paretoFrontier[0];
    if (!top) return null;
    const allFirst = c.rankedByAdviser.value[0] === top
      && c.rankedByAdviser.lifestyle[0] === top
      && c.rankedByAdviser.risk[0] === top;
    if (!allFirst) return null;
    return {
      target: "consensus", rule: "consensus_suspicious", severity: "caution",
      message: `All three advisers agree on ${top}. That's rare in a real market — verify your filter isn't too narrow, or that this isn't a 'too good to be true' situation.`,
    };
  },
};

const valueVsLifestyleClash: Rule = {
  name: "value_vs_lifestyle_clash",
  evaluate(c) {
    const topValue = c.rankedByAdviser.value[0];
    if (!topValue) return null;
    const lifestylePos = c.rankedByAdviser.lifestyle.indexOf(topValue);
    if (lifestylePos < 0) return null;
    const lifestyleSize = c.rankedByAdviser.lifestyle.length;
    const bottomThirdStart = Math.floor(lifestyleSize * 2 / 3);
    if (lifestylePos < bottomThirdStart) return null;
    return {
      target: "top_pick", rule: "value_vs_lifestyle_clash", severity: "info",
      message: `The best-priced listing (${topValue}) is among the worst matches for how you described your life. Cheap isn't the same as right.`,
    };
  },
};

const bedroomHouseMismatch: Rule = {
  name: "bedroom_house_mismatch",
  evaluate(c) {
    const minBedrooms = c.profile.hard_filters?.bedrooms_min;
    if (minBedrooms === undefined || minBedrooms > 2) return null;
    let bigCount = 0;
    for (const ctx of c.contexts) {
      const beds = (ctx.listing as any).bedrooms;
      if (typeof beds === "number" && beds >= 4) bigCount += 1;
    }
    if (bigCount * 2 < c.contexts.length) return null;
    return {
      target: "user_profile", rule: "bedroom_house_mismatch", severity: "info",
      message: `You implied you wanted a small home (bedrooms_min ${minBedrooms}), but the result skews large (≥4 bedrooms in over half the listings). Did you mean to filter by area_max?`,
    };
  },
};

const emptyProfile: Rule = {
  name: "empty_profile",
  evaluate(c) {
    const hasMust = (c.profile.must_have?.length ?? 0) > 0;
    const hasDealbreakers = (c.profile.dealbreakers?.length ?? 0) > 0;
    const hasByggeår = c.profile.byggeår_pref !== undefined;
    if (hasMust || hasDealbreakers || hasByggeår) return null;
    return {
      target: "user_profile", rule: "empty_profile", severity: "info",
      message: `Your profile is generic — ranking will mostly follow price. Consider naming 1–2 must-haves and at least one dealbreaker.`,
    };
  },
};

const hotMarket: Rule = {
  name: "hot_market",
  evaluate(c) {
    if (c.contexts.length === 0) return null;
    let aboveMedian = 0;
    let withMarket = 0;
    let kommuneSeen: string | null = null;
    let kommuneSame = true;
    for (const ctx of c.contexts) {
      const delta = ctx.market?.delta_vs_median_pct;
      const k = (ctx.listing as any).kommune;
      if (kommuneSeen === null && k) kommuneSeen = k;
      else if (k && k !== kommuneSeen) kommuneSame = false;
      if (typeof delta === "number") {
        withMarket += 1;
        if (delta > 0) aboveMedian += 1;
      }
    }
    if (withMarket === 0 || aboveMedian < withMarket) return null;
    const ko = kommuneSame && kommuneSeen ? kommuneSeen : "this area";
    return {
      target: "market_assumption", rule: "hot_market", severity: "caution",
      message: `Every listing here is above market median for ${ko}. The 'best deal' on offer is still an expensive market — confirm timing is right.`,
    };
  },
};

const vagueRenovationTopPick: Rule = {
  name: "vague_renovation_top_pick",
  evaluate(c) {
    const topValueId = c.rankedByAdviser.value[0];
    if (!topValueId) return null;
    const ctx = getListing(c, topValueId);
    if (!ctx) return null;
    if (ctx.renovation?.level !== "extensive") return null;
    const desc = (ctx.listing as any).description ?? "";
    if (desc.length >= 300) return null;
    return {
      target: "top_pick", rule: "vague_renovation_top_pick", severity: "caution",
      message: `Top pick (${topValueId}) is flagged as needing extensive renovation, but the description is sparse (<300 chars). The salgsoppgave likely has the real story.`,
    };
  },
};

const intraKommuneVariance: Rule = {
  name: "intra_kommune_variance",
  evaluate(c) {
    // Candidates: union of Pareto frontier and the top Value pick.
    const candidateIds = new Set<string>(c.paretoFrontier);
    const topValue = c.rankedByAdviser.value[0];
    if (topValue) candidateIds.add(topValue);
    if (candidateIds.size === 0) return null;

    for (const id of candidateIds) {
      const ctx = getListing(c, id);
      if (!ctx?.market) continue;
      const m = ctx.market;
      if (m.granularity !== "kommune") continue;
      if (m.n_comparables < COARSE_REFERENCE_N_THRESHOLD) continue;
      if (Math.abs(m.delta_vs_median_pct) <= COARSE_REFERENCE_ABS_DELTA_PCT) continue;

      const kommune = (ctx.listing as { kommune?: string }).kommune ?? "this kommune";
      const deltaSign = m.delta_vs_median_pct < 0 ? "below" : "above";
      const deltaAbs = Math.abs(m.delta_vs_median_pct).toFixed(0);
      return {
        target: "market_assumption", rule: "intra_kommune_variance", severity: "caution",
        message:
          `${kommune} has ${m.n_comparables} comparables across the entire kommune. ` +
          `The median doesn't reflect neighborhood-level pricing. Listing ${id} shows ${deltaAbs}% ${deltaSign} ` +
          `that median, which may be neighborhood positioning, not a deal/overpay signal. ` +
          `Confirm against postnr-level comps before treating the discount as real.`,
      };
    }
    return null;
  },
};

const lifestyleLowSignal: Rule = {
  name: "lifestyle_low_signal",
  evaluate(c) {
    const must = c.profile.must_have ?? [];
    const nice = c.profile.nice_to_have ?? [];
    if (must.length === 0 && nice.length === 0) return null;
    if (c.paretoFrontier.length === 0) return null;

    let compact = 0;
    for (const id of c.paretoFrontier) {
      const ctx = getListing(c, id);
      if (!ctx) continue;
      if (!isDetails(ctx.listing)) compact += 1;
    }
    if (compact * 2 < c.paretoFrontier.length) return null;

    return {
      target: "process", rule: "lifestyle_low_signal", severity: "caution",
      message:
        `${compact} of ${c.paretoFrontier.length} Pareto-frontier listings were scored on compact data ` +
        `(no description, no features). Lifestyle scores reflect title and transit signals only — ` +
        `pull get_listing_details on shortlisted picks before treating Lifestyle as authoritative.`,
    };
  },
};

const NON_RESIDENTIAL_TEXT = /n(æ|ae)ring|forretning|kombinasjonsbygg|butikklokale/i;

const suspiciousNonResidential: Rule = {
  name: "suspicious_non_residential",
  evaluate(c) {
    const candidates = new Set<string>(c.paretoFrontier);
    for (const top of c.rankedByAdviser.value.slice(0, 3)) candidates.add(top);
    if (candidates.size === 0) return null;

    for (const id of candidates) {
      const ctx = getListing(c, id);
      if (!ctx) continue;
      const beds = (ctx.listing as { bedrooms?: number | null }).bedrooms;
      const area = (ctx.listing as { area_prom?: number | null }).area_prom;
      const description = (ctx.listing as { description?: string }).description ?? "";

      const layoutSuspicious = beds === 0 && typeof area === "number" && area > 200;
      const textSuspicious = description.length > 0 && NON_RESIDENTIAL_TEXT.test(description);

      if (!layoutSuspicious && !textSuspicious) continue;

      const reason = textSuspicious
        ? "the description mentions næring/forretning/kombinasjonsbygg"
        : `${area} m² with ${beds} bedrooms looks like a non-residential layout`;
      return {
        target: "top_pick", rule: "suspicious_non_residential", severity: "caution",
        message:
          `Listing ${id} may be mixed-use or non-residential — ${reason}. ` +
          `Verify the salgsoppgave classifies it as bolig before treating it as a normal house.`,
      };
    }
    return null;
  },
};

const ruleSet: Rule[] = [
  filterBiasKommune,
  priceFloorMissing,
  salgsoppgaveUnknownTopValue,
  consensusSuspicious,
  valueVsLifestyleClash,
  bedroomHouseMismatch,
  emptyProfile,
  hotMarket,
  vagueRenovationTopPick,
  intraKommuneVariance,
  lifestyleLowSignal,
  suspiciousNonResidential,
];

export function evaluateContrarianRules(c: ContrarianContext): Challenge[] {
  return ruleSet.map((r) => r.evaluate(c)).filter((x): x is Challenge => x !== null);
}

// Exported for tests so individual rules can be exercised by name
export const _rulesByName: Record<string, Rule> = Object.fromEntries(ruleSet.map((r) => [r.name, r]));
