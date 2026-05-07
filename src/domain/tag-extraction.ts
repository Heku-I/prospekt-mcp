import type { ListingSummary, ListingDetails } from "./types.js";
import { transitTagsForCoords, type TransitData } from "./transit.js";
import { TAG_VOCABULARY, type Tag } from "./profile.js";

const FEATURE_KEY_TAGS: Record<string, Tag> = {
  balkong: "balkong",
  terrasse: "terrasse",
  hage: "hage",
  heis: "heis",
  parkering: "parkering",
  garasje: "garasje",
  bod: "bod",
  kjeller: "kjeller",
  loftsbod: "loftsbod",
  peis: "peis",
  bredbånd: "bredbånd",
  fiber: "fiber",
};

// Norwegian listing data uses several "absent" placeholders. Reject all of them.
const NEGATIVE_FEATURE_VALUES = new Set(["", "nei", "0", "false", "ingen", "ikke", "-"]);

const VOCAB_SET = new Set<string>(TAG_VOCABULARY);

const TEXT_PATTERNS: { regex: RegExp; tag: Tag }[] = [
  // Light: matches standalone "lys/lyst/lyse" word OR phrase forms; \b boundary prevents "blyss" etc.
  { regex: /\blys(t|e)?\b|fantastisk lys|godt med (dags)?lys/i, tag: "light" },
  { regex: /utsikt mot (sjø|fjord|hav)|sjøutsikt|sea view/i, tag: "sea_view" },
  { regex: /panoramautsikt|fri utsikt|flott utsikt/i, tag: "view" },
  { regex: /\brolig\b|\bstille\b|barnevennlig/i, tag: "quiet" },
  // Compound forms: sørvendt, sørvestvendt, sørøstvendt etc.
  { regex: /\bsør(vendt|vestvendt|østvendt)\b/i, tag: "south_facing" },
  // Symmetric with south: nordvendt, nordvestvendt, nordøstvendt.
  { regex: /\bnord(vendt|vestvendt|østvendt)\b/i, tag: "north_facing" },
  { regex: /toppleilighet|øverste etasje/i, tag: "top_floor" },
  // \b boundary on the leading "1" prevents "11. etg", "21. etg", etc. from matching.
  { regex: /\b1\.?\s*etg\b|\bførste etasje\b|\b1\.?\s*etasje\b/i, tag: "ground_floor" },
  { regex: /hjørne(leilighet)?/i, tag: "corner" },
];

export function isDetails(l: ListingSummary | ListingDetails): l is ListingDetails {
  return "description" in l || "features" in l;
}

// Title-only signals: cheap keyword detection that works on compact summaries.
// Less reliable than description (titles are short and noisy), so we keep the
// patterns conservative — single-word feature mentions only.
const TITLE_PATTERNS: { regex: RegExp; tag: Tag }[] = [
  { regex: /\bgarasje\b|\btrippelgarasje\b|\bdobbelgarasje\b/i, tag: "garasje" },
  { regex: /\bterrasse(r|n)?\b/i, tag: "terrasse" },
  { regex: /\bbalkong(er|en)?\b/i, tag: "balkong" },
  { regex: /\bhage\b/i, tag: "hage" },
  { regex: /\bheis\b/i, tag: "heis" },
  { regex: /\bpeis\b/i, tag: "peis" },
  { regex: /\bkjeller\b/i, tag: "kjeller" },
];

export function extractTags(listing: ListingSummary | ListingDetails, transit: TransitData): Tag[] {
  const out = new Set<Tag>();

  if (isDetails(listing)) {
    for (const [key, val] of Object.entries(listing.features ?? {})) {
      const norm = key.toLowerCase();
      const tag = FEATURE_KEY_TAGS[norm];
      if (!tag) continue;
      const normVal = (val ?? "").toString().trim().toLowerCase();
      if (NEGATIVE_FEATURE_VALUES.has(normVal)) continue;
      out.add(tag);
    }
    const text = listing.description ?? "";
    for (const { regex, tag } of TEXT_PATTERNS) {
      if (regex.test(text)) out.add(tag);
    }
  }

  // Title is always present; mine it for cheap signals.
  // Run both TITLE_PATTERNS (single-word) and TEXT_PATTERNS (multi-word like
  // "fri utsikt", "sørvendt", "1.etg") against the title.
  const title = listing.title ?? "";
  if (title.length > 0) {
    for (const { regex, tag } of TITLE_PATTERNS) {
      if (regex.test(title)) out.add(tag);
    }
    for (const { regex, tag } of TEXT_PATTERNS) {
      if (regex.test(title)) out.add(tag);
    }
  }

  const coords = listing.coordinates ?? null;
  for (const t of transitTagsForCoords(transit, coords)) {
    if (VOCAB_SET.has(t)) out.add(t as Tag);
  }
  return [...out];
}
