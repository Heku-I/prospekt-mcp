import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { finnParseUrl, parseFinnSearchJson } from "../../src/portals/finn.js";
import { createFinnAdapter } from "../../src/portals/finn.js";

const here = dirname(fileURLToPath(import.meta.url));

async function loadFixture(name: string): Promise<unknown> {
  const path = join(here, "..", "fixtures", name);
  const text = await readFile(path, "utf8");
  return JSON.parse(text);
}

describe("parseFinnSearchJson — sample fixture", () => {
  it("extracts 3 listings", async () => {
    const json = await loadFixture("finn-search-sample.json");
    const result = parseFinnSearchJson(json);
    expect(result.listings.length).toBe(3);
    expect(result.total_estimated).toBe(47);
  });

  it("maps the first listing to canonical fields", async () => {
    const json = await loadFixture("finn-search-sample.json");
    const result = parseFinnSearchJson(json);
    const first = result.listings[0]!;
    expect(first.id).toBe("finn:412345001");
    expect(first.portal).toBe("finn");
    expect(first.title).toBe("Lys 3-roms i Frogner");
    expect(first.address).toBe("Bygdøy allé 12");
    expect(first.kommune).toBe("Oslo");
    expect(first.postnr).toBeNull();             // not in Finn search response
    expect(first.byggeår).toBeNull();            // not in Finn search response
    expect(first.area_bra).toBeNull();           // not in Finn search response
    expect(first.fellesgjeld).toBeNull();        // not in Finn search response
    expect(first.price).toBe(7500000);
    expect(first.totalpris).toBe(7800000);
    expect(first.felleskostnad).toBe(4500);
    expect(first.area_prom).toBe(78);
    expect(first.bedrooms).toBe(2);
    expect(first.property_type).toBe("leilighet");
    expect(first.ownership_type).toBe("selveier");
    expect(first.url).toMatch(/finn\.no\/realestate\/homes\/ad\.html\?finnkode=412345001/);
    expect(first.coordinates).toEqual({ lat: 59.9183, lng: 10.7156 });
    expect(first.also_listed_on).toEqual([]);
    expect(first.posted_at).toBe(new Date(1777925946000).toISOString());
    expect(first.visning_next).toBe("2026-05-11T15:00:00.000+00:00");
    expect(first.primary_image).toBe("https://images.finncdn.no/example/412345001/primary.jpg");
  });

  it("handles trailing-whitespace ownership descriptions", async () => {
    const json = await loadFixture("finn-search-sample.json");
    const result = parseFinnSearchJson(json);
    const third = result.listings[2]!;
    // Listing 3 has owner_type_description: "Andel "
    expect(third.ownership_type).toBe("andel");
  });

  it("treats single-element area_range as area_prom", async () => {
    const json = await loadFixture("finn-search-sample.json");
    const result = parseFinnSearchJson(json);
    const second = result.listings[1]!;
    expect(second.area_prom).toBe(220);
  });
});

describe("parseFinnSearchJson — empty fixture", () => {
  it("returns empty listings + zero total", async () => {
    const json = await loadFixture("finn-search-empty.json");
    const result = parseFinnSearchJson(json);
    expect(result.listings).toEqual([]);
    expect(result.total_estimated).toBe(0);
  });
});

describe("parseFinnSearchJson — defensive cases", () => {
  it("skips listings missing id, url, or heading", () => {
    const json = {
      data: {
        results: {
          docs: [
            { heading: "no id", price_suggestion: { amount: 1000000 }, canonical_url: "https://www.finn.no/...?finnkode=1" },
            { ad_id: 2, price_suggestion: { amount: 2000000 }, canonical_url: "https://www.finn.no/...?finnkode=2" },  // no heading
            { ad_id: 3, heading: "no url", price_suggestion: { amount: 3000000 } },                                     // no url
          ],
          metadata: { result_size: { match_count: 3 } },
        },
      },
    };
    const result = parseFinnSearchJson(json);
    expect(result.listings).toEqual([]);
    expect(result.total_estimated).toBe(3);
  });

  it("treats area_range with size_from !== size_to as the average", () => {
    const json = {
      data: {
        results: {
          docs: [
            {
              ad_id: 100,
              heading: "range listing",
              location: "Storgata 1, Oslo",
              canonical_url: "https://www.finn.no/realestate/homes/ad.html?finnkode=100",
              area_range: { size_from: 50, size_to: 60 },
            },
          ],
          metadata: { result_size: { match_count: 1 } },
        },
      },
    };
    const result = parseFinnSearchJson(json);
    expect(result.listings[0]!.area_prom).toBe(55);
  });

  it("returns null for missing coordinates", () => {
    const json = {
      data: {
        results: {
          docs: [
            { ad_id: 200, heading: "no coords", location: "Storgata 2, Oslo", canonical_url: "https://www.finn.no/realestate/homes/ad.html?finnkode=200" },
          ],
          metadata: { result_size: { match_count: 1 } },
        },
      },
    };
    const result = parseFinnSearchJson(json);
    expect(result.listings[0]!.coordinates).toBeNull();
  });

  it("decodes a turbo-stream array input directly", () => {
    // Mini Finn-shaped Turbo-Stream array — decoder should run before parsing
    const arr: unknown[] = [
      { "_1": 2 },                                         // 0: root
      "data", { "_3": 4 },                                  // 1, 2
      "results", { "_5": 6, "_15": 16 },                    // 3, 4
      "docs", [7],                                          // 5, 6
      { "_8": 9, "_10": 11, "_12": 13, "_14": 15 },         // 7: doc
      "ad_id", 300,                                         // 8, 9
      "heading", "Mini",                                    // 10, 11
      "location", "Test gate 1, Oslo",                      // 12, 13
      "canonical_url", "https://www.finn.no/realestate/homes/ad.html?finnkode=300",  // 14, 15
      "metadata", { "_17": 18 },                            // 16: results.metadata
      "result_size", { "_19": 20 },                         // 17, 18
      "match_count", 1,                                     // 19, 20
    ];
    const result = parseFinnSearchJson(arr);
    expect(result.listings.length).toBe(1);
    expect(result.listings[0]!.id).toBe("finn:300");
  });
});

describe("finnParseUrl", () => {
  it("extracts finnkode from a canonical Finn URL", () => {
    expect(finnParseUrl("https://www.finn.no/realestate/homes/ad.html?finnkode=412345001"))
      .toEqual({ nativeId: "412345001" });
  });

  it("rejects non-Finn URLs", () => {
    expect(finnParseUrl("https://www.hjem.no/eiendom/abc")).toBeNull();
    expect(finnParseUrl("https://example.com/?finnkode=412345001")).toBeNull();
  });

  it("rejects malformed input", () => {
    expect(finnParseUrl("not a url")).toBeNull();
    expect(finnParseUrl("https://www.finn.no/realestate/homes/ad.html")).toBeNull();
  });

  it("accepts subdomains of finn.no", () => {
    expect(finnParseUrl("https://m.finn.no/realestate/homes/ad.html?finnkode=412345001"))
      .toEqual({ nativeId: "412345001" });
  });
});

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "text/x-script; charset=utf-8" },
  });
}

describe("createFinnAdapter.search", () => {
  it("calls the Finn .data endpoint with mapped query params and parses the response", async () => {
    const sample = await loadFixture("finn-search-sample.json");
    const fetch = vi.fn().mockResolvedValue(jsonResponse(sample));

    const adapter = createFinnAdapter({
      fetch,
      baseUrl: "https://www.finn.no",
      rateLimitMinIntervalMs: 0,
    });

    const result = await adapter.search({
      query_type: "buy",
      portals: ["finn"],
      location: { kommune: ["Oslo"] },
      price_max: 9000000,
      property_type: ["leilighet"],
      sort: "newest",
      limit: 10,
    });

    expect(result.listings.length).toBe(3);
    expect(fetch).toHaveBeenCalledTimes(1);
    const callUrl = String(fetch.mock.calls[0]![0]);
    expect(callUrl).toMatch(/finn\.no\/realestate\/homes\/search\.html\.data/);
    expect(callUrl).toContain("price_to=9000000");
    expect(callUrl).toContain("sort=PUBLISHED_DESC");
    expect(callUrl).toContain("property_type=3");           // leilighet → "3"
    expect(callUrl).toContain("location=0.20061");          // Oslo → "0.20061"
    expect(callUrl).toMatch(/_routes=routes%2Frealestate%2B%2F_search%2B%2F%24subvertical\.search%5B\.html%5D/);

    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["user-agent"]).toMatch(/prospekt-mcp/i);
  });

  it("skips hytte in property_type filter (Finn doesn't have hytte under /realestate/homes/)", async () => {
    const sample = await loadFixture("finn-search-empty.json");
    const fetch = vi.fn().mockResolvedValue(jsonResponse(sample));

    const adapter = createFinnAdapter({
      fetch,
      baseUrl: "https://www.finn.no",
      rateLimitMinIntervalMs: 0,
    });

    await adapter.search({
      query_type: "buy",
      portals: ["finn"],
      property_type: ["hytte", "leilighet"],   // hytte should be dropped, leilighet kept
      sort: "newest",
      limit: 10,
    });

    const callUrl = String(fetch.mock.calls[0]![0]);
    // Only leilighet (code "3") should appear, no extra property_type for hytte
    const matches = callUrl.match(/property_type=/g) ?? [];
    expect(matches.length).toBe(1);
    expect(callUrl).toContain("property_type=3");
  });

  it("propagates HTTP error", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("server error", { status: 500 }));
    const adapter = createFinnAdapter({
      fetch,
      baseUrl: "https://www.finn.no",
      rateLimitMinIntervalMs: 0,
    });
    await expect(
      adapter.search({
        query_type: "buy",
        portals: ["finn"],
        sort: "newest",
        limit: 10,
      }),
    ).rejects.toThrow();
  });
});

describe("createFinnAdapter.healthCheck", () => {
  it("returns ok=true on a 200 response from the homepage", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }));
    const adapter = createFinnAdapter({ fetch, baseUrl: "https://www.finn.no", rateLimitMinIntervalMs: 0 });
    expect(await adapter.healthCheck()).toEqual({ ok: true });
  });

  it("returns ok=false on a 403", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("blocked", { status: 403 }));
    const adapter = createFinnAdapter({ fetch, baseUrl: "https://www.finn.no", rateLimitMinIntervalMs: 0 });
    const result = await adapter.healthCheck();
    expect(result.ok).toBe(false);
  });
});

describe("createFinnAdapter.resolveLocation", () => {
  it("resolves known kommuner to Finn codes", async () => {
    const adapter = createFinnAdapter({ fetch: vi.fn(), baseUrl: "https://www.finn.no" });
    const codes = await adapter.resolveLocation({ kommune: ["Oslo"] });
    expect(codes).toContain("0.20061");
  });

  it("drops unknown kommuner silently", async () => {
    const adapter = createFinnAdapter({ fetch: vi.fn(), baseUrl: "https://www.finn.no" });
    const codes = await adapter.resolveLocation({ kommune: ["Atlantis"] });
    expect(codes).toEqual([]);
  });

  it("passes postnr through unchanged (Finn supports postal_code filter)", async () => {
    const adapter = createFinnAdapter({ fetch: vi.fn(), baseUrl: "https://www.finn.no" });
    const codes = await adapter.resolveLocation({ postnr: ["0260"] });
    expect(codes).toEqual(["0260"]);
  });
});

describe("createFinnAdapter.parseUrl", () => {
  it("delegates to finnParseUrl", () => {
    const adapter = createFinnAdapter({ fetch: vi.fn(), baseUrl: "https://www.finn.no" });
    expect(adapter.parseUrl("https://www.finn.no/realestate/homes/ad.html?finnkode=123")).toEqual({ nativeId: "123" });
    expect(adapter.parseUrl("not-a-url")).toBeNull();
  });
});

describe("createFinnAdapter.getDetails", () => {
  it("throws — get_listing_details is M3", async () => {
    const adapter = createFinnAdapter({ fetch: vi.fn(), baseUrl: "https://www.finn.no" });
    await expect(adapter.getDetails("123")).rejects.toThrow(/M3/i);
  });
});
