/**
 * Finn portal adapter — parser and URL parser.
 *
 * Search: hits Finn's internal Remix Single Fetch endpoint. Endpoint URL and
 * response shape verified live on 2026-05-04. See _private/finn-research-notes.md.
 *
 * The full PortalAdapter (createFinnAdapter) is added in Task 7.
 */
import type { ListingSummary, PortalName, SearchCriteria } from "../domain/types.js";
import type { PortalAdapter, SearchResult } from "./types.js";
import { decodeTurboStream } from "./finn-decoder.js";
import {
  toCanonicalOwnershipType,
  toCanonicalPropertyType,
  FINN_SUPPORTED_SORTS,
  fromCanonicalSort,
  toFinnOwnershipType,
  toFinnPropertyType,
} from "./finn-mapping.js";
import { httpFetch } from "../infra/http.js";
import { createRateLimiter } from "../infra/rate-limiter.js";
import { resolveFinnKommuneCode } from "./finn-kommune-codes.js";

const PORTAL: PortalName = "finn";

type FinnDoc = {
  id?: string;
  ad_id?: string | number;
  heading?: string;
  location?: string;
  coordinates?: { lat?: number; lon?: number; accuracy?: number };
  price_suggestion?: { amount?: number };
  price_total?: { amount?: number };
  price_shared_cost?: { amount?: number };
  area_range?: { size_from?: number; size_to?: number };
  number_of_bedrooms?: number;
  owner_type_description?: string;
  property_type_description?: string;
  image?: { url?: string };
  image_urls?: string[];
  canonical_url?: string;
  timestamp?: number;
  viewing_times?: string[];
  local_area_name?: string;
};

type FinnSearchPayload = {
  docs?: FinnDoc[];
  metadata?: { result_size?: { match_count?: number } };
};

/** Splits "Bygdøy allé 12, Oslo" → { address: "Bygdøy allé 12", kommune: "Oslo" } on the LAST `, `. */
function splitLocation(loc: string | undefined): { address: string | null; kommune: string | null } {
  if (!loc) return { address: null, kommune: null };
  const idx = loc.lastIndexOf(", ");
  if (idx < 0) return { address: null, kommune: loc.trim() };
  return {
    address: loc.slice(0, idx).trim(),
    kommune: loc.slice(idx + 2).trim(),
  };
}

/** Unwraps the response root. Accepts either a raw Turbo-Stream array OR a pre-decoded object. */
function unwrap(json: unknown): FinnSearchPayload {
  let decoded: unknown = json;
  if (Array.isArray(json)) {
    decoded = decodeTurboStream(json);
  }
  if (decoded === null || typeof decoded !== "object") return {};

  // The root may have one wrapping key (the Remix route name) — drill into the first value if present.
  const obj = decoded as Record<string, unknown>;

  // Look for a `data.results` shape, optionally nested under one extra route-name key
  const findPayload = (o: unknown): FinnSearchPayload | null => {
    if (o === null || typeof o !== "object") return null;
    const r = o as Record<string, unknown>;
    if (r.data && typeof r.data === "object") {
      const d = r.data as Record<string, unknown>;
      if (d.results && typeof d.results === "object") return d.results as FinnSearchPayload;
    }
    return null;
  };

  let payload = findPayload(obj);
  if (payload) return payload;

  // Try one level down (skip the route-name wrapping key)
  for (const v of Object.values(obj)) {
    payload = findPayload(v);
    if (payload) return payload;
  }

  // Fallback: assume the root is already the payload (some test fixtures may pass it directly)
  return obj as FinnSearchPayload;
}

export function parseFinnSearchJson(json: unknown): SearchResult {
  const payload = unwrap(json);
  const docs: FinnDoc[] = Array.isArray(payload?.docs) ? payload.docs! : [];
  const total_estimated = payload?.metadata?.result_size?.match_count ?? 0;

  const listings: ListingSummary[] = docs
    .map((doc): ListingSummary | null => {
      const ad_id = doc.ad_id !== undefined ? String(doc.ad_id) : (doc.id ?? null);
      const url = doc.canonical_url ?? null;
      if (!ad_id || !url || !doc.heading) return null;

      const { address, kommune } = splitLocation(doc.location);
      const property_type = toCanonicalPropertyType(doc.property_type_description);
      const ownership_type = toCanonicalOwnershipType(doc.owner_type_description);

      const area_prom = (() => {
        const a = doc.area_range;
        if (!a || a.size_from === undefined) return null;
        if (a.size_to === undefined || a.size_to === a.size_from) return a.size_from;
        return (a.size_from + a.size_to) / 2;
      })();

      const coordinates =
        doc.coordinates?.lat !== undefined && doc.coordinates?.lon !== undefined
          ? { lat: doc.coordinates.lat, lng: doc.coordinates.lon }
          : null;

      return {
        id: `${PORTAL}:${ad_id}`,
        portal: PORTAL,
        url,
        title: doc.heading,
        address,
        postnr: null,
        kommune,
        coordinates,
        price: doc.price_suggestion?.amount ?? null,
        totalpris: doc.price_total?.amount ?? null,
        fellesgjeld: null,
        felleskostnad: doc.price_shared_cost?.amount ?? null,
        area_prom,
        area_bra: null,
        bedrooms: doc.number_of_bedrooms ?? null,
        property_type,
        ownership_type,
        byggeår: null,
        primary_image: doc.image?.url ?? null,
        visning_next: doc.viewing_times?.[0] ?? null,
        posted_at: doc.timestamp !== undefined ? new Date(doc.timestamp).toISOString() : null,
        also_listed_on: [],
      };
    })
    .filter((l): l is ListingSummary => l !== null);

  return { listings, total_estimated };
}

export function finnParseUrl(url: string): { nativeId: string } | null {
  if (typeof url !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)finn\.no$/i.test(parsed.hostname)) return null;
  const finnkode = parsed.searchParams.get("finnkode");
  if (!finnkode) return null;
  return { nativeId: finnkode };
}

const DEFAULT_BASE_URL = "https://www.finn.no";
const SEARCH_PATH = "/realestate/homes/search.html.data";
const REMIX_ROUTE = "routes/realestate+/_search+/$subvertical.search[.html]";

const USER_AGENT = "Mozilla/5.0 (compatible; prospekt-mcp/0.1; +https://github.com/Heku-I/prospekt-mcp)";

function buildSearchUrl(baseUrl: string, criteria: SearchCriteria): string {
  const url = new URL(SEARCH_PATH, baseUrl);

  url.searchParams.set("_routes", REMIX_ROUTE);

  if (criteria.location?.kommune) {
    for (const k of criteria.location.kommune) {
      const code = resolveFinnKommuneCode(k);
      if (code) url.searchParams.append("location", code);
    }
  }
  if (criteria.location?.postnr) {
    for (const p of criteria.location.postnr) url.searchParams.append("postal_code", p);
  }

  if (criteria.price_min !== undefined) url.searchParams.set("price_from", String(criteria.price_min));
  if (criteria.price_max !== undefined) url.searchParams.set("price_to", String(criteria.price_max));
  if (criteria.area_min !== undefined) url.searchParams.set("area_from", String(criteria.area_min));
  if (criteria.area_max !== undefined) url.searchParams.set("area_to", String(criteria.area_max));
  if (criteria.bedrooms_min !== undefined) url.searchParams.set("bedrooms_from", String(criteria.bedrooms_min));

  for (const t of criteria.property_type ?? []) {
    const code = toFinnPropertyType(t);
    if (code !== null) url.searchParams.append("property_type", code);
  }
  for (const o of criteria.ownership_type ?? []) {
    url.searchParams.append("ownership_type", toFinnOwnershipType(o));
  }

  url.searchParams.set("sort", fromCanonicalSort(criteria.sort));
  return url.toString();
}

export function createFinnAdapter(deps: {
  fetch?: typeof fetch;
  baseUrl?: string;
  rateLimitMinIntervalMs?: number;
}): PortalAdapter {
  const f = deps.fetch ?? fetch;
  const baseUrl = deps.baseUrl ?? DEFAULT_BASE_URL;
  const limiter = createRateLimiter({ minIntervalMs: deps.rateLimitMinIntervalMs ?? 1500 });

  async function gated<T>(fn: () => Promise<T>): Promise<T> {
    const wait = await limiter.next();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    return fn();
  }

  return {
    name: PORTAL,
    supportedSorts: FINN_SUPPORTED_SORTS,

    async search(criteria): Promise<SearchResult> {
      const url = buildSearchUrl(baseUrl, criteria);
      return gated(async () => {
        const res = await httpFetch(url, {
          fetch: f,
          headers: { "user-agent": USER_AGENT, accept: "*/*" },
          retries: 2,
          retryDelayMs: 500,
          timeoutMs: 10_000,
        });
        const text = await res.text();
        const json = JSON.parse(text);
        return parseFinnSearchJson(json);
      });
    },

    async getDetails(_nativeId) {
      throw new Error("get_listing_details is not in M2; deferred to M3");
    },

    async resolveLocation(input) {
      const out: string[] = [];
      if (input.kommune) {
        for (const k of input.kommune) {
          const code = resolveFinnKommuneCode(k);
          if (code) out.push(code);
        }
      }
      if (input.postnr) out.push(...input.postnr);
      return out;
    },

    parseUrl(url) {
      return finnParseUrl(url);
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
