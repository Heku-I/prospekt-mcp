// src/tools/index.ts
import { searchListingsTool } from "./search-listings.js";
import { scoreListingsTool } from "./score-listings.js";
import { getMarketReferenceTool } from "./get-market-reference.js";
import { recordSalgsoppgaveFindingsTool } from "./record-salgsoppgave-findings.js";
import type { AnyToolDefinition } from "./types.js";

export const tools: AnyToolDefinition[] = [
  searchListingsTool,
  scoreListingsTool,
  getMarketReferenceTool,
  recordSalgsoppgaveFindingsTool,
];
