// src/tools/types.ts
import type { z } from "zod";
import type { Logger } from "../infra/logger.js";
import type { PortalGate } from "../portals/types.js";
import type { MarketReference } from "../domain/market-reference.js";
import type { TransitData } from "../domain/transit.js";
import type { RenovationPatterns } from "../domain/renovation-classifier.js";
import type { FindingsStore } from "../domain/findings-store.js";
import type { RegionsData } from "../domain/regions.js";

export type KommuneResolver = (name: string | null | undefined) => { kommuneCode?: string; fylkeCode?: string } | null;

export type ToolContext = {
  logger: Logger;
  gates: PortalGate[];
  market: MarketReference;
  transit: TransitData;
  renovation: RenovationPatterns;
  findings: FindingsStore;
  kommuneResolver: KommuneResolver;
  regions: RegionsData;
};

export type ToolDefinition<TInput, TOutput> = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType<TInput>;
  readonly handler: (input: TInput, ctx: ToolContext) => Promise<TOutput>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyToolDefinition = ToolDefinition<any, any>;
