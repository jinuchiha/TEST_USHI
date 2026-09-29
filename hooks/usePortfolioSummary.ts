import { useCallback, useEffect, useRef, useState } from 'react';
import { reportsApi } from '../src/api';
import type { PortfolioSummary, PortfolioSummaryParams } from '../src/api/reports.api';

/** Refetch on window focus at most this often (matches the server-side cache TTL). */
export const FOCUS_REFETCH_MIN_MS = 60_000;

export interface PortfolioSummaryState {
  /** Server aggregates for the current filters, or null until they arrive / after an error. */
  data: PortfolioSummary | null;
  isLoading: boolean;
  error: Error | null;
}

interface Options {
  /** false skips fetching entirely (e.g. a role/view that does not use the summary). Default true. */
  enabled?: boolean;
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

/**
 * Headline KPIs from GET /api/reports/portfolio-summary. Fetches on mount and whenever the filters change
 * (aborting the previous request), and again on window focus when the last fetch is over a minute old.
 * Callers fall back to their client-side numbers while `data` is null.
 */
export function usePortfolioSummary(filters: PortfolioSummaryParams = {}, options: Options = {}): PortfolioSummaryState {
  const enabled = options.enabled ?? true;
  const { from, to, officerId, bank } = filters;
  const [state, setState] = useState<PortfolioSummaryState>({ data: null, isLoading: enabled, error: null });
  const [focusTick, setFocusTick] = useState(0);
  const lastFetchAt = useRef(0);
  const lastKey = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, isLoading: false, error: null });
      return;
    }
    const key = JSON.stringify([from, to, officerId, bank]);
    const sameKey = lastKey.current === key;
    lastKey.current = key;
    const controller = new AbortController();
    // A focus refetch keeps the current numbers visible; new filters drop numbers for the old ones.
    setState(prev => ({ data: sameKey ? prev.data : null, isLoading: true, error: null }));
    lastFetchAt.current = Date.now();

    reportsApi.portfolioSummary({ from, to, officerId, bank }, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) setState({ data: res?.data ?? null, isLoading: false, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbort(err)) return;
        setState({ data: null, isLoading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });

    return () => controller.abort();
  }, [enabled, from, to, officerId, bank, focusTick]);

  const onFocus = useCallback(() => {
    if (Date.now() - lastFetchAt.current >= FOCUS_REFETCH_MIN_MS) setFocusTick(t => t + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [enabled, onFocus]);

  return state;
}
