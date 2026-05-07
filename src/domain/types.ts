// src/domain/types.ts
export type PortalName = "hjem" | "finn" | "tass";

export type PropertyType =
  | "leilighet"
  | "enebolig"
  | "rekkehus"
  | "tomannsbolig"
  | "hytte"
  | "tomt";

export type OwnershipType = "selveier" | "andel" | "aksje";

export type QueryType = "buy" | "rent";

export type Sort = "price_asc" | "price_desc" | "newest" | "area_desc";

export type ResponseMode = "compact" | "full";

export type SourceWarning = {
  portal: PortalName;
  reason:
    | "rate_limited"
    | "circuit_open"
    | "disabled"
    | "fetch_failed"
    | "parse_failed"
    | "sort_unsupported"
    | "unknown_location";
  since?: string;
};

/**
 * Internal listing model. All fields except `id`, `portal`, `url`, and `title` are nullable.
 * Null fields are omitted at the MCP boundary by domain/response-shaping.ts.
 */
export type ListingSummary = {
  id: string;
  portal: PortalName;
  url: string;
  title: string;
  address: string | null;
  postnr: string | null;
  kommune: string | null;
  coordinates: { lat: number; lng: number } | null;
  price: number | null;
  totalpris: number | null;
  fellesgjeld: number | null;
  felleskostnad: number | null;
  area_prom: number | null;
  area_bra: number | null;
  bedrooms: number | null;
  property_type: PropertyType | null;
  ownership_type: OwnershipType | null;
  byggeår: number | null;
  primary_image: string | null;
  visning_next: string | null;
  posted_at: string | null;
  also_listed_on: { portal: PortalName; url: string }[];
};

export type ListingDetails = ListingSummary & {
  description: string | null;
  images: string[];
  visning: string[];
  features: Record<string, string>;
  documents: {
    salgsoppgave_url: string | null;
    egenerklæring_url: string | null;
  };
  megler: {
    name: string;
    firm: string;
    phone: string | null;
    email: string | null;
  } | null;
};

export type SearchCriteria = {
  query_type: QueryType;
  portals: PortalName[];
  location?: { kommune?: string[]; postnr?: string[] };
  price_min?: number;
  price_max?: number;
  area_min?: number;
  area_max?: number;
  bedrooms_min?: number;
  property_type?: PropertyType[];
  ownership_type?: OwnershipType[];
  /** Kommune names to drop after merge. Case-insensitive. Listings with null kommune pass through. */
  kommune_exclude?: string[];
  sort: Sort;
  limit: number;
};

// === v0.2 additions ===

export type SalgsoppgaveFindings = {
  reviewed_at: string;
  reviewed_by: "agent" | "user";
  tilstandsrapport: {
    has_tg3: boolean;
    tg2_count: number;
    affected_areas: string[];
    estimated_remediation_nok: number | null;
    summary: string;
  } | null;
  fellesgjeld: {
    current: number;
    monthly_repayment: number;
    interest_rate_pct: number;
    fixed_until: string | null;
    upcoming_major_works: { description: string; est_cost_per_unit_nok: number; planned_year: number | null }[];
    rate_jump_risk: "low" | "moderate" | "high" | null;
  } | null;
  encumbrances: { type: string; description: string }[];
  energimerke: { rating: "A"|"B"|"C"|"D"|"E"|"F"|"G"; year: number } | null;
  special_clauses: string[];
  red_flags: string[];
  notes: string | null;
};

export type RenovationLevel = "none" | "possible" | "likely" | "extensive";

export type RenovationSignal = {
  level: RenovationLevel;
  confidence: number;       // 0..1
  evidence: string[] | null;
};

export type MarketPosition = {
  delta_vs_median_pct: number;
  n_comparables: number;
  ref_period: string;
  granularity: "kommune" | "postnr" | "fylke";
};
