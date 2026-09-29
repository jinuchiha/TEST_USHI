/**
 * Tiny in-process TTL cache that stores promises, so concurrent identical requests share one DB round trip.
 *
 * Ceiling: it lives in one Node process. With N API replicas each keeps its own copy (numbers can differ
 * by up to the TTL between replicas) and memory is bounded by `maxEntries` (oldest evicted first). If the
 * API is scaled out or the key space grows (many filter combinations), move this to Redis (redisConfig is
 * already wired) or a materialised summary table refreshed on payment/status events.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { expiresAt: number; value: Promise<T> }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 500,
    private readonly now: () => number = () => Date.now(),
  ) {}

  getOrLoad(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > this.now()) return hit.value;
    if (hit) this.entries.delete(key);

    const value = load();
    this.entries.set(key, { expiresAt: this.now() + this.ttlMs, value });
    // Never cache a failure: the next caller retries against the database.
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    this.evictOverflow();
    return value;
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }

  private evictOverflow(): void {
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) return;
      this.entries.delete(oldest);
    }
  }
}
