export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

type FetchOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  retries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function httpFetch(url: string, opts: FetchOptions = {}): Promise<Response> {
  const f = opts.fetch ?? fetch;
  const retries = opts.retries ?? 0;
  const retryDelayMs = opts.retryDelayMs ?? 250;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = opts.timeoutMs ? setTimeout(() => ctrl.abort(), opts.timeoutMs) : null;
    try {
      const init: RequestInit = {
        method: opts.method ?? "GET",
        headers: opts.headers ?? {},
        signal: ctrl.signal,
      };
      if (opts.body !== undefined) init.body = opts.body;
      const res = await f(url, init);

      if (res.status >= 200 && res.status < 300) return res;

      // 4xx (other than 429): no retry
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new HttpError(res.status, `${res.status} ${res.statusText}`);
      }

      if (attempt < retries) {
        let waitMs = retryDelayMs * (attempt + 1);
        const retryAfter = res.headers.get("retry-after");
        if (retryAfter) {
          const seconds = Number(retryAfter);
          if (!Number.isNaN(seconds)) waitMs = Math.max(waitMs, seconds * 1000);
        }
        lastErr = new HttpError(res.status, `${res.status} ${res.statusText}`);
        await delay(waitMs);
        continue;
      }
      throw new HttpError(res.status, `${res.status} ${res.statusText}`);
    } catch (err) {
      if (err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 429) throw err;
      if (attempt >= retries) throw err;
      lastErr = err;
      await delay(retryDelayMs * (attempt + 1));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error("unreachable");
}
