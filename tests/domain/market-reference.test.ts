import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadMarketReference, lookupMarketReference } from "../../src/domain/market-reference.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, "..", "fixtures", "ssb-prices-sample.json");

describe("market-reference", () => {
  it("loads valid SSB sample", async () => {
    const raw = await readFile(fixturePath, "utf8");
    const ref = loadMarketReference(JSON.parse(raw));
    expect(ref.version).toBe("ssb_sample");
    expect(ref.entries.size).toBe(2);
  });

  it("looks up kommune+property_type exact match", async () => {
    const raw = await readFile(fixturePath, "utf8");
    const ref = loadMarketReference(JSON.parse(raw));
    const result = lookupMarketReference(ref, { kommuneCode: "0301", propertyType: "leilighet" });
    expect(result.found).toBe(true);
    expect(result.ref?.median_price_per_m2).toBe(89500);
    expect(result.ref?.granularity).toBe("kommune");
  });

  it("falls back to fylke when kommune unavailable", async () => {
    const raw = await readFile(fixturePath, "utf8");
    const ref = loadMarketReference(JSON.parse(raw));
    const result = lookupMarketReference(ref, { kommuneCode: "0301", fylkeCode: "03", propertyType: "enebolig" });
    expect(result.found).toBe(true);
    expect(result.ref?.granularity).toBe("fylke");
    expect(result.notes).toMatch(/fallback to fylke/i);
  });

  it("returns found=false when neither kommune nor fylke available", async () => {
    const raw = await readFile(fixturePath, "utf8");
    const ref = loadMarketReference(JSON.parse(raw));
    const result = lookupMarketReference(ref, { kommuneCode: "9999", propertyType: "tomt" });
    expect(result.found).toBe(false);
    expect(result.ref).toBeNull();
  });

  it("rejects malformed data with clear error", () => {
    expect(() => loadMarketReference({ wrong: "shape" })).toThrow(/schema/i);
  });
});
