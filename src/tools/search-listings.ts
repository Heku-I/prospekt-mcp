// src/tools/search-listings.ts
import { z } from "zod";
import type { ToolDefinition } from "./types.js";
import { runSearch } from "../domain/search.js";
import { shapeListingSummary } from "../domain/response-shaping.js";
import { resolveRegion } from "../domain/regions.js";
import type { SearchCriteria, SourceWarning } from "../domain/types.js";

const PORTAL_ENUM = z.enum(["hjem", "finn", "tass"]);
const PROPERTY_TYPE = z.enum(["leilighet", "enebolig", "rekkehus", "tomannsbolig", "hytte", "tomt"]);
const OWNERSHIP_TYPE = z.enum(["selveier", "andel", "aksje"]);
const SORT = z.enum(["price_asc", "price_desc", "newest", "area_desc"]);

const searchListingsInput = z.object({
  query_type: z.enum(["buy", "rent"]),
  portals: z.array(PORTAL_ENUM).default(["hjem", "finn", "tass"]),
  location: z
    .object({
      kommune: z.union([z.string(), z.array(z.string())]).optional(),
      postnr: z.union([z.string(), z.array(z.string())]).optional(),
      kommune_exclude: z.union([z.string(), z.array(z.string())]).optional(),
      region: z.union([z.string(), z.array(z.string())]).optional(),
    })
    .optional(),
  price_min: z.number().int().nonnegative().optional(),
  price_max: z.number().int().nonnegative().optional(),
  area_min: z.number().int().nonnegative().optional(),
  area_max: z.number().int().nonnegative().optional(),
  bedrooms_min: z.number().int().nonnegative().optional(),
  property_type: z.array(PROPERTY_TYPE).optional(),
  ownership_type: z.array(OWNERSHIP_TYPE).optional(),
  sort: SORT.default("newest"),
  limit: z.number().int().min(1).max(100).default(20),
  response_mode: z.enum(["compact", "full"]).default("compact"),
});

type SearchListingsInput = z.infer<typeof searchListingsInput>;

type SearchListingsOutput = {
  listings: Record<string, unknown>[];
  per_portal_counts: Partial<Record<"hjem" | "finn" | "tass", number>>;
  total_estimated_pre_dedup: number;
  truncated: boolean;
  refine_hint: string | null;
  warnings: SourceWarning[];
};

function asArray(v: string | string[] | undefined): string[] | undefined {
  if (v === undefined) return undefined;
  return Array.isArray(v) ? v : [v];
}

export const searchListingsTool: ToolDefinition<SearchListingsInput, SearchListingsOutput> = {
  name: "search_listings",
  description:
    "Search live Norwegian property listings across hjem.no, finn.no, and tass.no. " +
    "Filter by location (kommune or postnr), price, area, type, ownership, and bedrooms. " +
    "Returns compact summaries by default; use response_mode='full' for richer per-listing data " +
    "(broker contact info, full descriptions). For details on a specific listing, use get_listing_details.",
  inputSchema: searchListingsInput as unknown as z.ZodType<SearchListingsInput>,
  async handler(input, ctx) {
    const criteria: SearchCriteria = {
      query_type: input.query_type,
      portals: input.portals,
      sort: input.sort,
      limit: input.limit,
    };
    if (input.location) {
      const loc: { kommune?: string[]; postnr?: string[] } = {};
      const k = asArray(input.location.kommune) ?? [];
      const p = asArray(input.location.postnr);

      const region = asArray(input.location.region);
      if (region && region.length > 0) {
        const resolved = resolveRegion(ctx.regions, region);
        for (const km of resolved.kommuner) k.push(km);
        if (resolved.unknown.length > 0) {
          ctx.logger.warn("region_resolution_unknown", { unknown: resolved.unknown });
        }
      }

      if (k.length > 0) loc.kommune = [...new Set(k.map((s) => s.toLowerCase()))];
      if (p) loc.postnr = p;
      if (Object.keys(loc).length > 0) criteria.location = loc;
      const kx = asArray(input.location.kommune_exclude);
      if (kx && kx.length > 0) criteria.kommune_exclude = kx;
    }
    if (input.price_min !== undefined) criteria.price_min = input.price_min;
    if (input.price_max !== undefined) criteria.price_max = input.price_max;
    if (input.area_min !== undefined) criteria.area_min = input.area_min;
    if (input.area_max !== undefined) criteria.area_max = input.area_max;
    if (input.bedrooms_min !== undefined) criteria.bedrooms_min = input.bedrooms_min;
    if (input.property_type) criteria.property_type = input.property_type;
    if (input.ownership_type) criteria.ownership_type = input.ownership_type;

    const result = await runSearch(criteria, ctx.gates);
    ctx.logger.info("tool_search_listings", {
      requested: input.portals,
      counts: result.per_portal_counts,
      truncated: result.truncated,
    });

    return {
      listings: result.listings.map((l) => shapeListingSummary(l, input.response_mode)),
      per_portal_counts: result.per_portal_counts,
      total_estimated_pre_dedup: result.total_estimated_pre_dedup,
      truncated: result.truncated,
      refine_hint: result.refine_hint,
      warnings: result.warnings,
    };
  },
};
