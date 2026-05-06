// src/portals/types.ts
import type {
  ListingDetails,
  ListingSummary,
  PortalName,
  SearchCriteria,
  Sort,
  SourceWarning,
} from "../domain/types.js";

export type SearchResult = {
  listings: ListingSummary[];
  total_estimated: number;
};

export type LocationInput = {
  kommune?: string[];
  postnr?: string[];
};

export interface PortalAdapter {
  readonly name: PortalName;
  readonly supportedSorts: ReadonlySet<Sort>;
  search(criteria: SearchCriteria): Promise<SearchResult>;
  getDetails(nativeId: string): Promise<ListingDetails>;
  resolveLocation(input: LocationInput): Promise<string[]>;
  parseUrl(url: string): { nativeId: string } | null;
  healthCheck(): Promise<{ ok: boolean; reason?: string }>;
}

export type SafeSearchResult = {
  listings: ListingSummary[];
  total_estimated: number;
  warning?: SourceWarning;
};

export type SafeDetailsResult = {
  details?: ListingDetails;
  warning?: SourceWarning;
};

export interface PortalGate {
  readonly name: PortalName;
  isEnabled(): boolean;
  searchSafe(criteria: SearchCriteria): Promise<SafeSearchResult>;
  getDetailsSafe(nativeId: string): Promise<SafeDetailsResult>;
}
