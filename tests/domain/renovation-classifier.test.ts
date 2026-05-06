import { describe, it, expect } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyRenovation, loadRenovationPatterns } from "../../src/domain/renovation-classifier.js";
import patternsSample from "../fixtures/renovation-patterns-sample.json" with { type: "json" };

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES_ROOT = join(here, "..", "fixtures", "renovation-classifier");
const LEVELS = ["none", "possible", "likely", "extensive"] as const;

const patterns = loadRenovationPatterns(patternsSample);

describe("renovation classifier", () => {
  for (const expectedLevel of LEVELS) {
    it(`classifies ${expectedLevel} fixtures correctly`, async () => {
      const dir = join(FIXTURES_ROOT, expectedLevel);
      const files = (await readdir(dir)).filter((f) => f.endsWith(".txt"));
      expect(files.length).toBeGreaterThanOrEqual(10);
      const misses: string[] = [];
      for (const f of files) {
        const text = await readFile(join(dir, f), "utf8");
        const sig = classifyRenovation({ description: text, byggeår: null }, patterns, null);
        if (sig.level !== expectedLevel) misses.push(`${f}: expected ${expectedLevel}, got ${sig.level}`);
      }
      expect(misses, misses.join("\n")).toEqual([]);
    });
  }

  it("uses structural rules when description weak", () => {
    const sig = classifyRenovation(
      { description: "kjekk leilighet", byggeår: 1958 },
      patterns,
      { delta_vs_median_pct: -20, n_comparables: 10, ref_period: "x", granularity: "kommune" },
    );
    expect(sig.level === "possible" || sig.level === "likely").toBe(true);
  });

  it("evidence is null when explain=false (default)", () => {
    const sig = classifyRenovation({ description: "oppussingsobjekt", byggeår: null }, patterns, null);
    expect(sig.evidence).toBeNull();
  });

  it("evidence populated when explain=true", () => {
    const sig = classifyRenovation({ description: "oppussingsobjekt", byggeår: null }, patterns, null, { explain: true });
    expect(sig.evidence).toBeTruthy();
    expect(sig.evidence!.length).toBeGreaterThan(0);
  });
});
