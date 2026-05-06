import { describe, it, expect } from "vitest";
import {
  shapeListingSummary,
  shapeListingDetails,
} from "../../src/domain/response-shaping.js";
import type { ListingDetails, ListingSummary } from "../../src/domain/types.js";

const baseSummary: ListingSummary = {
  id: "hjem:abc",
  portal: "hjem",
  url: "https://www.hjem.no/eiendom/abc",
  title: "Test",
  address: "Eksempelveien 1",
  postnr: null,
  kommune: null,
  coordinates: null,
  price: 5_000_000,
  totalpris: null,
  fellesgjeld: null,
  felleskostnad: null,
  area_prom: 60,
  area_bra: null,
  bedrooms: null,
  property_type: null,
  ownership_type: null,
  byggeår: null,
  primary_image: null,
  visning_next: null,
  posted_at: null,
  also_listed_on: [],
};

describe("shapeListingSummary", () => {
  it("omits null fields and empty arrays in compact mode", () => {
    const out = shapeListingSummary(baseSummary, "compact") as Record<string, unknown>;
    expect(out["id"]).toBe("hjem:abc");
    expect(out["price"]).toBe(5_000_000);
    expect(out["address"]).toBe("Eksempelveien 1");
    expect(out["postnr"]).toBeUndefined();
    expect(out["kommune"]).toBeUndefined();
    expect(out["also_listed_on"]).toBeUndefined();
  });

  it("preserves also_listed_on when non-empty", () => {
    const out = shapeListingSummary(
      {
        ...baseSummary,
        also_listed_on: [{ portal: "finn", url: "https://www.finn.no/realestate/homes/ad.html?finnkode=1" }],
      },
      "compact",
    ) as Record<string, unknown>;
    expect(out["also_listed_on"]).toEqual([
      { portal: "finn", url: "https://www.finn.no/realestate/homes/ad.html?finnkode=1" },
    ]);
  });
});

const baseDetails: ListingDetails = {
  ...baseSummary,
  description: "x".repeat(2000),
  images: Array.from({ length: 12 }, (_, i) => `https://cdn.example/${i}.jpg`),
  visning: [],
  features: {
    energimerke: "B",
    "p-rom": "60",
    irrelevant: "should_be_dropped_in_compact",
  },
  documents: { salgsoppgave_url: null, egenerklæring_url: null },
  megler: { name: "Ola", firm: "Megler AS", phone: "12345678", email: null },
};

describe("shapeListingDetails", () => {
  it("compact mode: truncates description, caps images, whitelists features, omits megler", () => {
    const out = shapeListingDetails(baseDetails, "compact") as Record<string, unknown>;
    expect((out["description"] as string).length).toBeLessThanOrEqual(800);
    expect(out["description_truncated"]).toBe(true);
    expect((out["images"] as string[]).length).toBe(5);
    expect(out["image_count"]).toBe(12);
    expect(out["features"]).toEqual({ energimerke: "B", "p-rom": "60" });
    expect(out["megler"]).toBeUndefined();
  });

  it("full mode: returns description untruncated, all images, all features, megler block", () => {
    const out = shapeListingDetails(baseDetails, "full") as Record<string, unknown>;
    expect((out["description"] as string).length).toBe(2000);
    expect(out["description_truncated"]).toBeUndefined();
    expect((out["images"] as string[]).length).toBe(12);
    expect(out["image_count"]).toBe(12);
    expect((out["features"] as Record<string, string>)["irrelevant"]).toBe("should_be_dropped_in_compact");
    expect(out["megler"]).toEqual({ name: "Ola", firm: "Megler AS", phone: "12345678" });
  });
});
