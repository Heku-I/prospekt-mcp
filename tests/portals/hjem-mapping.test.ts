import { describe, it, expect } from "vitest";
import {
  toCanonicalPropertyType,
  toCanonicalOwnershipType,
  fromCanonicalSort,
} from "../../src/portals/hjem-mapping.js";

describe("hjem-mapping", () => {
  it("maps property types from Hjem strings to canonical", () => {
    expect(toCanonicalPropertyType("Leilighet")).toBe("leilighet");
    expect(toCanonicalPropertyType("Enebolig")).toBe("enebolig");
    expect(toCanonicalPropertyType("Tomt")).toBe("tomt");
    expect(toCanonicalPropertyType("Garasje")).toBeNull();
  });

  it("maps ownership types", () => {
    expect(toCanonicalOwnershipType("Selveier")).toBe("selveier");
    expect(toCanonicalOwnershipType("Andelsbolig")).toBe("andel");
    expect(toCanonicalOwnershipType("Aksjebolig")).toBe("aksje");
    expect(toCanonicalOwnershipType("Annet")).toBeNull();
  });

  it("converts canonical sort to Hjem query value", () => {
    expect(fromCanonicalSort("newest")).toBe("PUBLISHED_DESC");
    expect(fromCanonicalSort("price_asc")).toBe("PRICE_ASC");
    expect(fromCanonicalSort("price_desc")).toBe("PRICE_DESC");
    expect(fromCanonicalSort("area_desc")).toBe("AREA_DESC");
  });
});
