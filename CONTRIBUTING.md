# Contributing

Thank you for considering a contribution.

## Getting started

```sh
git clone https://github.com/Heku-I/prospekt-mcp.git
cd prospekt-mcp
npm install
npm test
```

## Development workflow

```sh
npm run typecheck   # type-check only
npm run lint        # eslint
npm test            # full test suite
npm run test:watch  # vitest watch mode
npm run build       # produces dist/
```

Run all three (typecheck + lint + test) before any PR.

## Adding a new portal adapter

1. Create `src/portals/<name>.ts` and `src/portals/<name>-mapping.ts`.
2. Implement the `PortalAdapter` interface from `src/portals/types.ts`.
3. Wire it in `src/index.ts` behind a `PROSPEKT_<NAME>` env override.
4. Add fixtures to `tests/fixtures/`.
5. Add tests under `tests/portals/<name>.test.ts`.

## Test fixture policy

Test fixtures must be **synthetic** or **redacted real data**. Anonymize addresses, broker info, and listing IDs. Keep them small. Never check in full portal pages or scraped databases — these are the portals' copyright.

## Polite-client requirements (non-negotiable)

Any code adding a new portal or modifying network behavior must:

- Identify in `User-Agent` with project name and repo URL
- Apply per-host rate limiting via `infra/rate-limiter.ts`
- Honor `Retry-After`
- Never bypass technical access controls (no captcha solvers, no proxy rotation, no headless-browser stealth)
- Not introduce persistent storage of personal data

PRs that violate these will be closed.

## Conventional commits

Use conventional-commits style: `feat:`, `fix:`, `chore:`, `test:`, `docs:`, `refactor:`.

## Pre-release ritual

Before tagging a release or merging a milestone branch to `main`, run the live tests:

```sh
npm run test:live
```

These hit real portal endpoints (Finn.no for now) and exist to catch silent endpoint drift — when a portal changes their internal API and our parser stops working but the unit tests, which use synthetic fixtures, still pass.

If a live test fails, **do not** patch around it. Open the portal in a browser, inspect the new response shape, update the parser AND the synthetic fixture together so future unit tests reflect reality.

Live tests are excluded from `npm test` and from CI. They are a manual responsibility of whoever cuts the release.

---

## v0.2 — Contributing to the advisor system

### Architecture overview

v0.2 has three layers (see design notes — kept locally; ask the maintainer if you need the spec):

- **Skill** (`skills/prospekt-advisor/SKILL.md`) — agent-facing operator manual. Markdown only.
- **MCP server** (`src/`) — TypeScript, stateless, deterministic. Three new tools.
- **Reference data** (`data/`) — committed JSON. Refreshed via offline scripts; never fetched at runtime.

### Adding a new adviser component

Each adviser (Value, Lifestyle, Risk) is a pure function in `src/domain/advisers/<name>-adviser.ts`. To add a new component:

1. Add a helper function (`functionName(ctx): { value, confidence }`) that returns a 0..1 component score and a confidence weight.
2. Add the component to the `evaluate()` function with a weight (weights across all components for an adviser must sum to 1.0).
3. Update the unit test in `tests/domain/advisers/<name>-adviser.test.ts` — add a test that exercises the new component.
4. If the change shifts existing scores, update the calibration suite in `tests/calibration/` (when it lands — currently deferred to v0.2.1).

### Adding a contrarian rule

Each rule is a `{name, evaluate(c): Challenge | null}` entry in `src/domain/contrarian-rules.ts`.

1. Add a new `Rule` constant at module level (matching existing pattern).
2. Append it to the `ruleSet` array.
3. Add a corresponding `it()` block in `tests/domain/contrarian-rules.test.ts` exercising the new rule via `_rulesByName`.

### Extending the renovation classifier

Patterns live in `data/renovation-patterns.json` (or `tests/fixtures/renovation-patterns-sample.json` for development).

1. Add the pattern (positive or negative) with a weight and an `evidence_label`.
2. Add ≥2 fixture text files in `tests/fixtures/renovation-classifier/<expected-level>/<NN>.txt` exercising the new pattern.
3. Run `npm test -- tests/domain/renovation-classifier.test.ts` and ensure all 4 level-batch tests still pass.
4. If new fixtures break existing pattern weights, retune weights and document the change in the PR description.

### Skill smoke test (manual, pre-release ritual)

Before tagging a release of v0.2.x:

1. Build the project: `npm run build`
2. Connect Claude Code (or another MCP-capable agent) to `dist/index.js`.
3. Activate the prospekt-advisor skill.
4. Walk a real Oslo flat search end-to-end: intake → search → score → diligence → recommend.
5. Verify:
   - Anti-yes-man rules fire (the skill reads Risk concerns before agreeing to "I love it")
   - Diligence gate fires for below-market listings (Value capped at 0.50, `deal_claim_blocked` flag, contrarian `salgsoppgave_unknown_top_value:block`)
   - Re-score after `record_salgsoppgave_findings` lifts the gate
   - Norwegian language renders correctly (æ ø å in titles, kommune names)
6. Document any issues as follow-up tasks before tagging.

### Calibration suite policy (when it lands)

The calibration suite (planned for v0.2.1) is the regression gate for scoring formulas. PRs that change adviser weights, structural rules, or pattern weights must keep the calibration suite green. If a PR genuinely needs to update calibration expectations (e.g., new domain knowledge), justify it in the PR description and update the affected fixtures.

### Reference-data refresh cadence

| File | Cadence | Owner |
|---|---|---|
| `data/ssb-prices.json` | quarterly (~15 days after each quarter ends) | maintainer; auto-issue on Jan 15 / Apr 15 / Jul 15 / Oct 15 |
| `data/transit-stations.json` | yearly | maintainer |
| `data/renovation-patterns.json` | as-needed | community PRs welcome |
| `data/kommune-codes.json` | when Norway redraws kommune borders | maintainer |

Refresh scripts:
- `npm run refresh:ssb-prices`
- `npm run refresh:transit-stations`
- `npm run validate:reference-data` — schema-check all data files

CI does not auto-commit data refreshes. The maintainer runs the script, eyeballs the diff, and commits manually.
