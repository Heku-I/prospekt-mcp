import { z } from "zod";

const StationSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["t-bane", "bybane", "trikk", "train", "bus"]),
  lat: z.number(),
  lng: z.number(),
  lines: z.array(z.string()),
});

const FileSchema = z.object({
  version: z.string(),
  fetched_at: z.string(),
  source: z.object({ name: z.string(), url: z.string(), license: z.string() }),
  stations: z.array(StationSchema),
});

export type Station = z.infer<typeof StationSchema>;
export type TransitData = {
  version: string;
  fetchedAt: string;
  source: z.infer<typeof FileSchema>["source"];
  stations: Station[];
};

const RADII_METERS: Record<Station["kind"], number> = {
  "t-bane": 500,
  "bybane": 500,
  "trikk": 400,
  "train": 800,
  "bus": 400,
};

export function loadTransitStations(input: unknown): TransitData {
  const parsed = FileSchema.safeParse(input);
  if (!parsed.success) throw new Error(`transit: schema mismatch: ${parsed.error.message}`);
  return {
    version: parsed.data.version,
    fetchedAt: parsed.data.fetched_at,
    source: parsed.data.source,
    stations: parsed.data.stations,
  };
}

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function transitTagsForCoords(
  data: TransitData,
  coords: { lat: number; lng: number } | null,
): string[] {
  if (!coords) return [];
  const tags = new Set<string>();
  for (const s of data.stations) {
    const d = haversineMeters(coords, { lat: s.lat, lng: s.lng });
    if (d <= RADII_METERS[s.kind]) {
      tags.add(`near_${s.kind}`);
      tags.add("near_transit");
    }
  }
  return [...tags];
}

export function isStale(t: TransitData, asOf: Date = new Date()): boolean {
  const fetched = new Date(t.fetchedAt);
  const months = (asOf.getTime() - fetched.getTime()) / (1000 * 60 * 60 * 24 * 30);
  return months > 18;
}
