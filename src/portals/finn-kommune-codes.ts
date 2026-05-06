/**
 * Static map: canonical kommune name (lowercased, æøå preserved) → Finn hierarchical code.
 *
 * Source: extracted from a live Finn /realestate/homes/search.html.data response on
 * 2026-05-04 (filters[] entry where name === "Område"). The full ~356-entry
 * Norwegian kommune list is available in every Finn search response; this seed
 * covers the 30 most-populated kommuner. Refresh / extend as a good-first-issue PR.
 *
 * Code format: "fylke.kommune" (e.g., "0.20061" for Oslo) or
 *              "fylke.subregion.kommune" (e.g., "1.20003.22105" for Lillestrøm).
 */
const FINN_KOMMUNE_CODES: Readonly<Record<string, string>> = {
  oslo: "0.20061",
  bergen: "1.22046.20220",
  trondheim: "1.20016.20318",
  stavanger: "1.20012.20196",
  bærum: "1.20003.20045",
  kristiansand: "1.22042.20179",
  drammen: "1.20007.20110",
  asker: "1.20003.20046",
  lillestrøm: "1.20003.22105",
  sandnes: "1.20012.20195",
  tromsø: "1.20019.20413",
  sarpsborg: "1.20002.20023",
  skien: "1.20009.20147",
  fredrikstad: "1.20002.20024",
  larvik: "1.20008.20135",
  ålesund: "1.20015.20282",
  tønsberg: "1.20008.20133",
  sandefjord: "1.20008.20134",
  lørenskog: "1.20003.20052",
  haugesund: "1.20012.20197",
  bodø: "1.20018.20367",
  arendal: "1.22042.20166",
  ullensaker: "1.20003.20056",
  eidsvoll: "1.20003.20058",
  hamar: "1.22034.20063",
  lillehammer: "1.22034.20084",
  moss: "1.20002.20022",
  halden: "1.20002.20021",
  porsgrunn: "1.20009.20146",
  kongsberg: "1.20007.20111",
};

export function resolveFinnKommuneCode(kommune: string): string | null {
  if (typeof kommune !== "string") return null;
  const key = kommune.trim().toLowerCase();
  if (key.length === 0) return null;
  return FINN_KOMMUNE_CODES[key] ?? null;
}

export function listKnownKommuner(): string[] {
  return Object.keys(FINN_KOMMUNE_CODES);
}
