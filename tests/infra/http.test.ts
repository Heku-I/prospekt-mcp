import { describe, it, expect, vi } from "vitest";
import { httpFetch, HttpError } from "../../src/infra/http.js";

function mockResponse(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

describe("httpFetch", () => {
  it("returns response body on 2xx", async () => {
    const fetch = vi.fn().mockResolvedValue(mockResponse(200, "ok"));
    const res = await httpFetch("https://example.com/", { fetch });
    expect(await res.text()).toBe("ok");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("retries on 5xx up to retries count", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(500, "bad"))
      .mockResolvedValueOnce(mockResponse(503, "bad"))
      .mockResolvedValueOnce(mockResponse(200, "ok"));
    const res = await httpFetch("https://example.com/", { fetch, retries: 2, retryDelayMs: 1 });
    expect(await res.text()).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("throws HttpError on 4xx without retry", async () => {
    const fetch = vi.fn().mockResolvedValue(mockResponse(404, "nope"));
    await expect(httpFetch("https://example.com/", { fetch, retries: 3 })).rejects.toThrow(HttpError);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("honors Retry-After on 429", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(429, "slow", { "retry-after": "1" }))
      .mockResolvedValueOnce(mockResponse(200, "ok"));
    const start = Date.now();
    const res = await httpFetch("https://example.com/", { fetch, retries: 1, retryDelayMs: 1 });
    const elapsed = Date.now() - start;
    expect(await res.text()).toBe("ok");
    expect(elapsed).toBeGreaterThanOrEqual(900);
  });

  it("aborts when timeoutMs elapses", async () => {
    let signalSeen: AbortSignal | undefined;
    const fetch = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          signalSeen = init?.signal ?? undefined;
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    await expect(
      httpFetch("https://example.com/", { fetch, timeoutMs: 50 }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(signalSeen).toBeInstanceOf(AbortSignal);
    expect(signalSeen?.aborted).toBe(true);
  });
});
