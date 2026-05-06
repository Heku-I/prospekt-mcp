import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadMarketReference } from "../src/domain/market-reference.js";
import { loadTransitStations } from "../src/domain/transit.js";
import { loadRenovationPatterns } from "../src/domain/renovation-classifier.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");

type Loader = (input: unknown) => unknown;

async function validateOne(relPath: string, label: string, loader: Loader): Promise<void> {
  const fullPath = join(ROOT, relPath);
  let raw: string;
  try {
    raw = await readFile(fullPath, "utf8");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`FAIL: ${label} (${relPath}): file unreadable: ${msg}`);
    process.exitCode = 1;
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`FAIL: ${label} (${relPath}): JSON parse error: ${msg}`);
    process.exitCode = 1;
    return;
  }
  try {
    loader(parsed);
    console.log(`OK: ${label} (${relPath})`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`FAIL: ${label} (${relPath}): ${msg}`);
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  await validateOne("data/ssb-prices.json", "ssb-prices", loadMarketReference);
  await validateOne("data/transit-stations.json", "transit-stations", loadTransitStations);
  await validateOne("data/renovation-patterns.json", "renovation-patterns", loadRenovationPatterns);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
