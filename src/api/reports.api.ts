import { apiClient } from './client';

/** Per-currency sums plus the AED total (server converts with the same table as utils.ts EXCHANGE_RATES). */
export interface Money {
  byCurrency: Record<string, number>;
  aed: number;
}

export interface CollectionTotals {
  /** Every payment officers logged. */
  logged: Money;
  /** Subset verified by Finance — the amount that actually moves balances. */
  verified: Money;
  loggedCount: number;
  verifiedCount: number;
}

export interface PtpBucket {
  count: number;
  amount: Money;
}

/** GET /api/reports/portfolio-summary — headline KPIs computed with SQL aggregates, role-scoped. */
export interface PortfolioSummary {
  generatedAt: string;
  timezone: string;
  period: { from: string; to: string; startUtc: string; endUtc: string };
  today: { date: string; startUtc: string; endUtc: string };
  scope: { officerId: string | null; bank: string | null };
  exchangeRates: Record<string, number>;
  cases: {
    total: number;
    active: number;
    closed: number;
    withdrawn: number;
    ptp: number;
    contacted: number;
    worked: number;
    closedInPeriod: number;
    ptpWithPaymentInPeriod: number;
  };
  workable: { cases: number; contacted: number; worked: number; outstanding: Money };
  outstanding: Money;
  originalAmount: Money;
  collections: { period: CollectionTotals; today: CollectionTotals; allTime: CollectionTotals };
  ptp: { dueToday: PtpBucket; overdue: PtpBucket; upcoming: PtpBucket; pending: PtpBucket };
  rates: { contactRate: number; collectionRate: number; recoveryRate: number; ptpConversion: number };
  statusDistribution: { status: string; count: number }[];
  subStatusDistribution: { status: string; subStatus: string; count: number }[];
  officers: {
    officerId: string; cases: number; activeCases: number; outstanding: Money;
    periodLogged: Money; periodVerified: Money; todayLogged: Money;
  }[];
  banks: {
    bank: string | null; cases: number; activeCases: number; outstanding: Money;
    periodLogged: Money; periodVerified: Money;
  }[];
}

export interface PortfolioSummaryParams {
  /** Inclusive local dates (YYYY-MM-DD, reporting time zone). Defaults: the current month. */
  from?: string;
  to?: string;
  /** Ignored by the server for officers (always their own cases). */
  officerId?: string;
  bank?: string;
}

const abortError = () => new DOMException('The request was aborted', 'AbortError');

/**
 * Rejects as soon as `signal` aborts. The shared apiClient has no signal support, so the HTTP request
 * itself still completes in the background — the caller just never sees a stale result.
 */
function abortable<T>(request: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return request;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    request.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value); },
      error => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

export const reportsApi = {
  getDailySummary(date?: string): Promise<any> {
    return apiClient.get('/api/reports/daily-summary', date ? { date } : undefined);
  },

  getOfficerPerformance(): Promise<any> {
    return apiClient.get('/api/reports/officer-performance');
  },

  getRecoveryFunnel(): Promise<any> {
    return apiClient.get('/api/reports/recovery-funnel');
  },

  getStatusMatrix(): Promise<any> {
    return apiClient.get('/api/reports/status-matrix');
  },

  getAnnualForecast(): Promise<any> {
    return apiClient.get('/api/reports/annual-forecast');
  },

  getBankBreakdown(): Promise<any> {
    return apiClient.get('/api/reports/bank-breakdown');
  },

  portfolioSummary(params: PortfolioSummaryParams = {}, signal?: AbortSignal): Promise<{ data: PortfolioSummary }> {
    const query = { from: params.from, to: params.to, officerId: params.officerId, bank: params.bank };
    return abortable(apiClient.get<{ data: PortfolioSummary }>('/api/reports/portfolio-summary', query), signal);
  },
};
