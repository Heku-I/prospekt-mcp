import { z } from "zod";
import type { ToolDefinition } from "./types.js";
import { lookupMarketReference } from "../domain/market-reference.js";

const PROPERTY_TYPE = z.enum(["leilighet","enebolig","rekkehus","tomannsbolig","hytte","tomt"]);

const inputSchema = z.object({
  kommune: z.string().optional(),
  property_type: PROPERTY_TYPE.optional(),
  postnr: z.string().optional(),
});

type In = z.infer<typeof inputSchema>;

type Out = {
  found: boolean;
  ref: {
    ref_id: string;
    source: { name: string; url: string; period: string; n_observations: number };
    median_price_per_m2: number;
    p25_price_per_m2: number;
    p75_price_per_m2: number;
    granularity: "kommune" | "postnr" | "fylke";
  } | null;
  notes: string | null;
};

export const getMarketReferenceTool: ToolDefinition<In, Out> = {
  name: "get_market_reference",
  description:
    "Look up SSB-derived median price per m² for a Norwegian kommune × property type. " +
    "Granularity is kommune-level for major cities, fylke-level fallback elsewhere — disclosed " +
    "in the response. Postnr-level data is not available from open Norwegian sources. Returns " +
    "{found, ref, notes}; always succeeds (no throw on missing data).",
  inputSchema: inputSchema as unknown as z.ZodType<In>,
  async handler(input, ctx) {
    if (!input.property_type) {
      return { found: false, ref: null, notes: "property_type is required for lookup" };
    }
    if (!input.kommune) {
      return { found: false, ref: null, notes: "kommune is required for lookup" };
    }
    const codes = ctx.kommuneResolver(input.kommune);
    if (!codes) {
      return { found: false, ref: null, notes: `unknown kommune: ${input.kommune}` };
    }
    const lookupQ: Parameters<typeof lookupMarketReference>[1] = { propertyType: input.property_type };
    if (codes.kommuneCode) lookupQ.kommuneCode = codes.kommuneCode;
    if (codes.fylkeCode) lookupQ.fylkeCode = codes.fylkeCode;
    const result = lookupMarketReference(ctx.market, lookupQ);

    if (!result.found || !result.ref) {
      return { found: false, ref: null, notes: result.notes };
    }

    const period = ctx.market.source.period;
    const refIdSuffix = result.ref.kommune_code ?? `fylke_${result.ref.fylke_code}`;
    return {
      found: true,
      ref: {
        ref_id: `${ctx.market.version}_${refIdSuffix}_${result.ref.property_type}`,
        source: {
          name: ctx.market.source.name,
          url: ctx.market.source.url,
          period,
          n_observations: result.ref.n_observations,
        },
        median_price_per_m2: result.ref.median_price_per_m2,
        p25_price_per_m2: result.ref.p25_price_per_m2,
        p75_price_per_m2: result.ref.p75_price_per_m2,
        granularity: result.ref.granularity,
      },
      notes: result.notes,
    };
  },
};
