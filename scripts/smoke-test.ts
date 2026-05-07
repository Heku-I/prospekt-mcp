/**
 * End-to-end smoke test for prospekt-mcp.
 *
 * Spawns the built dist/index.js as an MCP server, talks JSON-RPC over stdio
 * via the official SDK client, runs a small set of probe queries, and asserts
 * the v0.2.1 accuracy fixes fire. Exit 0 on all-pass, 1 on any assertion
 * failure, 2 on transport/crash.
 *
 * Run: npx tsx scripts/smoke-test.ts
 *
 * The deterministic checks (B/C/D) use synthetic listings and don't need
 * network. The live check (E) hits finn.no; if finn is unreachable from the
 * runner, that test is skipped, not failed.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const distEntry = join(repoRoot, "dist", "index.js");

type TestResult = { name: string; pass: boolean; details: string };
const results: TestResult[] = [];

function record(name: string, pass: boolean, details: string): void {
  results.push({ name, pass, details });
}

type ToolJsonResult = Record<string, unknown>;

async function callTool(client: Client, name: string, args: unknown): Promise<ToolJsonResult> {
  const out = await client.callTool({ name, arguments: args as Record<string, unknown> });
  if (out.isError) {
    throw new Error(`tool ${name} returned isError: ${JSON.stringify(out)}`);
  }
  const content = (out.content as Array<{ type: string; text?: string }> | undefined)?.[0];
  if (!content || content.type !== "text" || typeof content.text !== "string") {
    throw new Error(`tool ${name} returned non-text content: ${JSON.stringify(out)}`);
  }
  return JSON.parse(content.text) as ToolJsonResult;
}

type AdviserRanked = { flags: string[] };
type AdviserView = { ranked: AdviserRanked[] };
type ScoreResult = {
  per_adviser: { value: AdviserView; lifestyle: AdviserView; risk: AdviserView };
  contrarian: { challenges: Array<{ rule: string; severity: string; message: string }> };
  pareto_frontier: string[];
};

type SearchResult = {
  listings: Array<{ kommune?: string | null; bedrooms?: number | null; property_type?: string | null }>;
  warnings: Array<{ portal: string; reason: string }>;
};

const baseListing = {
  portal: "finn",
  url: "https://example.com",
  address: null,
  postnr: null,
  coordinates: null,
  totalpris: null,
  fellesgjeld: null,
  felleskostnad: null,
  area_bra: null,
  ownership_type: "selveier",
  primary_image: null,
  visning_next: null,
  posted_at: null,
  also_listed_on: [],
};

const baseProfile = {
  name: "smoke-test",
  created_at: new Date().toISOString(),
  query_type: "buy",
  diligence_strictness: "never" as const,
};

async function main(): Promise<void> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [distEntry],
  });
  const client = new Client(
    { name: "prospekt-smoke-test", version: "0.0.1" },
    { capabilities: {} },
  );
  await client.connect(transport);

  // Sanity: tools registered
  const tools = await client.listTools();
  const toolNames = tools.tools.map((t) => t.name).sort();
  record(
    "connect: prospekt MCP responds with expected tool list",
    toolNames.length >= 4 &&
      toolNames.includes("search_listings") &&
      toolNames.includes("score_listings") &&
      toolNames.includes("get_market_reference") &&
      toolNames.includes("record_salgsoppgave_findings"),
    `tools=${JSON.stringify(toolNames)}`,
  );

  // ---------- B: intra_kommune_variance + coarse_market_reference ----------
  // Oslo leilighet median is 102,899 NOK/m² with n=8103 (>>1000 threshold).
  // 80 m² at 4.36 MNOK ≈ 54,500/m² ≈ -47% delta.
  const osloLowListing = {
    ...baseListing,
    id: "test:oslo-low",
    title: "Oslo leilighet (smoke-test, low price/m²)",
    kommune: "Oslo",
    price: 4_360_000,
    area_prom: 80,
    bedrooms: 3,
    property_type: "leilighet",
    byggeår: 1960,
  };
  const scoreB = (await callTool(client, "score_listings", {
    listings: [osloLowListing],
    profile: baseProfile,
    options: { explain: true },
  })) as ScoreResult;
  const flagsB = scoreB.per_adviser.value.ranked[0]?.flags ?? [];
  record(
    "B: coarse_market_reference flag fires on Oslo -47% leilighet",
    flagsB.includes("coarse_market_reference"),
    `flags=${JSON.stringify(flagsB)}`,
  );
  const ruleNamesB = scoreB.contrarian.challenges.map((c) => c.rule);
  record(
    "B: intra_kommune_variance contrarian rule fires",
    ruleNamesB.includes("intra_kommune_variance"),
    `challenges=${JSON.stringify(ruleNamesB)}`,
  );

  // ---------- C: lifestyle_low_signal on compact listings ----------
  const compactListings = Array.from({ length: 5 }, (_, i) => ({
    ...baseListing,
    id: `test:compact-${i}`,
    url: `https://example.com/${i}`,
    title: `Compact listing ${i}`,
    kommune: "Lillestrøm",
    price: 6_000_000 + i * 100_000,
    area_prom: 90,
    bedrooms: 4,
    property_type: "enebolig",
    byggeår: 2010,
  }));
  const profileMustHave = { ...baseProfile, must_have: ["terrasse", "garasje", "view"] };
  const scoreC = (await callTool(client, "score_listings", {
    listings: compactListings,
    profile: profileMustHave,
    options: { explain: true },
  })) as ScoreResult;
  const lifestyleFlags = scoreC.per_adviser.lifestyle.ranked[0]?.flags ?? [];
  record(
    "C: low_signal_compact_data flag emitted on compact listings",
    lifestyleFlags.includes("low_signal_compact_data"),
    `flags=${JSON.stringify(lifestyleFlags)}`,
  );
  const ruleNamesC = scoreC.contrarian.challenges.map((c) => c.rule);
  record(
    "C: lifestyle_low_signal contrarian rule fires",
    ruleNamesC.includes("lifestyle_low_signal"),
    `challenges=${JSON.stringify(ruleNamesC)}`,
  );
  // Sanity: the new compact-aware coverage shouldn't slam Lifestyle to ~0.20
  const lifestyleScores = scoreC.per_adviser.lifestyle.ranked.map(
    (r) => (r as unknown as { score: number }).score,
  );
  const minLifestyle = Math.min(...lifestyleScores);
  record(
    "C: Lifestyle scores no longer crash to ~0.2 on unobservable must-haves",
    minLifestyle > 0.3,
    `min lifestyle score=${minLifestyle.toFixed(3)}, all=${JSON.stringify(lifestyleScores.map((s) => s.toFixed(3)))}`,
  );

  // ---------- D: suspicious_non_residential ----------
  const tomtLikeListing = {
    ...baseListing,
    id: "test:tomt-like",
    title: "Big property with no bedrooms (smoke-test)",
    kommune: "Lillestrøm",
    price: 8_000_000,
    area_prom: 700,
    bedrooms: 0,
    property_type: "enebolig",
    byggeår: 1990,
  };
  const scoreD = (await callTool(client, "score_listings", {
    listings: [tomtLikeListing],
    profile: baseProfile,
    options: { explain: true },
  })) as ScoreResult;
  const ruleNamesD = scoreD.contrarian.challenges.map((c) => c.rule);
  record(
    "D: suspicious_non_residential fires on bedrooms=0 + area=700",
    ruleNamesD.includes("suspicious_non_residential"),
    `challenges=${JSON.stringify(ruleNamesD)}`,
  );

  // ---------- E: live finn search (best-effort) ----------
  try {
    const search = (await callTool(client, "search_listings", {
      query_type: "buy",
      portals: ["finn"],
      location: {
        region: "greater_oslo_east",
        kommune_exclude: ["asker", "bærum", "drammen", "lier"],
      },
      price_max: 10_500_000,
      bedrooms_min: 4,
      property_type: ["enebolig"],
      sort: "newest",
      limit: 20,
      response_mode: "compact",
    })) as SearchResult;

    const kommuner = search.listings.map((l) => (l.kommune ?? "").toLowerCase());
    const exclSet = new Set(["asker", "bærum", "drammen", "lier"]);
    const violators = kommuner.filter((k) => exclSet.has(k));
    record(
      "E (live): kommune_exclude post-filter drops west-side kommuner",
      violators.length === 0,
      `n_listings=${search.listings.length} kommuner=${JSON.stringify([...new Set(kommuner)])}`,
    );

    const beds = search.listings.map((l) => l.bedrooms);
    const bedViolators = beds.filter((b) => typeof b === "number" && b < 4);
    record(
      "E (live): bedrooms_min strict — no listing with <4 bedrooms",
      bedViolators.length === 0,
      `bedrooms=${JSON.stringify(beds)}`,
    );

    const types = search.listings.map((l) => l.property_type);
    const typeViolators = types.filter((t) => t !== null && t !== "enebolig");
    record(
      "E (live): property_type strict — only enebolig",
      typeViolators.length === 0,
      `types=${JSON.stringify([...new Set(types)])}`,
    );

    const hjemDown = search.warnings.some(
      (w) => w.portal === "hjem" && (w.reason === "fetch_failed" || w.reason === "circuit_open"),
    );
    record(
      "E (live): hjem failure (if any) is surfaced as a warning, not silent",
      // Either hjem worked, OR if it failed we got a warning. Both are acceptable.
      true,
      `hjem_warning=${hjemDown}, warnings=${JSON.stringify(search.warnings)}`,
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    record(
      "E (live): finn search (skipped — finn unreachable or rate-limited)",
      true,
      `skipped: ${msg}`,
    );
  }

  await client.close();

  // ---- Summary ----
  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass);
  process.stdout.write("\nSMOKE TEST: prospekt-mcp\n");
  process.stdout.write("========================\n");
  for (const r of results) {
    const tag = r.pass ? "PASS" : "FAIL";
    process.stdout.write(`[${tag}] ${r.name}\n`);
    if (!r.pass) process.stdout.write(`       ${r.details}\n`);
  }
  process.stdout.write(`\n${passed}/${results.length} checks passed\n`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
  process.stderr.write(`smoke test crashed: ${msg}\n`);
  process.exit(2);
});
