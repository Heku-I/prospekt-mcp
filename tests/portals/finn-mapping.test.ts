import { describe, expect, it } from "vitest";
import {
  FINN_SUPPORTED_SORTS,
  fromCanonicalSort,
  toCanonicalOwnershipType,
  toCanonicalPropertyType,
  toFinnPropertyType,
  toFinnOwnershipType,
} from "../../src/portals/finn-mapping.js";

describe("toCanonicalPropertyType (finn)", () => {
  it("maps known Finn description strings to canonical types", () => {
    expect(toCanonicalPropertyType("Leilighet")).toBe("leilighet");
    expect(toCanonicalPropertyType("Enebolig")).toBe("enebolig");
    expect(toCanonicalPropertyType("Tomannsbolig")).toBe("tomannsbolig");
    expect(toCanonicalPropertyType("Rekkehus")).toBe("rekkehus");
    expect(toCanonicalPropertyType("Hytte")).toBe("hytte");
    expect(toCanonicalPropertyType("Tomt")).toBe("tomt");
  });

  it("returns null for unknown / empty", () => {
    expect(toCanonicalPropertyType("Slott")).toBeNull();
    expect(toCanonicalPropertyType(null)).toBeNull();
    expect(toCanonicalPropertyType("")).toBeNull();
  });
});

describe("toCanonicalOwnershipType (finn)", () => {
  it("maps known Finn description strings to canonical types", () => {
    expect(toCanonicalOwnershipType("Selveier")).toBe("selveier");
    expect(toCanonicalOwnershipType("Andel")).toBe("andel");
    expect(toCanonicalOwnershipType("Aksje")).toBe("aksje");
  });

  it("trims trailing whitespace observed in Finn responses", () => {
    expect(toCanonicalOwnershipType("Andel ")).toBe("andel");
    expect(toCanonicalOwnershipType(" Selveier ")).toBe("selveier");
  });

  it("returns null for unknown / empty", () => {
    expect(toCanonicalOwnershipType("Annet")).toBeNull();
    expect(toCanonicalOwnershipType(undefined)).toBeNull();
  });
});

describe("toFinn* (canonical → Finn numeric codes)", () => {
  it("maps property types to Finn numeric strings", () => {
    expect(toFinnPropertyType("enebolig")).toBe("1");
    expect(toFinnPropertyType("tomannsbolig")).toBe("2");
    expect(toFinnPropertyType("leilighet")).toBe("3");
    expect(toFinnPropertyType("rekkehus")).toBe("4");
    expect(toFinnPropertyType("tomt")).toBe("14");
  });

  it("returns null for hytte (Finn keeps leisure homes in a separate vertical)", () => {
    expect(toFinnPropertyType("hytte")).toBeNull();
  });

  it("maps ownership types to Finn numeric strings (note: non-sequential)", () => {
    expect(toFinnOwnershipType("selveier")).toBe("3");
    expect(toFinnOwnershipType("andel")).toBe("4");
    expect(toFinnOwnershipType("aksje")).toBe("2");
  });
});

describe("fromCanonicalSort (finn)", () => {
  it("maps canonical sort to Finn sort strings", () => {
    expect(fromCanonicalSort("newest")).toBe("PUBLISHED_DESC");
    expect(fromCanonicalSort("price_asc")).toBe("PRICE_ASKING_ASC");
    expect(fromCanonicalSort("price_desc")).toBe("PRICE_ASKING_DESC");
    expect(fromCanonicalSort("area_desc")).toBe("AREA_PROM_DESC");
  });
});

describe("FINN_SUPPORTED_SORTS", () => {
  it("contains all four canonical sort dimensions", () => {
    expect(FINN_SUPPORTED_SORTS.has("newest")).toBe(true);
    expect(FINN_SUPPORTED_SORTS.has("price_asc")).toBe(true);
    expect(FINN_SUPPORTED_SORTS.has("price_desc")).toBe(true);
    expect(FINN_SUPPORTED_SORTS.has("area_desc")).toBe(true);
  });
});
