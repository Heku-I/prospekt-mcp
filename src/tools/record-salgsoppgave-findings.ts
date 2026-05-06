import { z } from "zod";
import type { ToolDefinition } from "./types.js";

const findingsSchema = z.object({
  reviewed_at: z.string(),
  reviewed_by: z.enum(["agent", "user"]),
  tilstandsrapport: z.object({
    has_tg3: z.boolean(),
    tg2_count: z.number().int().nonnegative(),
    affected_areas: z.array(z.string()),
    estimated_remediation_nok: z.number().int().nullable(),
    summary: z.string(),
  }).nullable(),
  fellesgjeld: z.object({
    current: z.number().int(),
    monthly_repayment: z.number().int(),
    interest_rate_pct: z.number(),
    fixed_until: z.string().nullable(),
    upcoming_major_works: z.array(z.object({
      description: z.string(),
      est_cost_per_unit_nok: z.number().int(),
      planned_year: z.number().int().nullable(),
    })),
    rate_jump_risk: z.enum(["low","moderate","high"]).nullable(),
  }).nullable(),
  encumbrances: z.array(z.object({ type: z.string(), description: z.string() })),
  energimerke: z.object({ rating: z.enum(["A","B","C","D","E","F","G"]), year: z.number().int() }).nullable(),
  special_clauses: z.array(z.string()),
  red_flags: z.array(z.string()),
  notes: z.string().nullable(),
});

const inputSchema = z.object({
  listing_id: z.string().min(1),
  findings: findingsSchema,
});

type In = z.infer<typeof inputSchema>;
type Out = { acknowledged: true; listing_id: string; recorded_at: string };

export const recordSalgsoppgaveFindingsTool: ToolDefinition<In, Out> = {
  name: "record_salgsoppgave_findings",
  description:
    "Record structured findings extracted by the agent from a salgsoppgave PDF. Agent reads the " +
    "PDF (using its own PDF capability), extracts tilstandsrapport TG ratings, fellesgjeld " +
    "trajectory, planned major works, encumbrances, energimerke, and red flags into this schema. " +
    "Findings are kept in-process for this MCP session and consumed by score_listings (which lifts " +
    "the diligence gate when below-market listings have findings recorded). The MCP does not " +
    "persist findings to disk — the prospekt-advisor skill writes them to ~/.config/prospekt/findings/<id>.json " +
    "via the agent's filesystem capability for cross-session continuity.",
  inputSchema: inputSchema as unknown as z.ZodType<In>,
  async handler(req, ctx) {
    const { recordedAt } = ctx.findings.record(req.listing_id, req.findings);
    ctx.logger.info("findings_recorded", { listing_id: req.listing_id });
    return { acknowledged: true as const, listing_id: req.listing_id, recorded_at: recordedAt };
  },
};
