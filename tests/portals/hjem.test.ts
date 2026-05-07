import { describe, it, expect, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseHjemSearchHtml, hjemParseUrl, createHjemAdapter, HjemParserError } from "../../src/portals/hjem.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "..", "fixtures");

describe("parseHjemSearchHtml", () => {
  it("extracts listings from JSON-LD ItemList", async () => {
    const html = await readFile(join(fixturesDir, "hjem-search-sample.html"), "utf8");
    const r = parseHjemSearchHtml(html);
    expect(r.total_estimated).toBe(42);
    expect(r.listings).toHaveLength(2);

    const first = r.listings[0]!;
    expect(first.id).toBe("hjem:abc-123");
    expect(first.portal).toBe("hjem");
    expect(first.title).toBe("Lys 3-roms i Frogner");
    expect(first.address).toBe("Eksempelveien 12");
    expect(first.postnr).toBe("0271");
    expect(first.kommune).toBe("Oslo");
    expect(first.coordinates).toEqual({ lat: 59.918, lng: 10.695 });
    expect(first.price).toBe(8500000);
    expect(first.totalpris).toBe(8650000);
    expect(first.area_prom).toBe(78);
    expect(first.bedrooms).toBe(2);
    expect(first.byggeår).toBe(1932);
    expect(first.property_type).toBe("leilighet");
    expect(first.ownership_type).toBe("selveier");
    expect(first.primary_image).toBe("https://cdn.hjem.no/img/abc-123-hero.jpg");
    expect(first.posted_at).toBe("2026-05-01T08:00:00Z");
  });

  it("handles empty result set", async () => {
    const html = await readFile(join(fixturesDir, "hjem-search-empty.html"), "utf8");
    const r = parseHjemSearchHtml(html);
    expect(r.total_estimated).toBe(0);
    expect(r.listings).toHaveLength(0);
  });

  it("throws HjemParserError when response is an SPA shell with no JSON-LD", () => {
    const spaShell = `<!DOCTYPE html><html><head><title>Hjem</title>` +
      `<meta name="version" content="1.94.42-1778158795320">` +
      `</head><body><div id="app"></div></body></html>`;
    expect(() => parseHjemSearchHtml(spaShell)).toThrow(HjemParserError);
  });
});

describe("hjemParseUrl", () => {
  it("extracts nativeId from a full URL", () => {
    expect(hjemParseUrl("https://www.hjem.no/eiendom/abc-123")).toEqual({ nativeId: "abc-123" });
    expect(hjemParseUrl("https://hjem.no/eiendom/xyz-789?utm=foo")).toEqual({ nativeId: "xyz-789" });
  });

  it("returns null for non-Hjem URLs", () => {
    expect(hjemParseUrl("https://www.finn.no/realestate/homes/ad.html?finnkode=1")).toBeNull();
    expect(hjemParseUrl("not a url")).toBeNull();
  });
});

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "text/html" } });
}

describe("createHjemAdapter.search", () => {
  it("issues a GET to the search URL with mapped params and parses the response", async () => {
    const sampleHtml = await readFile(join(fixturesDir, "hjem-search-sample.html"), "utf8");
    const fetch = vi.fn().mockResolvedValue(htmlResponse(sampleHtml));

    const adapter = createHjemAdapter({
      fetch,
      baseUrl: "https://www.hjem.no",
      rateLimitMinIntervalMs: 0,
    });

    const result = await adapter.search({
      query_type: "buy",
      portals: ["hjem"],
      price_max: 9000000,
      property_type: ["leilighet"],
      sort: "newest",
      limit: 20,
    });

    expect(result.listings).toHaveLength(2);
    expect(result.total_estimated).toBe(42);

    const callUrl = fetch.mock.calls[0]![0] as string;
    expect(callUrl).toContain("https://www.hjem.no/");
    expect(callUrl).toContain("price_max=9000000");
    expect(callUrl).toContain("sort=PUBLISHED_DESC");
    expect(callUrl).toContain("boligtype=leilighet");

    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["user-agent"]).toMatch(/prospekt-mcp/i);
  });
});

describe("createHjemAdapter.healthCheck", () => {
  it("returns ok=true on a 200 response from the homepage", async () => {
    const fetch = vi.fn().mockResolvedValue(htmlResponse("<html></html>"));
    const adapter = createHjemAdapter({ fetch, baseUrl: "https://www.hjem.no", rateLimitMinIntervalMs: 0 });
    expect(await adapter.healthCheck()).toEqual({ ok: true });
  });

  it("returns ok=false on non-2xx", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("nope", { status: 503 }));
    const adapter = createHjemAdapter({ fetch, baseUrl: "https://www.hjem.no", rateLimitMinIntervalMs: 0 });
    const r = await adapter.healthCheck();
    expect(r.ok).toBe(false);
  });
});
