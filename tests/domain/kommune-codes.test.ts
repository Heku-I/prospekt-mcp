import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dataPath = join(here, "..", "..", "data", "kommune-codes.json");

describe("kommune-codes data", () => {
  it("has expected shape and Oslo entry present", async () => {
    const raw = await readFile(dataPath, "utf8");
    const data = JSON.parse(raw);
    expect(data.version).toMatch(/^kommune_\d{4}$/);
    expect(Array.isArray(data.kommuner)).toBe(true);
    const oslo = data.kommuner.find((k: any) => k.name === "oslo");
    expect(oslo).toBeDefined();
    expect(oslo.ssb_code).toBe("0301");
    expect(oslo.fylke_code).toBe("03");
  });

  it("every entry passes structural invariants", async () => {
    const raw = await readFile(dataPath, "utf8");
    const data = JSON.parse(raw);
    const codes = new Set<string>();
    const names = new Set<string>();
    for (const k of data.kommuner) {
      expect(k.ssb_code).toMatch(/^\d{4}$/);
      expect(k.fylke_code).toMatch(/^\d{2}$/);
      expect(k.fylke_code).toBe(k.ssb_code.slice(0, 2));
      expect(typeof k.fylke_name).toBe("string");
      expect(k.fylke_name.length).toBeGreaterThan(0);
      expect(Array.isArray(k.aliases)).toBe(true);
      expect(k.name).toBe(k.name.toLowerCase());
      expect(codes.has(k.ssb_code)).toBe(false);
      codes.add(k.ssb_code);
      expect(names.has(k.name)).toBe(false);
      names.add(k.name);
    }
  });
});
