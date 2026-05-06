import { z } from "zod";
import type { RenovationSignal, MarketPosition } from "./types.js";

const PatternsSchema = z.object({
  version: z.string(),
  calibration: z.object({
    thresholds: z.object({ possible: z.number(), likely: z.number(), extensive: z.number() }),
  }),
  text_patterns: z.array(z.object({
    regex: z.string(), weight: z.number(), category: z.string(),
    evidence_label: z.string().optional(),
  })),
  negative_patterns: z.array(z.object({
    regex: z.string(), weight: z.number(), category: z.string(),
    evidence_label: z.string().optional(),
  })),
  structural_rules: z.array(z.object({
    name: z.string(),
    byggeår_max: z.number().int().optional(),
    delta_pct_max: z.number().optional(),
    absent_terms: z.array(z.string()).optional(),
    weight: z.number(),
    evidence_label: z.string().optional(),
  })),
});

export type RenovationPatterns = z.infer<typeof PatternsSchema> & {
  _compiled: { positive: { re: RegExp; weight: number; label: string }[]; negative: { re: RegExp; weight: number; label: string }[] };
};

export function loadRenovationPatterns(input: unknown): RenovationPatterns {
  const parsed = PatternsSchema.safeParse(input);
  if (!parsed.success) throw new Error(`renovation-patterns: schema mismatch: ${parsed.error.message}`);
  const positive = parsed.data.text_patterns.map((p) => ({ re: new RegExp(p.regex, "i"), weight: p.weight, label: p.evidence_label ?? p.regex }));
  const negative = parsed.data.negative_patterns.map((p) => ({ re: new RegExp(p.regex, "i"), weight: p.weight, label: p.evidence_label ?? p.regex }));
  return { ...parsed.data, _compiled: { positive, negative } };
}

export type ClassifyInput = { description: string; byggeår: number | null };
export type ClassifyOptions = { explain?: boolean };

export function classifyRenovation(
  input: ClassifyInput,
  patterns: RenovationPatterns,
  market: MarketPosition | null,
  opts: ClassifyOptions = {},
): RenovationSignal {
  const text = input.description ?? "";
  let score = 0;
  let signals = 0;
  const explain = opts.explain === true;
  const evidence: string[] = [];

  for (const p of patterns._compiled.positive) {
    if (p.re.test(text)) {
      score += p.weight;
      signals += 1;
      if (explain) evidence.push(`text:'${p.label}'`);
    }
  }
  for (const n of patterns._compiled.negative) {
    if (n.re.test(text)) {
      score += n.weight;
      signals += 1;
      if (explain) evidence.push(`negative:'${n.label}'`);
    }
  }
  for (const rule of patterns.structural_rules) {
    let triggered = true;
    if (typeof rule.byggeår_max === "number") {
      if (input.byggeår === null || input.byggeår > rule.byggeår_max) triggered = false;
    }
    if (triggered && typeof rule.delta_pct_max === "number") {
      if (!market || market.delta_vs_median_pct > rule.delta_pct_max) triggered = false;
    }
    if (triggered && rule.absent_terms) {
      const lower = text.toLowerCase();
      for (const term of rule.absent_terms) {
        if (lower.includes(term.toLowerCase())) { triggered = false; break; }
      }
    }
    if (triggered) {
      score += rule.weight;
      signals += 1;
      if (explain) evidence.push(`structural:${rule.name}`);
    }
  }

  const clamped = Math.max(0, Math.min(1, score));
  const t = patterns.calibration.thresholds;
  let level: RenovationSignal["level"] = "none";
  if (clamped >= t.extensive) level = "extensive";
  else if (clamped >= t.likely) level = "likely";
  else if (clamped >= t.possible) level = "possible";

  const confidence = Math.min(1, signals / 3);

  return {
    level,
    confidence,
    evidence: explain ? evidence : null,
  };
}
