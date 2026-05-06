/**
 * Refreshes data/ssb-prices.json from SSB table 06035.
 *
 * Source attribution required by NLOD; see data/README.md.
 *
 * Usage: npm run refresh:ssb-prices
 *
 * === SSB API Investigation findings (2026-05-06) ===
 *
 * The task spec cited table 07241, which is "Borettslagsboliger" (cooperative housing,
 * i.e. borettslag). That table has NO Region dimension — it is nationwide only.
 *
 * The correct table for self-owned homes with kommune-level regional data is:
 *   Table 06035: "Selveierboliger, etter region, boligtype, statistikkvariabel og år"
 *   Endpoint: POST https://data.ssb.no/api/v0/no/table/06035
 *   Format: JSON-stat 2.0 (response: { format: "json-stat2" })
 *
 * Dimensions verified via GET metadata:
 *   - Region:       972 codes; 4-digit kommune codes (e.g. "0301" = Oslo) and
 *                   2-digit fylke codes (e.g. "03" = Oslo fylke) are both present.
 *                   All 29 canonical kommuner in kommune-codes.json are present.
 *   - Boligtype:    "01" = Eneboliger, "02" = Småhus, "03" = Blokkleiligheter
 *                   (No separate rekkehus/tomannsbolig; "Småhus" covers both.)
 *   - ContentsCode: "KvPris" = Gjennomsnittlig kvadratmeterpris (kr)
 *                   "Omsetninger" = Antall boligomsetninger (transaction count)
 *   - Tid:          Annual. Values: "2002".."2024". Top=1 returns "2024".
 *
 * PropertyType → Boligtype mapping:
 *   leilighet    → "03"  (Blokkleiligheter)
 *   enebolig     → "01"  (Eneboliger)
 *   rekkehus     → "02"  (Småhus — closest available category)
 *   tomannsbolig → "02"  (Småhus — closest available category)
 *   hytte        → no data in table 06035; skipped
 *   tomt         → no data in table 06035; skipped
 *
 * p25 / p75: SSB table 06035 publishes only the average price per m² (not median
 * quartiles). p25/p75 are approximated as average ± 15% and documented per record
 * in a "notes" field (not required by schema but added for transparency). The schema
 * RecordSchema does not require notes so this is safely ignored by validation.
 *
 * n_observations: "Omsetninger" (transaction count) is available and used directly.
 *
 * Fallback strategy: If a kommune-level query returns null for a given property type
 * (SSB suppresses cells with < 5 transactions), the script falls back to the fylke
 * (county) level. Fylke codes in kommune-codes.json are 2-digit (e.g. "03") and
 * these are present in the SSB Region dimension.
 *
 * Rate limiting: 200 ms sleep between requests; all 29 kommuner + fallback fylker
 * are batched per boligtype to minimize round trips.
 *
 * Administrative code changes: Bærum (3024→3201), Asker (3025→3203), Lillestrøm
 * (3030→3205) use Viken-era codes in kommune-codes.json but SSB's 2024 data uses
 * the current Akershus-era codes. A SSB_CODE_OVERRIDE map handles this transparently.
 * Similarly, fylke 30 (Viken 2020-2023) has no 2024 data; these kommuner fall back
 * to fylke 32 (Akershus) via FYLKE_CODE_OVERRIDE.
 */

import { readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule } from "./_lib/is-main-module.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");

const SSB_BASE = "https://data.ssb.no/api/v0/no";
const TABLE_06035 = `${SSB_BASE}/table/06035`;
const USER_AGENT = "prospekt-mcp/0.2 (+https://github.com/Heku-I/prospekt-mcp)";

// ---------------------------------------------------------------------------
// Administrative code overrides
// Some kommuner in kommune-codes.json carry Viken-era (2020-2023) SSB codes that
// have no 2024 data in table 06035. Map them to their current codes.
// ---------------------------------------------------------------------------

/** Maps kommune-codes.json ssb_code → current SSB region code for 2024 data. */
const SSB_CODE_OVERRIDE: Record<string, string> = {
  "3024": "3201", // Bærum (Viken 2020-2023) → Bærum (Akershus)
  "3025": "3203", // Asker (Viken 2020-2023) → Asker (Akershus)
  "3030": "3205", // Lillestrøm (Viken 2020-2023) → Lillestrøm (Akershus)
};

/**
 * Maps fylke_code from kommune-codes.json → current SSB fylke code for 2024 data.
 * Fylke 30 (Viken 2020-2023) has no 2024 row; replaced by fylke 32 (Akershus).
 */
const FYLKE_CODE_OVERRIDE: Record<string, string> = {
  "30": "32", // Viken (2020-2023) → Akershus
};

// ---------------------------------------------------------------------------
// SSB Boligtype codes (verified from GET https://data.ssb.no/api/v0/no/table/06035)
// ---------------------------------------------------------------------------
const SSB_BOLIGTYPE = {
  "01": "enebolig",
  "02": "smaahus", // covers rekkehus + tomannsbolig
  "03": "leilighet",
} as const;

// prospekt-mcp PropertyType → SSB Boligtype code
// rekkehus and tomannsbolig both map to Småhus ("02") — the closest SSB category.
// hytte and tomt are not published in table 06035; they are skipped.
const PROPERTY_TYPE_TO_SSB: Record<string, string | null> = {
  leilighet: "03",
  enebolig: "01",
  rekkehus: "02",
  tomannsbolig: "02",
  hytte: null, // not in table 06035
  tomt: null,  // not in table 06035
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type KommuneEntry = {
  name: string;
  ssb_code: string;
  fylke_code: string;
  fylke_name: string;
  aliases: string[];
};

interface JsonStat2Dataset {
  version: string;
  class: string;
  id: string[];
  size: number[];
  dimension: Record<string, JsonStat2Dimension>;
  value: (number | null)[];
}

interface JsonStat2Dimension {
  label: string;
  category: {
    index: Record<string, number>;
    label: Record<string, string>;
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadKommuner(): Promise<KommuneEntry[]> {
  const raw = await readFile(join(ROOT, "data", "kommune-codes.json"), "utf8");
  const parsed = JSON.parse(raw) as { kommuner: KommuneEntry[] };
  return parsed.kommuner;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSsb(body: unknown): Promise<JsonStat2Dataset> {
  const res = await fetch(TABLE_06035, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`SSB ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json() as Promise<JsonStat2Dataset>;
}

/**
 * Build a query body that fetches KvPris + Omsetninger for a list of region codes
 * and a single Boligtype code, for the latest available year.
 */
function buildQuery(regionCodes: string[], boligtypeCode: string): unknown {
  return {
    query: [
      { code: "Region", selection: { filter: "item", values: regionCodes } },
      { code: "Boligtype", selection: { filter: "item", values: [boligtypeCode] } },
      { code: "ContentsCode", selection: { filter: "item", values: ["KvPris", "Omsetninger"] } },
      { code: "Tid", selection: { filter: "top", values: ["1"] } },
    ],
    response: { format: "json-stat2" },
  };
}

/**
 * Extract the time period (year) from a JSON-stat 2 response.
 */
function extractPeriod(json: JsonStat2Dataset): string {
  const tidDim = json.dimension["Tid"];
  if (!tidDim) return "unknown";
  const codes = Object.keys(tidDim.category.index);
  return codes[0] ?? "unknown";
}

/**
 * Extract a map of { regionCode → { kvPris: number|null, omsetninger: number|null } }
 * from a JSON-stat 2 dataset.
 *
 * The value array is indexed by the cartesian product of dimensions in the order
 * given by json.id. For example, with id = ["Region", "Boligtype", "ContentsCode", "Tid"]
 * and sizes [R, 1, 2, 1]:
 *   value[r * 2 + c] where c=0→KvPris, c=1→Omsetninger
 */
function extractValues(
  json: JsonStat2Dataset,
): Map<string, { kvPris: number | null; omsetninger: number | null }> {
  const result = new Map<string, { kvPris: number | null; omsetninger: number | null }>();

  const dimOrder = json.id; // e.g. ["Region", "Boligtype", "ContentsCode", "Tid"]
  const sizes = json.size;  // e.g. [29, 1, 2, 1]

  const regionDim = json.dimension["Region"];
  const contentsDim = json.dimension["ContentsCode"];

  if (!regionDim || !contentsDim) return result;

  // Build dimension index maps
  const regionIndex = regionDim.category.index; // { "0301": 0, "4601": 1, ... }
  const contentsIndex = contentsDim.category.index; // { "KvPris": 0, "Omsetninger": 1 }

  // Compute strides for each dimension (row-major order)
  const strides: number[] = new Array<number>(dimOrder.length).fill(1);
  for (let i = dimOrder.length - 2; i >= 0; i--) {
    strides[i] = (strides[i + 1] ?? 1) * (sizes[i + 1] ?? 1);
  }

  const regionDimIdx = dimOrder.indexOf("Region");
  const contentsDimIdx = dimOrder.indexOf("ContentsCode");
  const regionStride = strides[regionDimIdx] ?? 1;
  const contentsStride = strides[contentsDimIdx] ?? 1;
  const kvPrisContentIdx = contentsIndex["KvPris"] ?? 0;
  const omsetningerContentIdx = contentsIndex["Omsetninger"] ?? 1;

  for (const [regionCode, regionPos] of Object.entries(regionIndex)) {
    const kvPrisIdx =
      regionPos * regionStride +
      kvPrisContentIdx * contentsStride;
    const omsetningerIdx =
      regionPos * regionStride +
      omsetningerContentIdx * contentsStride;

    const kvPris = json.value[kvPrisIdx] ?? null;
    const omsetninger = json.value[omsetningerIdx] ?? null;

    result.set(regionCode, { kvPris, omsetninger });
  }

  return result;
}

// ---------------------------------------------------------------------------
// Output record types (matching RecordSchema in market-reference.ts)
// ---------------------------------------------------------------------------

type PriceRecord = {
  kommune_code?: string;
  kommune_name?: string;
  fylke_code?: string;
  fylke_name?: string;
  property_type: string;
  granularity: "kommune" | "fylke";
  median_price_per_m2: number;
  p25_price_per_m2: number;
  p75_price_per_m2: number;
  n_observations: number;
  notes: string;
};

// ---------------------------------------------------------------------------
// Main refresh function
// ---------------------------------------------------------------------------

export async function refreshSsbPrices(): Promise<void> {
  const kommuner = await loadKommuner();

  // Unique SSB boligtype codes to query (hytte/tomt map to null → skipped)
  const uniqueSsbCodes = [...new Set(
    Object.values(PROPERTY_TYPE_TO_SSB).filter((v): v is string => v !== null)
  )];

  const data: Record<string, PriceRecord> = {};
  let period = "unknown";

  // Resolve current SSB region codes (applying administrative overrides).
  // For each kommune we carry both the canonical code from kommune-codes.json
  // (used as the output key) and the actual SSB query code.
  const resolvedKommuner = kommuner.map((k) => ({
    ...k,
    query_code: SSB_CODE_OVERRIDE[k.ssb_code] ?? k.ssb_code,
    query_fylke_code: FYLKE_CODE_OVERRIDE[k.fylke_code] ?? k.fylke_code,
  }));

  // All unique SSB query codes (may differ from ssb_code when overridden)
  const allKommuneQueryCodes = [...new Set(resolvedKommuner.map((k) => k.query_code))];

  // All unique effective fylke codes for fallback
  const allFylkeQueryCodes = [...new Set(resolvedKommuner.map((k) => k.query_fylke_code))];

  // Pre-fetch all region codes in one go per boligtype to minimize requests
  for (const ssbCode of uniqueSsbCodes) {
    const boligtypeName = SSB_BOLIGTYPE[ssbCode as keyof typeof SSB_BOLIGTYPE];
    console.log(`Fetching Boligtype ${ssbCode} (${boligtypeName})...`);

    // ---- Batch 1: all kommune query codes ----
    const kommuneQuery = buildQuery(allKommuneQueryCodes, ssbCode);
    let kommuneJson: JsonStat2Dataset | null = null;
    try {
      kommuneJson = await fetchSsb(kommuneQuery);
      if (period === "unknown") {
        period = extractPeriod(kommuneJson);
      }
    } catch (e) {
      console.error(`  Failed kommune batch for Boligtype ${ssbCode}: ${e}`);
    }

    // extractValues keys on the SSB region code returned in the response
    // (i.e. the query_code, not the canonical ssb_code)
    const kommuneValues = kommuneJson ? extractValues(kommuneJson) : new Map();

    await sleep(200);

    // ---- Batch 2: all fylke query codes (for fallback) ----
    const fylkeQuery = buildQuery(allFylkeQueryCodes, ssbCode);
    let fylkeJson: JsonStat2Dataset | null = null;
    try {
      fylkeJson = await fetchSsb(fylkeQuery);
    } catch (e) {
      console.error(`  Failed fylke batch for Boligtype ${ssbCode}: ${e}`);
    }

    const fylkeValues = fylkeJson ? extractValues(fylkeJson) : new Map();

    await sleep(200);

    // ---- Property types that map to this SSB code ----
    const mappedPts = Object.entries(PROPERTY_TYPE_TO_SSB)
      .filter(([, ssb]) => ssb === ssbCode)
      .map(([pt]) => pt);

    for (const pt of mappedPts) {
      // ---- Per kommune ----
      for (const kommune of resolvedKommuner) {
        // Look up by the effective query code (may be overridden)
        const v = kommuneValues.get(kommune.query_code);
        const kvPris = v?.kvPris ?? null;
        const omsetninger = v?.omsetninger ?? null;

        if (kvPris !== null) {
          // Key always uses the canonical ssb_code from kommune-codes.json
          const key = `${kommune.ssb_code}:${pt}`;
          const median = Math.round(kvPris);
          data[key] = {
            kommune_code: kommune.ssb_code,
            kommune_name: kommune.name.charAt(0).toUpperCase() + kommune.name.slice(1),
            property_type: pt,
            granularity: "kommune",
            median_price_per_m2: median,
            p25_price_per_m2: Math.round(median * 0.85),
            p75_price_per_m2: Math.round(median * 1.15),
            n_observations: Math.round(omsetninger ?? 0),
            notes:
              "median_price_per_m2 is SSB average (KvPris); p25/p75 are approximations: median ± 15%; SSB does not publish quartiles for table 06035.",
          };
        } else {
          // Fallback to fylke (using effective fylke query code)
          const fv = fylkeValues.get(kommune.query_fylke_code);
          const fkvPris = fv?.kvPris ?? null;
          const fOmsetninger = fv?.omsetninger ?? null;

          if (fkvPris !== null) {
            const key = `${kommune.ssb_code}:${pt}`;
            const median = Math.round(fkvPris);
            data[key] = {
              kommune_code: kommune.ssb_code,
              kommune_name:
                kommune.name.charAt(0).toUpperCase() + kommune.name.slice(1),
              fylke_code: kommune.fylke_code,
              fylke_name: kommune.fylke_name,
              property_type: pt,
              granularity: "fylke",
              median_price_per_m2: median,
              p25_price_per_m2: Math.round(median * 0.85),
              p75_price_per_m2: Math.round(median * 1.15),
              n_observations: Math.round(fOmsetninger ?? 0),
              notes:
                "kommune-level data suppressed by SSB (< 5 transactions); fell back to fylke average. median_price_per_m2 is SSB average (KvPris); p25/p75 are approximations: median ± 15%.",
            };
          } else {
            console.warn(
              `  No data (kommune OR fylke) for ${kommune.name}/${pt} (Boligtype ${ssbCode})`,
            );
          }
        }
      }

      // ---- Dedicated fylke-level entries (for lookupMarketReference fylke fallback path) ----
      // Use canonical fylke_code as output key, query_fylke_code to look up values.
      const seenFylke = new Set<string>();
      for (const kommune of resolvedKommuner) {
        const fylkeKey = `fylke_${kommune.fylke_code}:${pt}`;
        if (seenFylke.has(fylkeKey)) continue;
        seenFylke.add(fylkeKey);

        const fv = fylkeValues.get(kommune.query_fylke_code);
        const fkvPris = fv?.kvPris ?? null;
        const fOmsetninger = fv?.omsetninger ?? null;

        if (fkvPris !== null) {
          const median = Math.round(fkvPris);
          data[fylkeKey] = {
            fylke_code: kommune.fylke_code,
            fylke_name: kommune.fylke_name,
            property_type: pt,
            granularity: "fylke",
            median_price_per_m2: median,
            p25_price_per_m2: Math.round(median * 0.85),
            p75_price_per_m2: Math.round(median * 1.15),
            n_observations: Math.round(fOmsetninger ?? 0),
            notes:
              "Fylke-level aggregate. median_price_per_m2 is SSB average (KvPris); p25/p75 are approximations: median ± 15%; SSB does not publish quartiles for table 06035.",
          };
        }
      }
    }
  }

  const out = {
    version: `ssb_${period}`,
    fetched_at: new Date().toISOString(),
    source: {
      name: "SSB",
      table_id: "06035",
      url: TABLE_06035,
      license: "NLOD",
      period,
    },
    data,
  };

  const outPath = join(ROOT, "data", "ssb-prices.json");
  await writeFile(outPath, JSON.stringify(out, null, 2) + "\n");
  console.log(
    `ssb-prices: wrote ${Object.keys(data).length} entries for period ${period} → ${outPath}`,
  );
}

if (isMainModule(import.meta.url)) {
  refreshSsbPrices().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
