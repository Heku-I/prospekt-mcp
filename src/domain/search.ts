// src/domain/search.ts
import type { ListingSummary, SearchCriteria, Sort, SourceWarning } from "./types.js";
import type { PortalGate } from "../portals/types.js";
import { dedupListings } from "./dedup.js";

export type SearchResponse = {
  listings: ListingSummary[];
  per_portal_counts: Partial<Record<"hjem" | "finn" | "tass", number>>;
  total_estimated_pre_dedup: number;
  truncated: boolean;
  refine_hint: string | null;
  warnings: SourceWarning[];
};

function compareForSort(sort: Sort): (a: ListingSummary, b: ListingSummary) => number {
  switch (sort) {
    case "price_asc":
      return (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity);
    case "price_desc":
      return (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity);
    case "area_desc":
      return (a, b) => (b.area_prom ?? -Infinity) - (a.area_prom ?? -Infinity);
    case "newest":
    default:
      return (a, b) => (b.posted_at ?? "").localeCompare(a.posted_at ?? "");
  }
}

function buildRefineHint(criteria: SearchCriteria): string {
  const missing: string[] = [];
  if (!criteria.location?.kommune?.length && !criteria.location?.postnr?.length) missing.push("kommune");
  if (criteria.price_max === undefined) missing.push("price_max");
  if (criteria.area_min === undefined && criteria.area_max === undefined) missing.push("area_min/area_max");
  if (criteria.property_type === undefined || criteria.property_type.length === 0) missing.push("property_type");
  const suggestion = missing.length ? `try narrowing by ${missing.slice(0, 2).join(" or ")}` : "narrow your filters";
  return `More results existed than the limit returned — ${suggestion}.`;
}

function perPortalLimit(criteriaLimit: number, nActive: number): number {
  if (nActive <= 0) return criteriaLimit;
  return Math.ceil((criteriaLimit * 1.5) / nActive);
}

export async function runSearch(
  criteria: SearchCriteria,
  gates: PortalGate[],
): Promise<SearchResponse> {
  const requested = gates.filter((g) => criteria.portals.includes(g.name));
  const enabledCount = requested.filter((g) => g.isEnabled()).length;
  // perPortalLimit returns the criteria limit when nActive <= 0, so no extra guard.
  const fanoutLimit = perPortalLimit(criteria.limit, enabledCount);
  const fanoutCriteria: SearchCriteria = { ...criteria, limit: fanoutLimit };

  // Call every requested gate. Disabled gates return their warning naturally
  // from searchSafe; no separate loop needed.
  const perPortal = await Promise.all(
    requested.map(async (gate) => {
      const r = await gate.searchSafe(fanoutCriteria);
      return { name: gate.name, ...r };
    }),
  );

  const merged: ListingSummary[] = [];
  const perPortalCounts: SearchResponse["per_portal_counts"] = {};
  const warnings: SourceWarning[] = [];
  let totalPre = 0;

  for (const r of perPortal) {
    merged.push(...r.listings);
    perPortalCounts[r.name] = r.listings.length;
    totalPre += r.total_estimated;
    if (r.warning) warnings.push(r.warning);
  }

  // If the user filtered by exactly one kommune, every listing in the result
  // is by definition in that kommune. Some portals (notably Finn) leave the
  // kommune field null on listings whose `location` string omits it. Backfill
  // so downstream scoring (market_position lookup) doesn't drop the listing.
  const filteredKommune = criteria.location?.kommune;
  if (filteredKommune?.length === 1) {
    const k = filteredKommune[0]!;
    for (const l of merged) {
      if (l.kommune === null) l.kommune = k;
    }
  }

  const deduped = dedupListings(merged);
  deduped.sort(compareForSort(criteria.sort));

  const truncated = deduped.length > criteria.limit || totalPre > criteria.limit;
  const listings = deduped.slice(0, criteria.limit);
  const refine_hint = truncated ? buildRefineHint(criteria) : null;

  return {
    listings,
    per_portal_counts: perPortalCounts,
    total_estimated_pre_dedup: totalPre,
    truncated,
    refine_hint,
    warnings,
  };
}
