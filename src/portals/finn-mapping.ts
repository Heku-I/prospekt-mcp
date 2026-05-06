import type { OwnershipType, PropertyType, Sort } from "../domain/types.js";

const FINN_TO_CANONICAL_PROPERTY: Record<string, PropertyType> = {
  leilighet: "leilighet",
  enebolig: "enebolig",
  rekkehus: "rekkehus",
  tomannsbolig: "tomannsbolig",
  hytte: "hytte",
  fritidsbolig: "hytte",
  tomt: "tomt",
};

const FINN_TO_CANONICAL_OWNERSHIP: Record<string, OwnershipType> = {
  selveier: "selveier",
  eier: "selveier",
  andel: "andel",
  andelsbolig: "andel",
  aksje: "aksje",
  aksjebolig: "aksje",
};

// Codes verified against live Finn /realestate/homes/ filter on 2026-05-04.
// `hytte` is intentionally absent: Finn separates leisure homes into the
// `/realestate/leisure-homes/` vertical, which this adapter does not target.
// Searches with property_type="hytte" should fall back to other portals.
const CANONICAL_TO_FINN_PROPERTY: Partial<Record<PropertyType, string>> = {
  enebolig: "1",
  tomannsbolig: "2",
  leilighet: "3",
  rekkehus: "4",
  tomt: "14",
};

// Codes verified against live Finn ownership_type filter on 2026-05-04.
// Values do NOT match canonical numeric ordering — selveier=3, andel=4, aksje=2.
const CANONICAL_TO_FINN_OWNERSHIP: Record<OwnershipType, string> = {
  selveier: "3",
  andel: "4",
  aksje: "2",
};

const SORT_MAP: Record<Sort, string> = {
  newest: "PUBLISHED_DESC",
  price_asc: "PRICE_ASKING_ASC",
  price_desc: "PRICE_ASKING_DESC",
  area_desc: "AREA_PROM_DESC",
};

export function toCanonicalPropertyType(s: string | null | undefined): PropertyType | null {
  if (!s) return null;
  return FINN_TO_CANONICAL_PROPERTY[s.trim().toLowerCase()] ?? null;
}

export function toCanonicalOwnershipType(s: string | null | undefined): OwnershipType | null {
  if (!s) return null;
  return FINN_TO_CANONICAL_OWNERSHIP[s.trim().toLowerCase()] ?? null;
}

export function toFinnPropertyType(p: PropertyType): string | null {
  return CANONICAL_TO_FINN_PROPERTY[p] ?? null;
}

export function toFinnOwnershipType(o: OwnershipType): string {
  return CANONICAL_TO_FINN_OWNERSHIP[o];
}

export function fromCanonicalSort(s: Sort): string {
  return SORT_MAP[s];
}

export const FINN_SUPPORTED_SORTS = new Set<Sort>([
  "newest",
  "price_asc",
  "price_desc",
  "area_desc",
]);
