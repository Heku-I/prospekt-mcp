import * as cheerio from "cheerio";
import type { ListingSummary, PortalName, SearchCriteria } from "../domain/types.js";
import type { PortalAdapter, SearchResult } from "./types.js";
import {
  HJEM_SUPPORTED_SORTS,
  fromCanonicalSort,
  toCanonicalOwnershipType,
  toCanonicalPropertyType,
} from "./hjem-mapping.js";
import { httpFetch } from "../infra/http.js";
import { createRateLimiter } from "../infra/rate-limiter.js";

const PORTAL: PortalName = "hjem";

type JsonLdBlock = unknown;

type RealEstateItem = {
  url?: string;
  name?: string;
  datePosted?: string;
  address?: { streetAddress?: string; postalCode?: string; addressLocality?: string };
  geo?: { latitude?: number; longitude?: number };
  offers?: { price?: number; priceCurrency?: string };
  image?: string | string[];
  additionalProperty?: Array<{ name?: string; value?: string | number }>;
};

function extractAllJsonLd(html: string): JsonLdBlock[] {
  const $ = cheerio.load(html);
  const out: JsonLdBlock[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const txt = $(el).contents().text();
    try {
      out.push(JSON.parse(txt));
    } catch {
      /* ignore malformed JSON-LD; some pages embed multiple, only some valid */
    }
  });
  return out;
}

function findItemList(blocks: JsonLdBlock[]): RealEstateItem[] | null {
  for (const block of blocks) {
    if (
      typeof block === "object" &&
      block !== null &&
      (block as { "@type"?: string })["@type"] === "ItemList"
    ) {
      const items =
        (block as { itemListElement?: Array<{ item?: RealEstateItem }> }).itemListElement ?? [];
      return items.map((entry) => entry.item ?? {});
    }
  }
  return null;
}

function nativeIdFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/eiendom\/([^/?#]+)/);
  return m ? m[1]! : null;
}

function readPropertyValue(item: RealEstateItem, key: string): string | undefined {
  const found = (item.additionalProperty ?? []).find(
    (p) => (p.name ?? "").toLowerCase() === key,
  );
  if (!found) return undefined;
  return found.value !== undefined ? String(found.value) : undefined;
}

function parseNumber(v: string | undefined): number | null {
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function totalFromMeta(html: string): number | null {
  const $ = cheerio.load(html);
  const meta = $('meta[name="totalResults"]').attr("content");
  if (meta !== undefined) {
    const n = Number(meta);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export class HjemParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HjemParserError";
  }
}

const SPA_SHELL_MARKER = /<div id="app"|<div id="root"|<div id="__next"|<meta name="version" content=/i;

export function parseHjemSearchHtml(html: string): SearchResult {
  const blocks = extractAllJsonLd(html);
  // Hjem.no migrated to client-side rendering some time after 2026-03. The
  // SPA shell (~4 KB) ships no JSON-LD; our cheerio-based parser needs the
  // ItemList block to extract listings. Detect that case explicitly and
  // throw, so the health gate trips and the user sees a fetch_failed
  // warning instead of mysteriously zero results.
  if (blocks.length === 0 && SPA_SHELL_MARKER.test(html)) {
    throw new HjemParserError(
      "hjem.no returned an SPA shell with no JSON-LD ItemList. " +
      "The site likely switched to client-side rendering; parser needs an update.",
    );
  }
  const items = findItemList(blocks) ?? [];
  const total_estimated = (() => {
    const meta = totalFromMeta(html);
    if (meta !== null) return meta;
    for (const block of blocks) {
      const n = (block as { numberOfItems?: number }).numberOfItems;
      if (typeof n === "number") return n;
    }
    return 0;
  })();

  const listings: ListingSummary[] = items
    .map((item): ListingSummary | null => {
      const url = item.url;
      const id = nativeIdFromUrl(url);
      if (!url || !id || !item.name) return null;

      const image = Array.isArray(item.image) ? item.image[0] : item.image;
      const property_type = toCanonicalPropertyType(readPropertyValue(item, "boligtype"));
      const ownership_type = toCanonicalOwnershipType(readPropertyValue(item, "eierform"));
      const totalprisRaw = readPropertyValue(item, "totalpris");
      const fellesgjeldRaw = readPropertyValue(item, "fellesgjeld");
      const arealRaw = readPropertyValue(item, "areal_prom");
      const soveromRaw = readPropertyValue(item, "soverom");
      const byggeaarRaw = readPropertyValue(item, "byggeaar");

      return {
        id: `${PORTAL}:${id}`,
        portal: PORTAL,
        url,
        title: item.name,
        address: item.address?.streetAddress ?? null,
        postnr: item.address?.postalCode ?? null,
        kommune: item.address?.addressLocality ?? null,
        coordinates:
          item.geo?.latitude !== undefined && item.geo?.longitude !== undefined
            ? { lat: item.geo.latitude, lng: item.geo.longitude }
            : null,
        price: item.offers?.price ?? null,
        totalpris: parseNumber(totalprisRaw),
        fellesgjeld: parseNumber(fellesgjeldRaw),
        felleskostnad: null,
        area_prom: parseNumber(arealRaw),
        area_bra: null,
        bedrooms: parseNumber(soveromRaw),
        property_type,
        ownership_type,
        byggeår: parseNumber(byggeaarRaw),
        primary_image: image ?? null,
        visning_next: null,
        posted_at: item.datePosted ?? null,
        also_listed_on: [],
      };
    })
    .filter((l): l is ListingSummary => l !== null);

  return { listings, total_estimated };
}

export function hjemParseUrl(url: string): { nativeId: string } | null {
  if (typeof url !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)hjem\.no$/i.test(parsed.hostname)) return null;
  const nativeId = nativeIdFromUrl(parsed.pathname);
  return nativeId ? { nativeId } : null;
}

const DEFAULT_BASE_URL = "https://www.hjem.no";
const SEARCH_PATH = "/eiendommer-til-salgs";
const RENT_SEARCH_PATH = "/utleie";

const USER_AGENT = "Mozilla/5.0 (compatible; prospekt-mcp/0.1; +https://github.com/Heku-I/prospekt-mcp)";

function buildSearchUrl(baseUrl: string, criteria: SearchCriteria): string {
  const path = criteria.query_type === "rent" ? RENT_SEARCH_PATH : SEARCH_PATH;
  const url = new URL(path, baseUrl);
  if (criteria.price_min !== undefined) url.searchParams.set("price_min", String(criteria.price_min));
  if (criteria.price_max !== undefined) url.searchParams.set("price_max", String(criteria.price_max));
  if (criteria.area_min !== undefined) url.searchParams.set("area_min", String(criteria.area_min));
  if (criteria.area_max !== undefined) url.searchParams.set("area_max", String(criteria.area_max));
  if (criteria.bedrooms_min !== undefined) url.searchParams.set("bedrooms_min", String(criteria.bedrooms_min));
  for (const t of criteria.property_type ?? []) url.searchParams.append("boligtype", t);
  for (const o of criteria.ownership_type ?? []) url.searchParams.append("eierform", o);
  if (criteria.location?.kommune) for (const k of criteria.location.kommune) url.searchParams.append("kommune", k);
  if (criteria.location?.postnr) for (const p of criteria.location.postnr) url.searchParams.append("postnr", p);
  url.searchParams.set("sort", fromCanonicalSort(criteria.sort));
  url.searchParams.set("limit", String(criteria.limit));
  return url.toString();
}

export function createHjemAdapter(deps: {
  fetch?: typeof fetch;
  baseUrl?: string;
  rateLimitMinIntervalMs?: number;
}): PortalAdapter {
  const f = deps.fetch ?? fetch;
  const baseUrl = deps.baseUrl ?? DEFAULT_BASE_URL;
  const limiter = createRateLimiter({ minIntervalMs: deps.rateLimitMinIntervalMs ?? 1000 });

  async function gated<T>(fn: () => Promise<T>): Promise<T> {
    const wait = await limiter.next();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    return fn();
  }

  return {
    name: PORTAL,
    supportedSorts: HJEM_SUPPORTED_SORTS,

    async search(criteria) {
      const url = buildSearchUrl(baseUrl, criteria);
      return gated(async () => {
        const res = await httpFetch(url, {
          fetch: f,
          headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
          retries: 2,
          retryDelayMs: 500,
          timeoutMs: 10_000,
        });
        const body = await res.text();
        return parseHjemSearchHtml(body);
      });
    },

    async getDetails(_nativeId) {
      throw new Error("get_listing_details is not in M2; deferred to M3");
    },

    async resolveLocation(input) {
      // M1: pass-through. Hjem accepts kommune-name strings on its search URL.
      // M2 swaps in a static kommune lookup table.
      const out: string[] = [];
      if (input.kommune) out.push(...input.kommune);
      if (input.postnr) out.push(...input.postnr);
      return out;
    },

    parseUrl(url) {
      return hjemParseUrl(url);
    },

    async healthCheck() {
      try {
        const res = await f(baseUrl, { method: "GET", headers: { "user-agent": USER_AGENT } });
        return res.ok ? { ok: true } : { ok: false, reason: `${res.status} ${res.statusText}` };
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : String(err) };
      }
    },
  };
}
