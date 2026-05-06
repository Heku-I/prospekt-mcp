import { z } from "zod";
import type { ToolDefinition } from "./types.js";
import { profileSchema } from "../domain/profile.js";
import { runScoring, type ScoringResult, type ScoringOptions } from "../domain/scoring.js";
import type { ListingSummary, ListingDetails } from "../domain/types.js";

const listingShape = z.object({
  id: z.string(),
  portal: z.enum(["hjem", "finn", "tass"]),
  url: z.string(),
  title: z.string(),
}).passthrough();

const ADVISER_ENABLE = z.enum(["value", "lifestyle", "risk", "contrarian"]);

const optionsSchema = z.object({
  explain: z.boolean().optional(),
  weights: z.record(z.string(), z.record(z.string(), z.number())).optional(),
  enable: z.array(ADVISER_ENABLE).optional(),
  diligence_strictness: z.enum(["never", "for_below_market", "for_top_picks", "always"]).optional(),
  disagreements_limit: z.number().int().positive().max(20).optional(),
}).optional();

const scoreListingsInput = z.object({
  listings: z.array(listingShape).min(1),
  profile: profileSchema,
  options: optionsSchema,
});

type In = z.infer<typeof scoreListingsInput>;

export const scoreListingsTool: ToolDefinition<In, ScoringResult> = {
  name: "score_listings",
  description:
    "Score Norwegian property listings against a structured Profile using three deterministic " +
    "advisers (Value, Lifestyle, Risk) plus a Contrarian rules engine. Stateless and never fetches: " +
    "pass listings you already have from search_listings or get_listing_details. Returns separate " +
    "rankings per adviser, a Pareto frontier, top disagreements, consensus picks, and contrarian " +
    "challenges. By default, listings priced > 8% below market without recorded salgsoppgave findings " +
    "have their Value score capped at 0.50 (diligence gate). Use record_salgsoppgave_findings before " +
    "re-scoring to lift the gate.",
  inputSchema: scoreListingsInput as unknown as z.ZodType<In>,
  async handler(input, ctx) {
    // Validation: must enable at least one ranking adviser if enable is provided
    if (input.options?.enable !== undefined) {
      const hasRankingAdviser = input.options.enable.some(
        (e) => e === "value" || e === "lifestyle" || e === "risk",
      );
      if (!hasRankingAdviser) {
        throw new Error(
          "score_listings: must enable at least one ranking adviser (value/lifestyle/risk); contrarian-only is not valid",
        );
      }
    }

    const profileWithStrictness = input.options?.diligence_strictness !== undefined
      ? { ...input.profile, diligence_strictness: input.options.diligence_strictness }
      : input.profile;

    const scoringInput = {
      listings: input.listings as unknown as (ListingSummary | ListingDetails)[],
      profile: profileWithStrictness,
      reference: { market: ctx.market, transit: ctx.transit, renovation: ctx.renovation, kommuneResolver: ctx.kommuneResolver },
      findings: ctx.findings,
      ...(input.options !== undefined && { options: input.options as ScoringOptions }),
    };
    const result = runScoring(scoringInput);

    ctx.logger.info("tool_score_listings", {
      n_listings: input.listings.length,
      pareto_size: result.pareto_frontier.length,
      challenges: result.contrarian.challenges.length,
      warnings: result.warnings.length,
    });

    return result;
  },
};
