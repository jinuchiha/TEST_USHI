import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PortfolioSummary } from '../src/api/reports.api';
import { FOCUS_REFETCH_MIN_MS, usePortfolioSummary } from './usePortfolioSummary';

const api = vi.hoisted(() => ({ reportsApi: { portfolioSummary: vi.fn() } }));
vi.mock('../src/api', () => api);
const { reportsApi } = api;

const summary = (total: number) => ({ cases: { total } }) as unknown as PortfolioSummary;

/** A request the test resolves by hand, recording the AbortSignal the hook passed. */
function deferred() {
  let resolve!: (v: { data: PortfolioSummary }) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<{ data: PortfolioSummary }>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('usePortfolioSummary', () => {
  it('goes loading -> data and forwards the filters', async () => {
    reportsApi.portfolioSummary.mockResolvedValue({ data: summary(42) });
    const { result } = renderHook(() => usePortfolioSummary({ from: '2026-09-01', to: '2026-09-30' }));

    expect(result.current).toEqual({ data: null, isLoading: true, error: null });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data?.cases.total).toBe(42);
    expect(result.current.error).toBeNull();
    expect(reportsApi.portfolioSummary).toHaveBeenCalledWith(
      { from: '2026-09-01', to: '2026-09-30', officerId: undefined, bank: undefined },
      expect.any(AbortSignal),
    );
  });

  it('exposes the error with no data so callers fall back to client numbers', async () => {
    reportsApi.portfolioSummary.mockRejectedValue(new Error('Network error'));
    const { result } = renderHook(() => usePortfolioSummary());
    await waitFor(() => expect(result.current.error?.message).toBe('Network error'));
    expect(result.current.data).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('aborts the in-flight request on unmount and ignores its late result', async () => {
    const req = deferred();
    reportsApi.portfolioSummary.mockReturnValue(req.promise);
    const { result, unmount } = renderHook(() => usePortfolioSummary());
    const signal = reportsApi.portfolioSummary.mock.calls[0][1] as AbortSignal;

    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { req.resolve({ data: summary(1) }); });
    expect(result.current.data).toBeNull();
  });

  it('aborts the previous request when filters change and keeps only the latest result', async () => {
    const first = deferred();
    const second = deferred();
    reportsApi.portfolioSummary.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, rerender } = renderHook(({ from }) => usePortfolioSummary({ from }), { initialProps: { from: '2026-08-01' } });
    const firstSignal = reportsApi.portfolioSummary.mock.calls[0][1] as AbortSignal;

    rerender({ from: '2026-09-01' });
    expect(firstSignal.aborted).toBe(true);
    await act(async () => { second.resolve({ data: summary(9) }); first.resolve({ data: summary(8) }); });
    expect(result.current.data?.cases.total).toBe(9);
  });

  it('does nothing when disabled', () => {
    const { result } = renderHook(() => usePortfolioSummary({}, { enabled: false }));
    expect(reportsApi.portfolioSummary).not.toHaveBeenCalled();
    expect(result.current).toEqual({ data: null, isLoading: false, error: null });
  });

  it('refetches on window focus only when the last fetch is at least 60s old', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    reportsApi.portfolioSummary.mockResolvedValue({ data: summary(1) });
    const { result } = renderHook(() => usePortfolioSummary());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    now += FOCUS_REFETCH_MIN_MS - 1;
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(reportsApi.portfolioSummary).toHaveBeenCalledTimes(1);

    now += 1;
    reportsApi.portfolioSummary.mockResolvedValue({ data: summary(2) });
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(reportsApi.portfolioSummary).toHaveBeenCalledTimes(2);
    // The refetch keeps showing the previous numbers until the new ones land.
    expect(result.current.data?.cases.total).toBe(1);
    await waitFor(() => expect(result.current.data?.cases.total).toBe(2));
  });
});
