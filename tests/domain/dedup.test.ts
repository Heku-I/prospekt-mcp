import { describe, expect, it } from "vitest";
import { dedupListings } from "../../src/domain/dedup.js";
import type { ListingSummary } from "../../src/domain/types.js";

function listing(overrides: Partial<ListingSummary>): ListingSummary {
  return {
    id: "x:1",
    portal: "hjem",
    url: "https://example.com/1",
    title: "title",
    address: null,
    postnr: null,
    kommune: null,
    coordinates: null,
    price: null,
    totalpris: null,
    fellesgjeld: null,
    felleskostnad: null,
    area_prom: null,
    area_bra: null,
    bedrooms: null,
    property_type: null,
    ownership_type: null,
    byggeår: null,
    primary_image: null,
    visning_next: null,
    posted_at: null,
    also_listed_on: [],
    ...overrides,
  };
}

describe("dedupListings — tier 1 (coordinates within 30m, price ±2%)", () => {
  it("collapses listings at near-identical coordinates with matching price", () => {
    const a = listing({ id: "hjem:1", portal: "hjem", url: "https://hjem.no/1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", url: "https://finn.no/99", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7157 }, price: 5_050_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(1);
    expect(r[0]!.portal).toBe("hjem");
    expect(r[0]!.also_listed_on).toEqual([{ portal: "finn", url: "https://finn.no/99" }]);
  });

  it("does NOT collapse when coordinates are 200m+ apart", () => {
    const a = listing({ id: "hjem:1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", kommune: "Oslo", coordinates: { lat: 59.9201, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("does NOT collapse when price diverges more than 2%", () => {
    const a = listing({ id: "hjem:1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_500_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("does NOT collapse when kommune differs", () => {
    const a = listing({ id: "hjem:1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", kommune: "Bærum", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("matches kommune case-insensitively", () => {
    const a = listing({ id: "hjem:1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", kommune: "OSLO", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(1);
  });
});

describe("dedupListings — tier 2 fallback (within 100m, area+bedrooms+price ±5%)", () => {
  it("collapses listings within 100m with matching area+bedrooms+price ±5% (price differs more than 2%)", () => {
    const a = listing({
      id: "hjem:1", portal: "hjem", url: "https://hjem.no/1",
      kommune: "Bærum", coordinates: { lat: 59.9214, lng: 10.6014 },
      price: 14_500_000, area_prom: 220, bedrooms: 5,
    });
    const b = listing({
      id: "finn:99", portal: "finn", url: "https://finn.no/99",
      kommune: "Bærum", coordinates: { lat: 59.9215, lng: 10.6015 },  // ~14m
      price: 15_000_000, area_prom: 220.3, bedrooms: 5,                // 3.4% price diff (within tier 2)
    });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(1);
    expect(r[0]!.portal).toBe("hjem");
  });

  it("does NOT collapse when bedrooms differ", () => {
    const a = listing({
      id: "hjem:1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 },
      price: 5_000_000, area_prom: 78, bedrooms: 2,
    });
    const b = listing({
      id: "finn:99", portal: "finn", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7157 },
      price: 5_200_000, area_prom: 78, bedrooms: 3,                    // bedrooms differ
    });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("does NOT collapse when area differs by more than 0.5 m²", () => {
    const a = listing({
      id: "hjem:1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 },
      price: 5_000_000, area_prom: 78, bedrooms: 2,
    });
    const b = listing({
      id: "finn:99", portal: "finn", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7157 },
      price: 5_200_000, area_prom: 80, bedrooms: 2,                    // 2 m² diff
    });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });
});

describe("dedupListings — trust order", () => {
  it("keeps Hjem over Finn when both match", () => {
    const a = listing({ id: "finn:1", portal: "finn", url: "https://finn.no/1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "hjem:99", portal: "hjem", url: "https://hjem.no/99", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(1);
    expect(r[0]!.portal).toBe("hjem");
    expect(r[0]!.also_listed_on).toEqual([{ portal: "finn", url: "https://finn.no/1" }]);
  });

  it("keeps Finn over TASS when both match", () => {
    const a = listing({ id: "tass:1", portal: "tass", url: "https://tass.no/1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", url: "https://finn.no/99", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(1);
    expect(r[0]!.portal).toBe("finn");
    expect(r[0]!.also_listed_on).toEqual([{ portal: "tass", url: "https://tass.no/1" }]);
  });

  it("preserves a pre-existing also_listed_on entry through merging", () => {
    const a = listing({ id: "hjem:1", portal: "hjem", url: "https://hjem.no/1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000, also_listed_on: [{ portal: "tass", url: "https://tass.no/old" }] });
    const b = listing({ id: "finn:99", portal: "finn", url: "https://finn.no/99", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(1);
    expect(r[0]!.also_listed_on).toEqual([
      { portal: "tass", url: "https://tass.no/old" },
      { portal: "finn", url: "https://finn.no/99" },
    ]);
  });
});

describe("dedupListings — pass-through", () => {
  it("passes listings without coordinates through unchanged (cannot dedup)", () => {
    const a = listing({ id: "hjem:1", coordinates: null, kommune: "Oslo", price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", coordinates: null, kommune: "Oslo", price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("passes listings without kommune through unchanged", () => {
    const a = listing({ id: "hjem:1", kommune: null, coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", kommune: null, coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("returns input unchanged when no duplicates", () => {
    const a = listing({ id: "hjem:1", url: "https://hjem.no/1", kommune: "Oslo", coordinates: { lat: 59.9183, lng: 10.7156 }, price: 5_000_000 });
    const b = listing({ id: "finn:99", portal: "finn", url: "https://finn.no/99", kommune: "Oslo", coordinates: { lat: 59.9242, lng: 10.7569 }, price: 4_200_000 });
    const r = dedupListings([a, b]);
    expect(r.length).toBe(2);
  });

  it("returns empty for empty input", () => {
    expect(dedupListings([])).toEqual([]);
  });
});
