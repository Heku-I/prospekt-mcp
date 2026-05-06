/**
 * Decodes Remix Single Fetch / Turbo-Stream format into normal nested objects.
 *
 * Format: a flat array where:
 *   - arr[0] is the root entry
 *   - Objects are encoded as { "_<keyIdx>": <valueIdx> } meaning
 *       "the key is the string at arr[keyIdx], the value is at arr[valueIdx]"
 *   - Arrays-of-numbers are treated as arrays-of-references (each number → arr[number])
 *   - Negative indices represent null/undefined sentinels
 *
 * Cycles are tolerated via a memoization map. The same decoded reference is
 * returned every time the same index is requested.
 */
export function decodeTurboStream(arr: unknown[]): unknown {
  const seen = new Map<number, unknown>();

  function resolve(idx: number): unknown {
    if (idx < 0) return null;
    if (seen.has(idx)) return seen.get(idx);
    const v = arr[idx];
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      seen.set(idx, out);
      for (const e of v) out.push(typeof e === "number" ? resolve(e) : e);
      return out;
    }
    const out: Record<string, unknown> = {};
    seen.set(idx, out);
    for (const [k, ref] of Object.entries(v)) {
      const realKey = k.startsWith("_") ? String(arr[parseInt(k.slice(1), 10)]) : k;
      out[realKey] = typeof ref === "number" ? resolve(ref) : ref;
    }
    return out;
  }

  return resolve(0);
}
