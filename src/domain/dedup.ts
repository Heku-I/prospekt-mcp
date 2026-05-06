import type { ListingSummary, PortalName } from "./types.js";

const TRUST_RANK: Record<PortalName, number> = {
  hjem: 0,
  finn: 1,
  tass: 2,
};

const TIER1_RADIUS_M = 30;
const TIER2_RADIUS_M = 100;
const EARTH_RADIUS_M = 6_371_000;

function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(x)));
}

function withinPercent(a: number, b: number, pct: number): boolean {
  if (a === 0 && b === 0) return true;
  const denom = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) / denom <= pct / 100;
}

function sameKommune(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function tier1Match(a: ListingSummary, b: ListingSummary): boolean {
  if (!sameKommune(a.kommune, b.kommune)) return false;
  if (!a.coordinates || !b.coordinates) return false;
  if (haversineMeters(a.coordinates, b.coordinates) > TIER1_RADIUS_M) return false;
  if (a.price === null || b.price === null) return false;
  return withinPercent(a.price, b.price, 2);
}

function tier2Match(a: ListingSummary, b: ListingSummary): boolean {
  if (!sameKommune(a.kommune, b.kommune)) return false;
  if (!a.coordinates || !b.coordinates) return false;
  if (haversineMeters(a.coordinates, b.coordinates) > TIER2_RADIUS_M) return false;
  if (a.area_prom === null || b.area_prom === null) return false;
  if (Math.abs(a.area_prom - b.area_prom) > 0.5) return false;
  if (a.bedrooms === null || b.bedrooms === null) return false;
  if (a.bedrooms !== b.bedrooms) return false;
  if (a.price === null || b.price === null) return false;
  return withinPercent(a.price, b.price, 5);
}

function nonNullFieldCount(l: ListingSummary): number {
  let n = 0;
  for (const v of Object.values(l)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    n += 1;
  }
  return n;
}

function pickPrimary(
  a: ListingSummary,
  b: ListingSummary,
): { primary: ListingSummary; alternate: ListingSummary } {
  const rankDiff = TRUST_RANK[a.portal] - TRUST_RANK[b.portal];
  if (rankDiff < 0) return { primary: a, alternate: b };
  if (rankDiff > 0) return { primary: b, alternate: a };
  return nonNullFieldCount(a) >= nonNullFieldCount(b)
    ? { primary: a, alternate: b }
    : { primary: b, alternate: a };
}

/**
 * Dedups listings using coordinates-based two-tier matching.
 *
 * Tier 1: same kommune + coordinates within 30m + price within ±2%.
 * Tier 2: same kommune + coordinates within 100m + area within 0.5 m² + same
 *         bedrooms + price within ±5%.
 *
 * Listings missing required fields (coordinates, kommune, price) pass through
 * unmatched. Trust order Hjem > Finn > TASS determines which match becomes the
 * primary record; alternates are listed in `also_listed_on`.
 *
 * Known limitation: different units in the same building share coordinates and
 * may collapse if their prices fall within ±2%. Acceptable for v0.1.
 */
export function dedupListings(input: ListingSummary[]): ListingSummary[] {
  if (input.length === 0) return [];
  const result: ListingSummary[] = [];
  for (const candidate of input) {
    let mergedInto = -1;
    for (let i = 0; i < result.length; i += 1) {
      const existing = result[i]!;
      if (tier1Match(candidate, existing) || tier2Match(candidate, existing)) {
        mergedInto = i;
        break;
      }
    }
    if (mergedInto === -1) {
      result.push({ ...candidate, also_listed_on: [...candidate.also_listed_on] });
      continue;
    }
    const existing = result[mergedInto]!;
    const { primary, alternate } = pickPrimary(existing, candidate);
    const also_listed_on = [...primary.also_listed_on];
    also_listed_on.push({ portal: alternate.portal, url: alternate.url });
    for (const x of alternate.also_listed_on) {
      if (!also_listed_on.find((e) => e.portal === x.portal && e.url === x.url)) {
        also_listed_on.push(x);
      }
    }
    result[mergedInto] = { ...primary, also_listed_on };
  }
  return result;
}
