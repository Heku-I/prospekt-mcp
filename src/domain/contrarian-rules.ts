import type { Profile } from "./profile.js";
import type { ListingContext } from "./advisers/types.js";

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
];

export function evaluateContrarianRules(c: ContrarianContext): Challenge[] {
  return ruleSet.map((r) => r.evaluate(c)).filter((x): x is Challenge => x !== null);
}

// Exported for tests so individual rules can be exercised by name
export const _rulesByName: Record<string, Rule> = Object.fromEntries(ruleSet.map((r) => [r.name, r]));
