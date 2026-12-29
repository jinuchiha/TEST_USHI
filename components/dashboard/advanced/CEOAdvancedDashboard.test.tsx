import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { EnrichedCase } from '../../../types';
import { ActionType } from '../../../types';
import type { PortfolioSummary } from '../../../src/api/reports.api';
import CEOAdvancedDashboard, { countClosedThisMonth } from './CEOAdvancedDashboard';

const api = vi.hoisted(() => ({ reportsApi: { portfolioSummary: vi.fn() } }));
vi.mock('../../../src/api', () => api);
// Offline branch of the dashboard's side panels: no attendance / leaderboard / forecast calls.
vi.mock('../../../src/contexts/AuthContext', () => ({ useAuth: () => ({ useApi: false }) }));
vi.mock('../../../src/api/client', () => ({ apiClient: { get: vi.fn() } }));
const { reportsApi } = api;

const NOW = new Date();
const thisMonth = new Date(NOW.getFullYear(), NOW.getMonth(), 2, 10).toISOString();
const lastMonth = new Date(NOW.getFullYear(), NOW.getMonth() - 1, 15, 10).toISOString();

const mkCase = (id: string, crmStatus: string, balance: number, currency = 'AED', history: { type: ActionType; timestamp: string }[] = []) =>
  ({
    id, crmStatus, contactStatus: 'Contact', assignedOfficerId: 'o1',
    loan: { currentBalance: balance, currency },
    history: history.map((h, i) => ({ id: `${id}-${i}`, caseId: id, officerId: 'o1', notes: '', nextFollowUp: null, ...h })),
  }) as unknown as EnrichedCase;

// Client-side view: 3 active cases (1 PTP), 2 closed (one this month, one last month).
const CASES = [
  mkCase('a', 'CB', 1000),
  mkCase('b', 'PTP', 100, 'KWD'),
  mkCase('c', 'WIP', 500),
  mkCase('d', 'Closed', 0, 'AED', [{ type: ActionType.STATUS_UPDATE, timestamp: thisMonth }]),
  mkCase('e', 'Closed', 0, 'AED', [{ type: ActionType.STATUS_UPDATE, timestamp: lastMonth }]),
];

const serverSummary = {
  outstanding: { byCurrency: { AED: 9_000_000, KWD: 1000 }, aed: 9_011_950 },
  cases: { total: 25_000, active: 21_345, ptp: 1_234, closedInPeriod: 77 },
} as unknown as PortfolioSummary;

const tileValue = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('CEOAdvancedDashboard headline tiles', () => {
  it('renders the server aggregates, not the in-browser counts', async () => {
    reportsApi.portfolioSummary.mockResolvedValue({ data: serverSummary });
    render(<CEOAdvancedDashboard allCases={CASES} coordinators={[]} />);

    await waitFor(() => expect(tileValue('Active cases')).toBe('21345'));
    expect(tileValue('Total exposure')).toBe('AED 9,011,950');
    expect(tileValue('PTP cases')).toBe('1234');
    expect(tileValue('Closed this month')).toBe('77');
    expect(screen.queryByText('offline estimate')).not.toBeInTheDocument();
    // Current month in the reporting time zone is the server default: no explicit dates sent.
    expect(reportsApi.portfolioSummary).toHaveBeenCalledWith(expect.objectContaining({ from: undefined, to: undefined }), expect.any(AbortSignal));
  });

  it('greys the client values while the server numbers load', () => {
    reportsApi.portfolioSummary.mockReturnValue(new Promise(() => {}));
    render(<CEOAdvancedDashboard allCases={CASES} coordinators={[]} />);
    expect(tileValue('Active cases')).toBe('3');
    expect(screen.getByText('Active cases').parentElement).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('updating…')).toBeInTheDocument();
  });

  it('falls back to the client computation with an "offline estimate" marker on error', async () => {
    reportsApi.portfolioSummary.mockRejectedValue(new Error('Network error'));
    render(<CEOAdvancedDashboard allCases={CASES} coordinators={[]} />);

    expect(await screen.findByText('offline estimate')).toBeInTheDocument();
    expect(tileValue('Active cases')).toBe('3');
    expect(tileValue('PTP cases')).toBe('1');
    // Exposure converts KWD to AED (1000 + 100*11.95 + 500).
    expect(tileValue('Total exposure')).toBe('AED 2,695');
    // Bug fix: only the case closed this month counts, not every closed case.
    expect(tileValue('Closed this month')).toBe('1');
  });
});

describe('countClosedThisMonth', () => {
  it('counts Closed cases whose latest status update is in the current month', () => {
    expect(countClosedThisMonth(CASES, NOW)).toBe(1);
  });

  it('uses the latest status update and skips closed cases with none', () => {
    const reClosed = mkCase('f', 'Closed', 0, 'AED', [
      { type: ActionType.STATUS_UPDATE, timestamp: lastMonth },
      { type: ActionType.STATUS_UPDATE, timestamp: thisMonth },
    ]);
    const noHistory = mkCase('g', 'Closed', 0);
    expect(countClosedThisMonth([reClosed, noHistory], NOW)).toBe(1);
  });
});
