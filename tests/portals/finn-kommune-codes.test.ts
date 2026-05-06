import { describe, expect, it } from "vitest";
import { listKnownKommuner, resolveFinnKommuneCode } from "../../src/portals/finn-kommune-codes.js";

describe("resolveFinnKommuneCode", () => {
  it("resolves Oslo (case-insensitive)", () => {
    expect(resolveFinnKommuneCode("Oslo")).toBe("0.20061");
    expect(resolveFinnKommuneCode("oslo")).toBe("0.20061");
    expect(resolveFinnKommuneCode("OSLO")).toBe("0.20061");
  });

  it("resolves the four largest cities", () => {
    expect(resolveFinnKommuneCode("Bergen")).toBe("1.22046.20220");
    expect(resolveFinnKommuneCode("Trondheim")).toBe("1.20016.20318");
    expect(resolveFinnKommuneCode("Stavanger")).toBe("1.20012.20196");
  });

  it("preserves Norwegian special characters", () => {
    expect(resolveFinnKommuneCode("Bærum")).toBe("1.20003.20045");
    expect(resolveFinnKommuneCode("Tromsø")).toBe("1.20019.20413");
    expect(resolveFinnKommuneCode("Bodø")).toBe("1.20018.20367");
    expect(resolveFinnKommuneCode("Ålesund")).toBe("1.20015.20282");
    expect(resolveFinnKommuneCode("Tønsberg")).toBe("1.20008.20133");
  });

  it("trims whitespace", () => {
    expect(resolveFinnKommuneCode("  Oslo  ")).toBe("0.20061");
  });

  it("returns null for unknown kommuner", () => {
    expect(resolveFinnKommuneCode("Atlantis")).toBeNull();
    expect(resolveFinnKommuneCode("Tatooine")).toBeNull();
  });

  it("returns null for empty / non-string input", () => {
    expect(resolveFinnKommuneCode("")).toBeNull();
    expect(resolveFinnKommuneCode(null as unknown as string)).toBeNull();
    expect(resolveFinnKommuneCode(undefined as unknown as string)).toBeNull();
  });
});

describe("listKnownKommuner", () => {
  it("returns at least 25 kommune names", () => {
    const list = listKnownKommuner();
    expect(list.length).toBeGreaterThanOrEqual(25);
  });

  it("returns lowercased names", () => {
    const list = listKnownKommuner();
    for (const name of list) {
      expect(name).toBe(name.toLowerCase());
    }
  });
});
