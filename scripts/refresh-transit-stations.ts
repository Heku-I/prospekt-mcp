/**
 * Refreshes data/transit-stations.json from Entur Journey Planner GraphQL API.
 *
 * Uses the journey planner v3 GraphQL endpoint (open, no key needed beyond ET-Client-Name):
 *   https://api.entur.io/journey-planner/v3/graphql
 *
 * Scope (v0.2): Oslo T-bane + Trikk, Bergen Bybane, major rail stations,
 * and major bus terminals in Oslo / Bergen / Trondheim / Stavanger.
 *
 * License: Data from Entur under NLOD-compatible terms.
 */
import { writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule } from "./_lib/is-main-module.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");

const ENDPOINT = "https://api.entur.io/journey-planner/v3/graphql";
const CLIENT_NAME = "hekurani-prospektmcp";
const USER_AGENT = "prospekt-mcp/0.2 (+https://github.com/Heku-I/prospekt-mcp)";

// ---------------------------------------------------------------------------
// GraphQL helpers
// ---------------------------------------------------------------------------

async function fetchBbox(
  minLat: number,
  minLng: number,
  maxLat: number,
  maxLng: number,
): Promise<RawStop[]> {
  const query = `{
    stopPlacesByBbox(
      minimumLatitude: ${minLat},
      minimumLongitude: ${minLng},
      maximumLatitude: ${maxLat},
      maximumLongitude: ${maxLng},
      filterByInUse: true
    ) {
      id
      name
      latitude
      longitude
      transportMode
      quays {
        lines { publicCode }
      }
    }
  }`;

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ET-Client-Name": CLIENT_NAME,
      "User-Agent": USER_AGENT,
      "Accept": "application/json",
    },
    body: JSON.stringify({ query }),
  });

  if (!res.ok) {
    throw new Error(`Entur ${res.status}: ${await res.text()}`);
  }

  const json = await res.json() as {
    data?: { stopPlacesByBbox: RawStop[] };
    errors?: Array<{ message: string }>;
  };

  if (json.errors && json.errors.length > 0) {
    throw new Error(`Entur GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  return json.data?.stopPlacesByBbox ?? [];
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RawStop {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  transportMode: string | string[] | null;
  quays?: Array<{ lines?: Array<{ publicCode: string }> }>;
}

interface Station {
  id: string;
  name: string;
  kind: "t-bane" | "bybane" | "trikk" | "train" | "bus";
  lat: number;
  lng: number;
  lines: string[];
}

// ---------------------------------------------------------------------------
// Regions to query (bounding boxes)
// ---------------------------------------------------------------------------

const REGIONS: Array<{
  label: string;
  city: "oslo" | "bergen" | "trondheim" | "stavanger";
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}> = [
  // Oslo: split into west, central, east to capture full T-bane + Trikk network
  {
    label: "Oslo west (Kolsås/Røa/Sognsvann lines)",
    city: "oslo",
    minLat: 59.85, minLng: 10.55,
    maxLat: 59.98, maxLng: 10.76,
  },
  {
    label: "Oslo central (city centre + inner ring)",
    city: "oslo",
    minLat: 59.88, minLng: 10.68,
    maxLat: 59.97, maxLng: 10.82,
  },
  {
    label: "Oslo east (Furuset/Ellingsrud/Mortensensgate lines)",
    city: "oslo",
    minLat: 59.87, minLng: 10.82,
    maxLat: 59.97, maxLng: 10.95,
  },
  // Bergen: covers Bybane from Byparken to Bergen lufthavn + Fyllingsdalen
  {
    label: "Bergen (Bybane + city)",
    city: "bergen",
    minLat: 60.27, minLng: 5.18,
    maxLat: 60.42, maxLng: 5.45,
  },
  // Trondheim: city centre + major stations (includes rail + tram)
  {
    label: "Trondheim",
    city: "trondheim",
    minLat: 63.38, minLng: 10.33,
    maxLat: 63.47, maxLng: 10.48,
  },
  // Stavanger: city centre
  {
    label: "Stavanger",
    city: "stavanger",
    minLat: 58.94, minLng: 5.68,
    maxLat: 59.05, maxLng: 5.80,
  },
];

// ---------------------------------------------------------------------------
// Transformation
// ---------------------------------------------------------------------------

function toModes(raw: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return [raw];
}

function classifyStation(stop: RawStop, city: string): Station | null {
  const modes = toModes(stop.transportMode);
  const nameLower = (stop.name ?? "").toLowerCase();

  const hasMetro = modes.includes("metro");
  const hasTram = modes.includes("tram");
  const hasRail = modes.includes("rail");
  // Bus terminal: named "terminal", "busstasjon", or "rutebilstasjon" — major hubs only
  const isBusTerminal =
    modes.includes("bus") &&
    !hasMetro && !hasTram && !hasRail &&
    (
      nameLower.includes("terminal") ||
      nameLower.includes("busstasjon") ||
      nameLower.includes("rutebilstasjon")
    );

  if (!hasMetro && !hasTram && !hasRail && !isBusTerminal) return null;

  let kind: Station["kind"];
  if (hasMetro) {
    kind = "t-bane";
  } else if (hasTram) {
    // Bergen Bybane tagged tram; all other tram is Oslo Trikk or Trondheim
    kind = city === "bergen" ? "bybane" : "trikk";
  } else if (hasRail) {
    kind = "train";
  } else {
    kind = "bus";
  }

  const lines = [
    ...new Set(
      (stop.quays?.flatMap((q) => q.lines?.map((l) => l.publicCode) ?? []) ?? [])
        .filter((code): code is string => typeof code === "string"),
    ),
  ];

  return {
    id: stop.id,
    name: stop.name,
    kind,
    lat: stop.latitude,
    lng: stop.longitude,
    lines,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function refreshTransitStations(): Promise<void> {
  console.log("transit-stations: fetching from Entur Journey Planner v3…");

  const seen = new Set<string>();
  const stations: Station[] = [];

  for (const region of REGIONS) {
    console.log(`  → ${region.label}`);
    const stops = await fetchBbox(
      region.minLat,
      region.minLng,
      region.maxLat,
      region.maxLng,
    );

    for (const stop of stops) {
      if (seen.has(stop.id)) continue;
      seen.add(stop.id);

      const station = classifyStation(stop, region.city);
      if (station) stations.push(station);
    }
  }

  // Summary
  const byKind: Record<string, number> = {};
  for (const s of stations) byKind[s.kind] = (byKind[s.kind] ?? 0) + 1;
  console.log(
    `transit-stations: ${stations.length} stations total — ${Object.entries(byKind).map(([k, v]) => `${k}:${v}`).join(", ")}`,
  );

  const output = {
    version: "entur_2026_05",
    fetched_at: new Date().toISOString(),
    source: {
      name: "Entur Stop Place Register",
      url: "https://api.entur.io/stop-places/v1/graphql",
      license: "NLOD-compatible",
    },
    stations,
  };

  await writeFile(
    join(ROOT, "data", "transit-stations.json"),
    JSON.stringify(output, null, 2) + "\n",
  );

  console.log("transit-stations: wrote data/transit-stations.json");
}

if (isMainModule(import.meta.url)) {
  refreshTransitStations().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
