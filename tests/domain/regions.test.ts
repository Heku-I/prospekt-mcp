import { describe, it, expect } from "vitest";
import { loadRegions, resolveRegion } from "../../src/domain/regions.js";

const fixture = {
  version: "regions_test",
  fetched_at: "2026-05-07T00:00:00Z",
  source: { name: "test", license: "MIT", notes: "test fixture" },
  regions: {
    greater_oslo_east: {
      label: "Greater Oslo (east)",
      kommuner: ["lillestrøm", "lørenskog"],
    },
    greater_oslo_west: {
      label: "Greater Oslo (west)",
      kommuner: ["bærum", "asker"],
    },
    greater_oslo_all: {
      label: "Greater Oslo (all)",
      kommuner: ["oslo"],
      include_regions: ["greater_oslo_east", "greater_oslo_west"],
    },
    cyclic_a: {
      label: "Cycle A",
      kommuner: ["a"],
      include_regions: ["cyclic_b"],
    },
    cyclic_b: {
      label: "Cycle B",
      kommuner: ["b"],
      include_regions: ["cyclic_a"],
    },
  },
};

describe("regions", () => {
  it("loads region groupings", () => {
    const r = loadRegions(fixture);
    expect(r.regions.size).toBe(5);
    expect(r.regions.get("greater_oslo_east")?.kommuner).toEqual(["lillestrøm", "lørenskog"]);
  });

  it("resolves a single region to its kommune list", () => {
    const r = loadRegions(fixture);
    const result = resolveRegion(r, ["greater_oslo_east"]);
    expect(result.kommuner).toEqual(expect.arrayContaining(["lillestrøm", "lørenskog"]));
    expect(result.unknown).toEqual([]);
  });

  it("resolves multiple regions and de-duplicates", () => {
    const r = loadRegions(fixture);
    const result = resolveRegion(r, ["greater_oslo_east", "greater_oslo_east"]);
    const set = new Set(result.kommuner);
    expect(set.size).toBe(result.kommuner.length);
  });

  it("expands include_regions transitively", () => {
    const r = loadRegions(fixture);
    const result = resolveRegion(r, ["greater_oslo_all"]);
    expect(result.kommuner).toEqual(expect.arrayContaining(["oslo", "lillestrøm", "lørenskog", "bærum", "asker"]));
  });

  it("reports unknown region keys without crashing", () => {
    const r = loadRegions(fixture);
    const result = resolveRegion(r, ["greater_oslo_east", "made_up_region"]);
    expect(result.kommuner).toEqual(expect.arrayContaining(["lillestrøm", "lørenskog"]));
    expect(result.unknown).toEqual(["made_up_region"]);
  });

  it("does not loop forever on cyclic include_regions", () => {
    const r = loadRegions(fixture);
    const result = resolveRegion(r, ["cyclic_a"]);
    expect(result.kommuner).toEqual(expect.arrayContaining(["a", "b"]));
  });
});
