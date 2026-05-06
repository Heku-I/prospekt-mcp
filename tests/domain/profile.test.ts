import { describe, it, expect } from "vitest";
import { profileSchema, type Profile } from "../../src/domain/profile.js";

describe("profile schema", () => {
  it("accepts a minimal valid profile", () => {
    const p: Profile = profileSchema.parse({
      name: "test",
      created_at: "2026-05-06T00:00:00Z",
      query_type: "buy",
      diligence_strictness: "for_below_market",
    });
    expect(p.name).toBe("test");
  });

  it("rejects an invalid query_type", () => {
    expect(() =>
      profileSchema.parse({
        name: "x",
        created_at: "2026-05-06T00:00:00Z",
        query_type: "invalid",
        diligence_strictness: "for_below_market",
      }),
    ).toThrow();
  });

  it("rejects unknown diligence values", () => {
    expect(() =>
      profileSchema.parse({
        name: "x", created_at: "2026-05-06T00:00:00Z", query_type: "buy",
        diligence_strictness: "sometimes",
      }),
    ).toThrow();
  });

  it("accepts a full profile with all optional fields", () => {
    const full: Profile = profileSchema.parse({
      name: "primary-flat-oslo",
      created_at: "2026-05-06T00:00:00Z",
      query_type: "buy",
      hard_filters: { price_max: 6_500_000, bedrooms_min: 2, kommune: ["oslo"] },
      must_have: ["balkong", "near_t-bane", "near_trikk", "bredbånd"],
      nice_to_have: ["heis"],
      dealbreakers: ["ground_floor"],
      byggeår_pref: { min: 1980, weight: 0.5 },
      fellesgjeld_aversion: 0.7,
      oppussingsobjekt_tolerance: "ok",
      diligence_strictness: "for_below_market",
    });
    expect(full.must_have).toEqual(["balkong", "near_t-bane", "near_trikk", "bredbånd"]);
  });
});
