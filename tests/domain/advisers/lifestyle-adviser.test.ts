import { describe, it, expect } from "vitest";
import { lifestyleAdviser } from "../../../src/domain/advisers/lifestyle-adviser.js";
import type { ListingContext, AdviserOptions } from "../../../src/domain/advisers/types.js";
import type { Profile } from "../../../src/domain/profile.js";

const baseListing = {
  id: "finn:1", portal: "finn", url: "u", title: "t",
  bedrooms: 3, area_prom: 75, byggeår: 2000, coordinates: null,
} as any;

function ctx(tags: any[]): ListingContext {
  return { listing: baseListing, tags, market: null, renovation: null, findings: null };
}

const opts: AdviserOptions = { diligenceStrictness: "never" };

describe("lifestyle adviser", () => {
  it("rewards full must-have coverage", () => {
    const profile: Profile = {
      name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never",
      must_have: ["balkong", "heis"],
    };
    const r = lifestyleAdviser.evaluate(ctx(["balkong", "heis"]), profile, opts);
    expect(r.score).toBeGreaterThan(0.7);
  });

  it("penalizes must-have miss", () => {
    const profile: Profile = {
      name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never",
      must_have: ["balkong", "heis", "parkering"],
    };
    const r = lifestyleAdviser.evaluate(ctx(["balkong"]), profile, opts);
    // 1 of 3 matches; missing 2 must-haves penalizes 0.30 from must_have_coverage
    expect(r.score).toBeLessThan(0.5);
  });

  it("hard-excludes on dealbreaker hit", () => {
    const profile: Profile = {
      name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never",
      dealbreakers: ["ground_floor"],
    };
    const r = lifestyleAdviser.evaluate(ctx(["ground_floor"]), profile, opts);
    expect(r.score).toBe(0);
    expect(r.flags.some((f) => f.startsWith("dealbreaker_hit:"))).toBe(true);
  });

  it("low confidence when transit must-have but no coords", () => {
    const profile: Profile = {
      name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never",
      must_have: ["near_t-bane"],
    };
    const r = lifestyleAdviser.evaluate(ctx([]), profile, opts);
    expect(r.confidence).toBeLessThan(0.5);
  });

  it("byggeår_pref applies", () => {
    const profile: Profile = {
      name: "t", created_at: "x", query_type: "buy", diligence_strictness: "never",
      byggeår_pref: { min: 2010, weight: 0.5 },
    };
    const oldListing = ctx([]);
    (oldListing.listing as any).byggeår = 1970;
    const r = lifestyleAdviser.evaluate(oldListing, profile, opts);
    const comp = r.components.find((c) => c.name === "byggeår_match");
    expect(comp?.value).toBeLessThan(0.5);
  });
});
