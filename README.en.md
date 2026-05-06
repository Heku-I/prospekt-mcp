# prospekt-mcp

> Norwegian property advisor as an MCP server. Search, compare and score listings from hjem.no, finn.no and tass.no from any MCP-compatible agent.

[![npm](https://img.shields.io/npm/v/prospekt-mcp)](https://www.npmjs.com/package/prospekt-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)

`Norsk versjon: ` [README.md](./README.md)

## Features

- **Cross-portal search** against Hjem and Finn (TASS in v0.2.1) with deduplication and an `also_listed_on` bridge between sources
- **Three deterministic advisers** (Value, Lifestyle, Risk) that score listings independently and surface disagreements, Pareto frontier, and consensus
- **Contrarian rules engine** that flags filter bias, suspicious agreement, dubious price discounts, and similar
- **Diligence gate** that locks "deal" claims until the salgsoppgave (sales prospectus) has been reviewed
- **SSB-derived market data** (NOK/m² per kommune × property type), Entur transit stations, in-repo renovation patterns
- **`prospekt-advisor` skill** that drives intake, profile persistence, and the diligence ritual on the agent side

## Installation

```sh
npm install -g prospekt-mcp
```

## Configuration

### Claude Desktop

`~/AppData/Roaming/Claude/claude_desktop_config.json` (Windows) or equivalent path on macOS / Linux:

```json
{
  "mcpServers": {
    "prospekt": {
      "command": "npx",
      "args": ["-y", "prospekt-mcp"]
    }
  }
}
```

### Claude Code

`~/.claude.json` (per project), or via `claude mcp add prospekt --scope project npx -y prospekt-mcp`.

### The `prospekt-advisor` skill

Copy `node_modules/prospekt-mcp/skills/prospekt-advisor/SKILL.md` into your skills directory (`~/.claude/skills/prospekt-advisor/SKILL.md`).

## Tools

| Tool | Purpose |
|---|---|
| `search_listings` | Search listings with filters on kommune, postnr, price, area, property type, ownership type, bedrooms. Returns compact summaries; deduplicates across portals. |
| `score_listings` | Scores listings against a structured profile. Three advisers + contrarian rules. Returns Pareto frontier, disagreements, consensus picks, contrarian challenges. Stateless. |
| `get_market_reference` | SSB-derived NOK/m² lookup per kommune × property type. Fylke-level fallback when kommune-level data is unavailable. |
| `record_salgsoppgave_findings` | Records structured findings extracted by the agent from the salgsoppgave PDF (TG ratings, fellesgjeld trajectory, planned major works, encumbrances, energimerke). In-process. |

`get_listing_details` is planned for v0.2.1; the agent uses `WebFetch` against the listing URL as a fallback for now.

## Example prompts

```text
Find a 3-bedroom apartment in Frogner under 7M with balcony and near T-bane. What's a good deal?

Compare these Finn listings: [URL1] [URL2] [URL3]. Which has the best Value, and what would the Risk adviser flag?

A fixer-upper in Sagene under 6M, byggeår before 1960. What's available?
```

The skill also handles Norwegian-language prompts ("Finn meg en leilighet i Oslo...") natively.

## How scoring works

Each listing is scored independently by three advisers, then combined into a Pareto frontier, disagreement set, and consensus picks. The agent reads the structured output back to the user; the user makes the call.

```
search_listings  →  score_listings  →  contrarian challenges
                                    →  Pareto frontier
                                    →  disagreements
                                    →  consensus picks
                                    →  per-adviser ranks
```

**Value** weights price-vs-market, fellesgjeld burden (the building's shared debt allocation), monthly cost realism, building-age-relative price, and `condition_realized_discount` once salgsoppgave findings are recorded.

**Lifestyle** weights coverage of must-haves, nice-to-haves, byggeår preference, area, and bedroom count. Dealbreakers exclude listings outright.

**Risk** weights tilstandsrapport (building condition report) status, fellesgjeld trajectory, salgsoppgave availability, byggeår anomaly, and dealbreaker proximity.

**Contrarian rules** flag what an agent would otherwise miss: filter bias, missing price floor, "all three advisers agree" as a statistically suspicious signal, value-vs-lifestyle clash, vague-renovation top picks, and so on.

## Diligence gate

Listings priced more than 8% below market with no recorded salgsoppgave findings have their Value score capped at 0.50, a `deal_claim_blocked` flag attached, and a contrarian challenge of type `salgsoppgave_unknown_top_value:block`. `record_salgsoppgave_findings` with full findings lifts the gate.

The skill recognizes three salgsoppgave accessibility tiers:

- **Tier A**: open PDF (around 20% of listings, mostly builder/utbygger projects). The agent reads it directly via `WebFetch`.
- **Tier B**: Finn ad-page extraction (always available, partial data: Totalpris, Felleskost, Byggeår, Energimerking, Eieform, BRA). The agent records partial findings with `tilstandsrapport: null`. The Risk adviser keeps the `salgsoppgave_pending` flag.
- **Tier C**: gated PDF, user-mediated. User registers interest with the megler, saves the PDF locally, gives the agent the file path.

The agent will **never fabricate findings** to lift the gate. That discipline is the actual safety mechanism; without it, the system would just be a polite scraper with a confidence-inducing UI.

## Reference data

| File | Source | License | Refresh |
|---|---|---|---|
| `data/ssb-prices.json` | SSB table 06035 | NLOD | quarterly via `npm run refresh:ssb-prices` |
| `data/transit-stations.json` | Entur Stop Place Register | NLOD-compatible | yearly via `npm run refresh:transit-stations` |
| `data/renovation-patterns.json` | in-repo (project-owned) | MIT | as-needed; PRs change patterns and add fixtures |
| `data/kommune-codes.json` | SSB Klass 131 | NLOD | manual; when kommune borders are redrawn |

Reference data is loaded read-only at startup. The MCP server does not fetch live; refresh scripts run offline and results are committed.

## What we don't do, and what could unlock more

The salgsoppgave is the load-bearing document for any property decision in Norway. It contains the **tilstandsrapport** (TG ratings), **fellesgjeld trajectory** (planned major works, rate-fix rollover dates, sameier vedtekter), **encumbrances**, **energimerke**, and special clauses. That structured data is what distinguishes a real bargain from a discount-with-liabilities.

Most Norwegian salgsoppgave PDFs from the major megler firms (Privatmegleren, DnB Eiendom, EiendomsMegler1, Aktiv, Selvaag, Sem & Johnsen) are gated behind interest-registration forms, JavaScript-rendered SPAs with session tokens, or visning-attendance-required email delivery. Their internal APIs are not public. `prospekt-mcp` does not reverse-engineer them; the polite-client posture is load-bearing for this project.

If any of these happened, the diligence ritual would shift from "user-mediated for most resale" to "agent-autonomous":

- **Megler firms publishing open structured listing JSON** (TG ratings, vedtekter clauses, planned major works) at a stable URL.
- **Finn (Schibsted) carrying structured tilstandsrapport summaries** in their ad-page JSON-LD or Next.js data fetch.
- **A data interchange standard for salgsoppgave fields**, published by Norges Eiendomsmeglerforbund or a similar body. Norway has a strong open-data culture (SSB NLOD, Entur, Kartverket); this would fit.
- **Kartverket opening Grunnbok access via berettiget interesse** for personal-use AI tools. Currently restricted to large-volume licensed actors.

This is a personal-use tool with a clear takedown contact and a real-name maintainer. If any of the above feels solvable from your side, please reach out via the contact below.

## Polite-client posture

Personal-use tool, not a commercial aggregator. Conservative rate-limits, honest User-Agent, respects `Retry-After`, no bypass of technical access controls. Per-portal health gates active by default.

## Environment variables

| Variable | Effect |
|---|---|
| `PROSPEKT_HJEM=off` | Disable Hjem entirely |
| `PROSPEKT_HJEM=force` | Skip the Hjem startup health check |
| `PROSPEKT_FINN=off` | Disable Finn entirely |
| `PROSPEKT_FINN=force` | Skip the Finn startup health check |

## Token economy

`score_listings.options.explain` defaults to `false` and omits per-listing reasons, concerns, and evidence strings. `disagreements` is capped at 5 (configurable up to 20). Findings are not echoed back in `score_listings` output; only `diligence_applied: [{listing_id, recorded_at}]` confirms they were applied.

## Known limitations (v0.2)

- Cross-portal deduplication uses coordinates + kommune + price as the match key. Different units in the same building with prices within ±2% can collapse to a single result.
- Finn search results don't include postnr (only on individual listing pages). Resolved in v0.2.1 with `get_listing_details`.
- The kommune table covers the 29 most populated kommuner; smaller ones currently fall through to Hjem-only without a warning.
- Finn doesn't carry leisure homes (hytter) on the `/realestate/homes/` endpoint; searches with `property_type=hytte` return Hjem-only.
- The Risk adviser's TG3 penalty is mild relative to the design-spec target (planned to be tightened in v0.2.1).
- `oppussingsobjekt_tolerance` from the profile isn't consumed by any adviser yet (planned for v0.2.1).
- The Lifestyle adviser doesn't get a strong grip on Finn search results because the `features` map isn't populated in search responses. The skill compensates by fetching listing details before scoring (the workflow planned to move into `get_listing_details` in v0.2.1).

## Contributing

PRs are welcome, especially for adapter expansions (Krogsveen, EiendomsMegler1, DNB Eiendom, Privatmegleren), kommune-code population, renovation patterns, and contrarian rules. See `CONTRIBUTING.md` for the architecture overview and fixture requirements.

## Disclaimers

Not affiliated with Hjem.no, Finn.no, or TASS.no. Public listing data only, fetched on demand. Conservative per-process rate-limits. Personal AI-agent use, not commercial aggregation.

## Takedown contact

If you represent one of the portals or megler firms and want to discuss this project, please email hekuran.ismajli@gmail.com.

## License

MIT.
