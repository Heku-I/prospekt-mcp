import type { ListingSummary, ListingDetails, MarketPosition, RenovationSignal, SalgsoppgaveFindings } from "../types.js";
import type { Profile, Tag } from "../profile.js";

export type AdviserComponent = {
  name: string;
  value: number;       // 0..1 component-local score
  weight: number;      // weight into composite
  confidence: number;  // 0..1
};

export type AdviserResult = {
  score: number;       // 0..1
  confidence: number;  // 0..1
  components: AdviserComponent[];
  reasons: string[];
  concerns: string[];
  flags: string[];
};

export type ListingContext = {
  listing: ListingSummary | ListingDetails;
  tags: Tag[];
  market: MarketPosition | null;
  renovation: RenovationSignal | null;
  findings: SalgsoppgaveFindings | null;
};

export type AdviserOptions = {
  diligenceStrictness: "never" | "for_below_market" | "for_top_picks" | "always";
  isTopPick?: boolean;     // populated by orchestrator after all advisers run; nullable on first pass
  weights?: Partial<Record<string, number>>;
};

export type Adviser = {
  readonly id: "value" | "lifestyle" | "risk";
  readonly philosophy: string;
  evaluate(ctx: ListingContext, profile: Profile, opts: AdviserOptions): AdviserResult;
};

export const BELOW_MARKET_THRESHOLD_PCT = -8;

// Above this number of comparables, a single kommune-level median masks
// neighborhood-scale price variation (Oslo n=8103, Bergen 2343, Trondheim 2191,
// Bærum 1125, Stavanger 1017). When combined with a large absolute delta,
// the below-market signal may reflect intra-kommune positioning, not a deal.
export const COARSE_REFERENCE_N_THRESHOLD = 1000;
export const COARSE_REFERENCE_ABS_DELTA_PCT = 15;
