import { describe, it, expect } from "vitest";
import { extractTags } from "../../src/domain/tag-extraction.js";
import { loadTransitStations } from "../../src/domain/transit.js";
import transitSample from "../fixtures/transit-stations-sample.json" with { type: "json" };

const transit = loadTransitStations(transitSample);

describe("tag extraction", () => {
  it("extracts feature tags from features map", () => {
    const tags = extractTags(
      {
        id: "x:1", portal: "finn", url: "u", title: "t", coordinates: null,
        features: { balkong: "ja", heis: "ja", parkering: "egen" },
      } as any,
      transit,
    );
    expect(tags).toContain("balkong");
    expect(tags).toContain("heis");
    expect(tags).toContain("parkering");
  });

  it("extracts text-derived tags from description", () => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u", title: "t",
        description: "Fantastisk lys leilighet med utsikt mot fjorden", coordinates: null,
      } as any,
      transit,
    );
    expect(tags).toContain("light");
    expect(tags).toContain("sea_view");
  });

  it("extracts text-derived tags from listing.title (compact summaries)", () => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u",
        title: "Sørvendt enebolig med trippelgarasje, terrasse og fri utsikt",
        coordinates: null,
      } as any,
      transit,
    );
    expect(tags).toContain("south_facing");
    expect(tags).toContain("garasje");
    expect(tags).toContain("terrasse");
    expect(tags).toContain("view");
  });

  it("title extraction does NOT pick up unrelated keywords", () => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u", title: "Pen leilighet sentralt", coordinates: null } as any,
      transit,
    );
    expect(tags).not.toContain("garasje");
    expect(tags).not.toContain("terrasse");
    expect(tags).not.toContain("view");
  });

  it("adds transit tags via coords", () => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u", title: "t", coordinates: { lat: 59.9264, lng: 10.7053 } } as any,
      transit,
    );
    expect(tags).toContain("near_t-bane");
  });

  it("returns no transit tags when coords missing", () => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u", title: "t", coordinates: null } as any,
      transit,
    );
    expect(tags.filter((t) => t.startsWith("near_"))).toEqual([]);
  });

  it("does not yield duplicates", () => {
    const tags = extractTags(
      {
        id: "x:1", portal: "finn", url: "u", title: "t",
        coordinates: { lat: 59.9264, lng: 10.7053 },
        description: "balkong og heis",
        features: { balkong: "ja", heis: "ja" },
      } as any,
      transit,
    );
    const set = new Set(tags);
    expect(set.size).toBe(tags.length);
  });

  it("filters out 'nei' or '0' feature values", () => {
    const tags = extractTags(
      {
        id: "x:1", portal: "finn", url: "u", title: "t", coordinates: null,
        features: { balkong: "nei", heis: "0", parkering: "egen" },
      } as any,
      transit,
    );
    expect(tags).not.toContain("balkong");
    expect(tags).not.toContain("heis");
    expect(tags).toContain("parkering");
  });

  it.each([
    ["sørvendt balkong", ["south_facing"]],
    ["nordøstvendt", ["north_facing"]],
    ["nordvestvendt fasade", ["north_facing"]],
    ["toppleilighet i 11. etasje", ["top_floor"]],
    ["leilighet i 1. etg", ["ground_floor"]],
    ["leilighet i 21. etg", []],            // regression: must NOT tag ground_floor
    ["leilighet i 11. etasje", []],         // regression: must NOT tag ground_floor
    ["hjørneleilighet med fri utsikt", ["corner", "view"]],
    ["rolig gate, barnevennlig", ["quiet"]],
  ])("text pattern: %s tags %s", (text, expectedTags) => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u", title: "t",
        coordinates: null, description: text } as any,
      transit,
    );
    for (const expected of expectedTags) {
      expect(tags).toContain(expected);
    }
    // Also assert ground_floor is NOT in the tags for cases where it shouldn't be
    if (!expectedTags.includes("ground_floor")) {
      expect(tags).not.toContain("ground_floor");
    }
  });

  it.each([
    ["nei", false],
    ["0", false],
    ["false", false],
    ["ingen", false],
    ["ikke", false],
    ["-", false],
    ["", false],
    ["ja", true],
    ["egen", true],
    ["1", true],
  ])("feature value '%s' is treated as %s", (value, expected) => {
    const tags = extractTags(
      { id: "x:1", portal: "finn", url: "u", title: "t", coordinates: null,
        features: { balkong: value }, description: "" } as any,
      transit,
    );
    if (expected) {
      expect(tags).toContain("balkong");
    } else {
      expect(tags).not.toContain("balkong");
    }
  });
});
