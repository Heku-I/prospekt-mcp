# Reference data

This directory holds the citable reference datasets that drive the v0.2 advisor scoring.
None of these files are fetched at runtime by the MCP. Each is loaded read-only at startup.

## Files

| File | Source | License | Refresh |
|---|---|---|---|
| `ssb-prices.json` | SSB tables 07241 / 06035 | NLOD (verify) | quarterly via `npm run refresh:ssb-prices` |
| `transit-stations.json` | Entur National Stop Place Register | NLOD-compatible (verify) | yearly via `npm run refresh:transit-stations` |
| `renovation-patterns.json` | in-repo (project-owned) | MIT (this repo) | as-needed; PRs change patterns + add fixtures |
| `kommune-codes.json` | manually maintained | — | when Norway redraws kommune borders |

## Refresh procedure

1. Run `npm run refresh:<dataset>`.
2. Diff the new file against the committed one. Sanity-check obvious changes.
3. Run `npm run validate:reference-data` to confirm schema integrity.
4. Run `npm test` to confirm calibration suite still passes.
5. Commit. PR title: `chore(data): refresh <dataset> to <period>`.

## Versioning

Each dataset carries a `version` field (e.g., `ssb_2025q4`, `entur_2026_01`). Bumping is automatic
in the refresh script; never hand-edit `version` without changing the underlying data.
