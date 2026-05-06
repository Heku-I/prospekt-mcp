type Entry<V> = { value: V; expiresAt: number };

export type Lru<K, V> = {
  get: (key: K) => V | undefined;
  set: (key: K, value: V) => void;
  delete: (key: K) => void;
  size: () => number;
};

export function createLru<K, V>(opts: {
  max: number;
  ttlMs?: number;
  now?: () => number;
}): Lru<K, V> {
  const max = opts.max;
  const ttlMs = opts.ttlMs ?? Number.POSITIVE_INFINITY;
  const now = opts.now ?? Date.now;
  const map = new Map<K, Entry<V>>();

  function get(key: K): V | undefined {
    const entry = map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now()) {
      map.delete(key);
      return undefined;
    }
    map.delete(key);
    map.set(key, entry);
    return entry.value;
  }

  function set(key: K, value: V): void {
    if (map.has(key)) map.delete(key);
    map.set(key, { value, expiresAt: now() + ttlMs });
    while (map.size > max) {
      const next = map.keys().next();
      if (next.done) break;
      map.delete(next.value);
    }
  }

  return {
    get,
    set,
    delete: (k) => {
      map.delete(k);
    },
    size: () => map.size,
  };
}
