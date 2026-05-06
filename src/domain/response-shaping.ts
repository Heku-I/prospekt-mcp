import type { ListingDetails, ListingSummary, ResponseMode } from "./types.js";

const FEATURE_WHITELIST = new Set([
  "energimerke",
  "byggeår",
  "p-rom",
  "bra",
  "antall_rom",
  "etasje",
  "heis",
  "balkong",
  "parkering",
  "oppvarming",
  "eierform",
]);

const DESCRIPTION_MAX_COMPACT = 800;
const IMAGES_MAX_COMPACT = 5;

/** Drops keys whose value is null, undefined, or an empty array. Returns a new shallow copy. */
function omitEmpty(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}

export function shapeListingSummary(s: ListingSummary, _mode: ResponseMode): Record<string, unknown> {
  return omitEmpty({
    id: s.id,
    portal: s.portal,
    url: s.url,
    title: s.title,
    address: s.address,
    postnr: s.postnr,
    kommune: s.kommune,
    coordinates: s.coordinates,
    price: s.price,
    totalpris: s.totalpris,
    fellesgjeld: s.fellesgjeld,
    felleskostnad: s.felleskostnad,
    area_prom: s.area_prom,
    area_bra: s.area_bra,
    bedrooms: s.bedrooms,
    property_type: s.property_type,
    ownership_type: s.ownership_type,
    byggeår: s.byggeår,
    primary_image: s.primary_image,
    visning_next: s.visning_next,
    posted_at: s.posted_at,
    also_listed_on: s.also_listed_on,
  });
}

export function shapeListingDetails(d: ListingDetails, mode: ResponseMode): Record<string, unknown> {
  const summaryShaped = shapeListingSummary(d, mode);

  let description: string | null = d.description;
  let descriptionTruncated = false;
  if (mode === "compact" && description !== null && description.length > DESCRIPTION_MAX_COMPACT) {
    description = description.slice(0, DESCRIPTION_MAX_COMPACT);
    descriptionTruncated = true;
  }

  const images = mode === "compact" ? d.images.slice(0, IMAGES_MAX_COMPACT) : d.images;
  const features =
    mode === "compact"
      ? Object.fromEntries(Object.entries(d.features).filter(([k]) => FEATURE_WHITELIST.has(k)))
      : d.features;

  const megler =
    mode === "full" && d.megler
      ? omitEmpty({
          name: d.megler.name,
          firm: d.megler.firm,
          phone: d.megler.phone,
          email: d.megler.email,
        })
      : undefined;

  const documents = omitEmpty({
    salgsoppgave_url: d.documents.salgsoppgave_url,
    egenerklæring_url: d.documents.egenerklæring_url,
  });

  return omitEmpty({
    ...summaryShaped,
    description,
    description_truncated: descriptionTruncated ? true : undefined,
    images,
    image_count: d.images.length,
    visning: d.visning,
    features,
    documents: Object.keys(documents).length > 0 ? documents : undefined,
    megler,
  });
}
