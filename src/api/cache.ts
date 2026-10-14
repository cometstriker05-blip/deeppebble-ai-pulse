/** Tiny TTL cache for public API responses. Cleared whenever data changes. */
export class TtlCache {
  private map = new Map<string, { at: number; value: unknown }>();
  constructor(private ttlMs: number, private maxEntries = 200) {}

  async get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.map.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.value as T;
    const value = await load();
    if (this.map.size >= this.maxEntries) this.map.delete(this.map.keys().next().value!);
    this.map.set(key, { at: Date.now(), value });
    return value;
  }

  clear() {
    this.map.clear();
  }
}
