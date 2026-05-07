import { z } from "zod";

const RegionEntrySchema = z.object({
  label: z.string(),
  kommuner: z.array(z.string()),
  include_regions: z.array(z.string()).optional(),
});

const FileSchema = z.object({
  version: z.string(),
  fetched_at: z.string(),
  source: z.object({
    name: z.string(),
    license: z.string().optional(),
    notes: z.string().optional(),
  }),
  regions: z.record(z.string(), RegionEntrySchema),
});

export type RegionEntry = z.infer<typeof RegionEntrySchema>;

export type RegionsData = {
  version: string;
  fetchedAt: string;
  regions: Map<string, RegionEntry>;
};

export type ResolveRegionResult = {
  kommuner: string[];
  unknown: string[];
};

export function loadRegions(input: unknown): RegionsData {
  const parsed = FileSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`regions: schema mismatch: ${parsed.error.message}`);
  }
  return {
    version: parsed.data.version,
    fetchedAt: parsed.data.fetched_at,
    regions: new Map(Object.entries(parsed.data.regions)),
  };
}

export function resolveRegion(data: RegionsData, regionKeys: string[]): ResolveRegionResult {
  const kommuner = new Set<string>();
  const unknown: string[] = [];
  const visited = new Set<string>();

  function visit(key: string): void {
    if (visited.has(key)) return;
    visited.add(key);
    const entry = data.regions.get(key);
    if (!entry) {
      unknown.push(key);
      return;
    }
    for (const k of entry.kommuner) kommuner.add(k);
    for (const inc of entry.include_regions ?? []) visit(inc);
  }

  for (const key of regionKeys) visit(key);

  return { kommuner: [...kommuner], unknown };
}
