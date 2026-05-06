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
