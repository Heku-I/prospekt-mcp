import { z } from "zod";
import type { PropertyType } from "./types.js";

const RecordSchema = z.object({
  kommune_code: z.string().optional(),
  kommune_name: z.string().optional(),
  fylke_code: z.string().optional(),
  fylke_name: z.string().optional(),
  property_type: z.string(),
  granularity: z.enum(["kommune", "postnr", "fylke"]),
  median_price_per_m2: z.number().int().positive(),
  p25_price_per_m2: z.number().int().positive(),
  p75_price_per_m2: z.number().int().positive(),
  n_observations: z.number().int().nonnegative(),
});

const FileSchema = z.object({
  version: z.string(),
  fetched_at: z.string(),
  source: z.object({
    name: z.string(),
    table_id: z.string(),
    url: z.string(),
    license: z.string(),
    period: z.string(),
  }),
  data: z.record(z.string(), RecordSchema),
});

export type MarketRefRecord = z.infer<typeof RecordSchema>;
export type MarketReferenceFile = z.infer<typeof FileSchema>;

export type MarketReference = {
  version: string;
  fetchedAt: string;
  source: MarketReferenceFile["source"];
  entries: Map<string, MarketRefRecord>;
};

export type LookupQuery = {
  kommuneCode?: string;
  fylkeCode?: string;
  propertyType: PropertyType;
};

export type LookupResult = {
  found: boolean;
  ref: MarketRefRecord | null;
  notes: string | null;
};

export function loadMarketReference(input: unknown): MarketReference {
  const parsed = FileSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`market-reference: schema mismatch: ${parsed.error.message}`);
  }
  return {
    version: parsed.data.version,
    fetchedAt: parsed.data.fetched_at,
    source: parsed.data.source,
    entries: new Map(Object.entries(parsed.data.data)),
  };
}

export function lookupMarketReference(ref: MarketReference, q: LookupQuery): LookupResult {
  if (q.kommuneCode) {
    const key = `${q.kommuneCode}:${q.propertyType}`;
    const hit = ref.entries.get(key);
    if (hit) return { found: true, ref: hit, notes: null };
  }
  if (q.fylkeCode) {
    const key = `fylke_${q.fylkeCode}:${q.propertyType}`;
    const hit = ref.entries.get(key);
    if (hit) return { found: true, ref: hit, notes: "fallback to fylke; kommune-level unavailable" };
  }
  return { found: false, ref: null, notes: `no reference for ${q.kommuneCode ?? q.fylkeCode ?? "unknown"} / ${q.propertyType}` };
}

export function isStale(ref: MarketReference, asOf: Date = new Date()): boolean {
  const fetched = new Date(ref.fetchedAt);
  const months = (asOf.getTime() - fetched.getTime()) / (1000 * 60 * 60 * 24 * 30);
  return months > 6;
}
