import { TtlCache } from './ttl-cache';

describe('TtlCache', () => {
  let now = 0;
  const clock = () => now;
  beforeEach(() => { now = 1_000; });

  it('serves a hit within the TTL and reloads after expiry', async () => {
    const cache = new TtlCache<number>(60_000, 10, clock);
    const load = jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await expect(cache.getOrLoad('k', load)).resolves.toBe(1);
    now += 59_999;
    await expect(cache.getOrLoad('k', load)).resolves.toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
    now += 1;
    await expect(cache.getOrLoad('k', load)).resolves.toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight load between concurrent callers', async () => {
    const cache = new TtlCache<number>(60_000, 10, clock);
    const load = jest.fn().mockResolvedValue(7);
    const [a, b] = await Promise.all([cache.getOrLoad('k', load), cache.getOrLoad('k', load)]);
    expect([a, b]).toEqual([7, 7]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures', async () => {
    const cache = new TtlCache<number>(60_000, 10, clock);
    const load = jest.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(3);
    await expect(cache.getOrLoad('k', load)).rejects.toThrow('db down');
    await expect(cache.getOrLoad('k', load)).resolves.toBe(3);
  });

  it('evicts the oldest entry beyond maxEntries', async () => {
    const cache = new TtlCache<string>(60_000, 2, clock);
    await cache.getOrLoad('a', async () => 'a');
    await cache.getOrLoad('b', async () => 'b');
    await cache.getOrLoad('c', async () => 'c');
    expect(cache.size).toBe(2);
    const reload = jest.fn().mockResolvedValue('a2');
    await expect(cache.getOrLoad('a', reload)).resolves.toBe('a2');
  });
});
