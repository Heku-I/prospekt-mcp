# Changelog

All notable changes to `prospekt-mcp` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Geographic region filter** (`hard_filters.region`, `location.region` in `search_listings`): named regions resolve to kommune lists at search time. Initial regions: `greater_oslo_east`, `greater_oslo_west`, `greater_oslo_north`, `greater_oslo_south`, `greater_oslo_all`, `oslo_only`. Defined in `data/regions.json` with `include_regions` for transitive composition.
- **Negative kommune filter** (`hard_filters.kommune_exclude`, `location.kommune_exclude`): drops merged listings whose `kommune` matches the exclude list (case-insensitive). Listings with `kommune: null` pass through.
- **Title-based tag extraction**: tag-extraction now mines `listing.title` for cheap feature signals (garasje, terrasse, peis, sørvendt, etc.) so compact summaries surface some lifestyle signal even without `description` or `features`.
- **`coarse_market_reference` flag** on the Value adviser: fires when market reference is kommune-level with `n_observations >= 1000` and `|delta| > 15%`. Signals that the citywide median masks neighborhood variance.
- **`low_signal_compact_data` flag** on the Lifestyle adviser: fires when scoring on compact data with profile must_have/nice_to_have set. Signals that score is unreliable.
- **Three new contrarian rules:**
  - `intra_kommune_variance` (caution): warns when a top pick has the `coarse_market_reference` signal. Targets the Oslo-citywide-median artifact.
  - `lifestyle_low_signal` (caution): warns when ≥half of Pareto-frontier listings were scored on compact data.
  - `suspicious_non_residential` (caution): warns when a top pick has `bedrooms=0 + area_prom>200` or description matches `n(æ|ae)ring|forretning|kombinasjonsbygg|butikklokale`.

### Changed

- **Defense-in-depth post-filtering in `runSearch`**: listings are now strictly filtered against `bedrooms_min`, `area_min`, `area_max`, `property_type`, and `kommune_exclude` after portal merge. Listings with null fields pass through. Closes the gap where Finn's server-side `bedrooms_from` filter was inclusive of soverom-classification edge cases.
- **Lifestyle adviser uses compact-aware coverage scoring**: missed must-haves on compact data are treated as unobservable (neutral 0.5) instead of absent (penalty 0.15 each), with reduced confidence (0.4 vs 1.0). Detailed listings retain the strict scoring.
- **hjem.no health gate** switched from `one_shot` to `time_window` mode (5/15/30/60 min cooldowns with half-open probing), matching the finn gate. One transient failure no longer kills hjem for the entire process lifetime.
- **`ToolContext` extended with `regions: RegionsData`**. Backward-compatible at the MCP boundary; only test code that constructs ToolContext manually needs updating.

### Fixed

- **`parseHjemSearchHtml` now throws `HjemParserError`** when the response is the post-2026-03 SPA shell (no JSON-LD ItemList present, page contains SPA root markers like `<div id="app">` or `<meta name="version" ...>`). The health gate trips, and the user sees a `fetch_failed` warning instead of mysteriously empty results. Until the parser is rewritten to handle JS-rendered hjem.no, the gate will keep tripping; this is honest now.

### Known limitations (carry-forwards)

- `data/ssb-prices.json` has no postnr-level entries despite the schema permitting it. SSB table 06035 doesn't publish postnr quartiles. The new `intra_kommune_variance` contrarian rule mitigates by warning the user.
- `data/regions.json` references kommuner that aren't in `finn-kommune-codes.ts` (Nittedal, Lier, Nordre Follo, Ås, Frogn, Vestby, Nesodden, Nes, Gjerdrum, Nannestad, Hurdal, Aurskog-Høland, Enebakk, Rælingen, Lunner, Jevnaker, Gran). Region resolution still emits these to the kommune list; finn silently drops unmapped names. hjem (when restored) accepts kommune names directly. Track expansion of the finn code map as a good-first-issue PR.
- `parseHjemSearchHtml` still requires JSON-LD ItemList to extract listings. Live hjem.no migrated to client-side rendering circa 2026-03; until the parser switches to a JS-rendering or API-based strategy, hjem returns no listings.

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
