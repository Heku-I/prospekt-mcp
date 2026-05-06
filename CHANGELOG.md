# Changelog

All notable changes to `prospekt-mcp` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-05-06

### Added

- **Three new MCP tools for property-advisor workflows:**
  - `score_listings(listings, profile, options?)`: scores listings against a structured user Profile using three deterministic advisers (Value, Lifestyle, Risk) plus a Contrarian rules engine. Returns Pareto frontier, top disagreements, consensus picks, contrarian challenges, and per-adviser ranks. Stateless; never fetches.
  - `get_market_reference(kommune, property_type)`: SSB-derived median kr/m² lookup. Kommune-level granularity for major cities, fylke-level fallback elsewhere.
  - `record_salgsoppgave_findings(listing_id, findings)`: records structured findings (TG ratings, fellesgjeld trajectory, planned major works, encumbrances, energimerke, red flags) extracted by the agent. In-process for the MCP session; not persisted by the server itself.
- **`prospekt-advisor` sibling skill** at `skills/prospekt-advisor/SKILL.md`. Markdown operator manual: 10-question preference intake (one at a time), profile persistence, anti-yes-man behavior, three-tier diligence ritual (open PDF / Finn ad-page partial / user-mediated PDF).
- **Reference datasets in `data/`:**
  - `ssb-prices.json`: SSB table 06035, period 2024, 176 entries (kommune-level for big cities, fylke fallback elsewhere).
  - `transit-stations.json`: Entur Stop Place Register, 248 stations across t-bane (90), trikk (84), bybane (33), train (28), bus terminals (13).
  - `renovation-patterns.json`: heuristic classifier (Norwegian text patterns + structural rules).
  - `kommune-codes.json`: 29 entries with ASCII-alias fallbacks (lørenskog/lorenskog, etc.).
- **Refresh scripts** (`npm run refresh:ssb-prices`, `npm run refresh:transit-stations`, `npm run validate:reference-data`). Refresh runs offline; results committed.
- **Diligence gate** in the Value adviser: listings priced > 8% below market without recorded findings have their Value score capped at 0.50, with a `deal_claim_blocked` flag and a contrarian `salgsoppgave_unknown_top_value:block` challenge.
- **Norwegian-primary README** with English mirror at `README.en.md`.

### Changed

- `ToolContext` extended with `market`, `transit`, `renovation`, `findings`, `kommuneResolver`. v0.1 tools unchanged behaviorally; backward-compatible.
- TypeScript build split: `tsconfig.json` typechecks src + scripts; `tsconfig.build.json` emits src to dist with `rootDir: src`.
- Reference data is loaded read-only at startup. MCP fails fast (with actionable error message) if any data file is missing or malformed.

### Fixed

- JSON Schema converter emits draft-2020-12 numeric exclusive bounds (was draft-4 boolean form). Anthropic API was rejecting tool registration with the old form.
- `search_listings` backfills `kommune` on results when the user filtered by exactly one kommune. Defends against Finn returning location strings without the kommune suffix.

### Known limitations (v0.2.1 carry-forwards)

- `get_listing_details` MCP tool not implemented; the `prospekt-advisor` skill instructs the agent to use WebFetch on the listing URL as a fallback for retrieving `salgsoppgave_url` and full description.
- Lifestyle adviser produces low-confidence scores on Finn search-only data because the `features` map isn't populated in Finn search results. The skill compensates by including a "fetch full details for the top N before scoring" instruction (planned to be moved into `get_listing_details` in v0.2.1).
- `oppussingsobjekt_tolerance` profile field is captured at intake but not yet consumed by any adviser. Renovation classifier output is currently weighted only via the Risk adviser's `byggeår_anomaly` component.
- Risk adviser's TG3 penalty is milder than the design-spec target. Pristine-no-findings lands at ~0.80 (target was ~0.6). Full calibration suite (30 hand-labeled scenarios) planned for v0.2.1 along with weight tuning.

[0.2.0]: https://github.com/Heku-I/prospekt-mcp/releases/tag/v0.2.0
