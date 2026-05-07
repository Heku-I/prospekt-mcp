#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { createLogger } from "./infra/logger.js";
import { createHjemAdapter } from "./portals/hjem.js";
import { createFinnAdapter } from "./portals/finn.js";
import { createPortalHealthGate } from "./portals/health-gate.js";
import { tools as toolList } from "./tools/index.js";
import type { AnyToolDefinition, ToolContext, KommuneResolver } from "./tools/types.js";
import { zodToJsonSchema } from "./util/zod-to-json-schema.js";
import { loadMarketReference, isStale as isMarketStale, type MarketReference } from "./domain/market-reference.js";
import { loadTransitStations, isStale as isTransitStale, type TransitData } from "./domain/transit.js";
import { loadRenovationPatterns, type RenovationPatterns } from "./domain/renovation-classifier.js";
import { loadRegions, type RegionsData } from "./domain/regions.js";
import { createFindingsStore } from "./domain/findings-store.js";

async function readPackageVersion(): Promise<string> {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkgPath = join(here, "..", "package.json");
    const raw = await readFile(pkgPath, "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === "string") return parsed.version;
  } catch {
    /* fall through */
  }
  return "0.1.0";
}

function envOverride(name: string): "off" | "force" | undefined {
  const v = process.env[name];
  if (v === "off" || v === "force") return v;
  return undefined;
}

type KommuneCodeRecord = { name: string; ssb_code: string; fylke_code: string; aliases: string[] };

async function buildKommuneResolver(dataRoot: string, logger: ReturnType<typeof createLogger>): Promise<KommuneResolver> {
  const raw = await readFile(join(dataRoot, "kommune-codes.json"), "utf8");
  const parsed = JSON.parse(raw) as { kommuner: KommuneCodeRecord[] };
  const map = new Map<string, { kommuneCode: string; fylkeCode: string }>();
  for (const k of parsed.kommuner) {
    const entry = { kommuneCode: k.ssb_code, fylkeCode: k.fylke_code };
    map.set(k.name.toLowerCase(), entry);
    for (const alias of k.aliases) map.set(alias.toLowerCase(), entry);
  }
  logger.info("kommune_resolver_loaded", { entries: map.size });
  return (name) => {
    if (!name) return null;
    return map.get(name.toLowerCase()) ?? null;
  };
}

async function loadRenovationPatternsForStartup(dataRoot: string, logger: ReturnType<typeof createLogger>): Promise<RenovationPatterns> {
  // Try data/renovation-patterns.json first (M8 Task 8.3 will populate it)
  try {
    const raw = await readFile(join(dataRoot, "renovation-patterns.json"), "utf8");
    return loadRenovationPatterns(JSON.parse(raw));
  } catch {
    // Fallback to sample fixture for pre-M8 development
    const here = dirname(fileURLToPath(import.meta.url));
    const fixturePath = join(here, "..", "tests", "fixtures", "renovation-patterns-sample.json");
    try {
      const raw = await readFile(fixturePath, "utf8");
      logger.warn("renovation_patterns_fallback", { source: "sample_fixture", reason: "data/renovation-patterns.json not found; M8 task 8.3 not yet run" });
      return loadRenovationPatterns(JSON.parse(raw));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Cannot start: neither data/renovation-patterns.json nor the sample fixture exists. (${msg})`);
    }
  }
}

async function loadRegionsData(dataRoot: string): Promise<RegionsData> {
  const raw = await readFile(join(dataRoot, "regions.json"), "utf8");
  return loadRegions(JSON.parse(raw));
}

async function loadReferenceData(logger: ReturnType<typeof createLogger>): Promise<{
  market: MarketReference;
  transit: TransitData;
  renovation: RenovationPatterns;
  kommuneResolver: KommuneResolver;
  regions: RegionsData;
}> {
  const here = dirname(fileURLToPath(import.meta.url));
  const dataRoot = join(here, "..", "data");

  let marketRaw: string;
  try {
    marketRaw = await readFile(join(dataRoot, "ssb-prices.json"), "utf8");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Cannot start: data/ssb-prices.json missing or unreadable. Run 'npm run refresh:ssb-prices'. (${msg})`,
    );
  }
  const market = loadMarketReference(JSON.parse(marketRaw));
  if (isMarketStale(market)) {
    logger.warn("reference_stale", { dataset: "ssb-prices", version: market.version });
  }

  let transitRaw: string;
  try {
    transitRaw = await readFile(join(dataRoot, "transit-stations.json"), "utf8");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Cannot start: data/transit-stations.json missing or unreadable. Run 'npm run refresh:transit-stations'. (${msg})`,
    );
  }
  const transit = loadTransitStations(JSON.parse(transitRaw));
  if (isTransitStale(transit)) {
    logger.warn("reference_stale", { dataset: "transit-stations", version: transit.version });
  }

  const renovation = await loadRenovationPatternsForStartup(dataRoot, logger);
  const kommuneResolver = await buildKommuneResolver(dataRoot, logger);

  let regions: RegionsData;
  try {
    regions = await loadRegionsData(dataRoot);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Cannot start: data/regions.json missing or unreadable. (${msg})`,
    );
  }

  logger.info("reference_loaded", {
    market_version: market.version,
    market_entries: market.entries.size,
    transit_version: transit.version,
    transit_stations: transit.stations.length,
    renovation_version: renovation.version,
    regions_version: regions.version,
    regions_count: regions.regions.size,
  });

  return { market, transit, renovation, kommuneResolver, regions };
}

async function main(): Promise<void> {
  const logger = createLogger();
  const version = await readPackageVersion();
  logger.info("startup", { version });

  // Both portals use time-window circuit breaking with escalating cooldowns
  // (5/15/30/60 min). One transient failure should not lock out a portal for
  // the whole process lifetime.
  const portalGateOpts = (env?: "off" | "force"): {
    trip: "time_window";
    windowMs: number;
    thresholdEvents: number;
    cooldownsMs: number[];
    envOverride?: "off" | "force";
  } => {
    const opts: {
      trip: "time_window";
      windowMs: number;
      thresholdEvents: number;
      cooldownsMs: number[];
      envOverride?: "off" | "force";
    } = {
      trip: "time_window",
      windowMs: 60_000,
      thresholdEvents: 2,
      cooldownsMs: [300_000, 900_000, 1_800_000, 3_600_000],
    };
    if (env) opts.envOverride = env;
    return opts;
  };

  const hjem = createHjemAdapter({});
  const hjemEnv = envOverride("PROSPEKT_HJEM");
  const hjemGate = await createPortalHealthGate(hjem, portalGateOpts(hjemEnv));
  logger.info("portal_init", { portal: "hjem", enabled: hjemGate.isEnabled() });

  const finn = createFinnAdapter({});
  const finnEnv = envOverride("PROSPEKT_FINN");
  const finnGate = await createPortalHealthGate(finn, portalGateOpts(finnEnv));
  logger.info("portal_init", { portal: "finn", enabled: finnGate.isEnabled() });

  const { market, transit, renovation, kommuneResolver, regions } = await loadReferenceData(logger);
  const findings = createFindingsStore();

  const ctx: ToolContext = { logger, gates: [hjemGate, finnGate], market, transit, renovation, findings, kommuneResolver, regions };
  const toolsByName = new Map<string, AnyToolDefinition>();
  for (const t of toolList) toolsByName.set(t.name, t);

  const server = new Server(
    { name: "prospekt", version },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toolList.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: zodToJsonSchema(t.inputSchema),
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const started = Date.now();
    const tool = toolsByName.get(name);

    if (!tool) {
      const err = { kind: "user_input" as const, message: `unknown tool '${name}'` };
      logger.warn("tool_error", { tool: name, ms: Date.now() - started, message: err.message });
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ error: err }) }],
        isError: true,
      };
    }

    const parsed = tool.inputSchema.safeParse(args ?? {});
    if (!parsed.success) {
      const err = { kind: "user_input" as const, message: parsed.error.message };
      logger.warn("tool_error", { tool: name, ms: Date.now() - started, message: err.message });
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ error: err }) }],
        isError: true,
      };
    }

    try {
      const result = await tool.handler(parsed.data, ctx);
      logger.info("tool_call", { tool: name, ms: Date.now() - started });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logger.error("tool_error", { tool: name, ms: Date.now() - started, message });
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ error: { kind: "internal", message } }) }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.info("ready");
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      event: "fatal",
      message,
    }) + "\n",
  );
  process.exit(1);
});
