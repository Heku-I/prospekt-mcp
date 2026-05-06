import type { OwnershipType, PropertyType, Sort } from "../domain/types.js";

const PROPERTY_MAP: Record<string, PropertyType> = {
  leilighet: "leilighet",
  enebolig: "enebolig",
  rekkehus: "rekkehus",
  tomannsbolig: "tomannsbolig",
  hytte: "hytte",
  fritidsbolig: "hytte",
  tomt: "tomt",
};

const OWNERSHIP_MAP: Record<string, OwnershipType> = {
  selveier: "selveier",
  andelsbolig: "andel",
  andel: "andel",
  aksjebolig: "aksje",
  aksje: "aksje",
};

const SORT_MAP: Record<Sort, string> = {
  newest: "PUBLISHED_DESC",
  price_asc: "PRICE_ASC",
  price_desc: "PRICE_DESC",
  area_desc: "AREA_DESC",
};

export function toCanonicalPropertyType(s: string | null | undefined): PropertyType | null {
  if (!s) return null;
  return PROPERTY_MAP[s.trim().toLowerCase()] ?? null;
}

export function toCanonicalOwnershipType(s: string | null | undefined): OwnershipType | null {
  if (!s) return null;
  return OWNERSHIP_MAP[s.trim().toLowerCase()] ?? null;
}

export function fromCanonicalSort(s: Sort): string {
  return SORT_MAP[s];
}

export const HJEM_SUPPORTED_SORTS = new Set<Sort>([
  "price_asc",
  "price_desc",
  "newest",
  "area_desc",
]);
