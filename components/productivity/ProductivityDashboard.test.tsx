import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LeaderboardEntry, OfficerTask } from '../../src/api/productivity.api';
import { ActionType, CRMStatus, Role, type EnrichedCase, type User } from '../../types';
import ProductivityDashboard from './ProductivityDashboard';
import { FeedbackProvider } from '../../src/contexts/FeedbackContext';

const api = vi.hoisted(() => ({
  productivityApi: {
    generateTasks: vi.fn(), getMyTasks: vi.fn(), updateTask: vi.fn(), leaderboard: vi.fn(),
    myBadges: vi.fn(), officerBadges: vi.fn(), performanceReview: vi.fn(),
  },
}));

vi.mock('../../src/api/productivity.api', () => api);

const { productivityApi } = api;

const TODAY = new Date().toISOString().split('T')[0];
const NOW = new Date().toISOString();

const officer: User = { id: 'o1', name: 'Test Officer', role: Role.OFFICER };
const manager: User = { id: 'm1', name: 'Test Manager', role: Role.MANAGER };

const makeTask = (over: Partial<OfficerTask> = {}): OfficerTask => ({
  id: 't1', officerId: 'o1', caseId: 'c1', title: 'Follow up on PTP case', description: 'Promised amount: 500',
  status: 'pending', priority: 'high', source: 'ai_generated', dueDate: TODAY, completedAt: null,
  createdAt: NOW, updatedAt: NOW,
  ...over,
});

type HistoryEntry = { type: ActionType; timestamp: string; amountPaid?: number };

const makeCase = (history: HistoryEntry[] = [], over: Record<string, unknown> = {}): EnrichedCase => ({
  id: 'c1', assignedOfficerId: 'o1', crmStatus: CRMStatus.CB, history,
  debtor: { id: 'd1', name: 'Fixture Debtor' },
  loan: { id: 'l1', bank: 'Fixture Bank', currentBalance: 12500, currency: 'AED' },
  ...over,
} as unknown as EnrichedCase);

const renderDashboard = (currentUser: User = officer, cases: EnrichedCase[] = [makeCase()]) =>
  render(<FeedbackProvider><ProductivityDashboard currentUser={currentUser} cases={cases} /></FeedbackProvider>);

/** The figure shown under a KPI label. */
const kpi = (label: string) => screen.getByText(label).parentElement as HTMLElement;

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  productivityApi.getMyTasks.mockResolvedValue({ data: [] });
});

describe('ProductivityDashboard (officer)', () => {
  it('renders the tasks held by the server, labelled with their case', async () => {
    productivityApi.getMyTasks.mockResolvedValue({
      data: [
        makeTask({ id: 'low', title: 'Review statuses', caseId: null, description: null, priority: 'low' }),
        makeTask(),
        makeTask({ id: 'gone', title: 'Contact stale case', caseId: 'not-loaded', priority: 'medium' }),
      ],
    });
    renderDashboard();

    const items = await screen.findAllByRole('listitem');
    expect(items.map(item => within(item).getByRole('checkbox').getAttribute('aria-label')))
      .toEqual(['Follow up on PTP case', 'Contact stale case', 'Review statuses']);
    expect(within(items[0]).getByText('Fixture Debtor · Fixture Bank · O/S AED 12,500')).toBeInTheDocument();
    expect(within(items[0]).getByText('Promised amount: 500')).toBeInTheDocument();
    expect(within(items[1]).getByText('Case details are not in your loaded cases.')).toBeInTheDocument();
    expect(screen.getByText('0/3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate/ })).not.toBeInTheDocument();
  });

  it('shows only today and earlier open tasks', async () => {
    productivityApi.getMyTasks.mockResolvedValue({
      data: [
        makeTask({ id: 'old-open', title: 'Carried over', dueDate: '2020-01-02' }),
        makeTask({ id: 'old-done', title: 'Finished long ago', dueDate: '2020-01-02', status: 'completed' }),
        makeTask({ id: 'future', title: 'Not due yet', dueDate: '2999-01-01' }),
      ],
    });
    renderDashboard();

    expect(await screen.findByRole('checkbox', { name: 'Carried over' })).toBeInTheDocument();
    expect(screen.getByText('Due 2020-01-02')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Finished long ago' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Not due yet' })).not.toBeInTheDocument();
  });

  it('completes a task through the API and keeps the row the server returns', async () => {
    const user = userEvent.setup();
    productivityApi.getMyTasks.mockResolvedValue({ data: [makeTask()] });
    productivityApi.updateTask.mockResolvedValue({ data: makeTask({ status: 'completed', completedAt: NOW }) });
    renderDashboard();

    await user.click(await screen.findByRole('checkbox', { name: 'Follow up on PTP case' }));

    expect(productivityApi.updateTask).toHaveBeenCalledWith('t1', 'completed');
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Follow up on PTP case' })).toBeEnabled());
    expect(screen.getByRole('checkbox', { name: 'Follow up on PTP case' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('1/1')).toBeInTheDocument();
  });

  it('skips a task through the API', async () => {
    const user = userEvent.setup();
    productivityApi.getMyTasks.mockResolvedValue({ data: [makeTask()] });
    productivityApi.updateTask.mockResolvedValue({ data: makeTask({ status: 'skipped' }) });
    renderDashboard();

    await user.click(await screen.findByRole('button', { name: 'Skip Follow up on PTP case' }));

    expect(productivityApi.updateTask).toHaveBeenCalledWith('t1', 'skipped');
    expect(await screen.findByRole('button', { name: 'Reopen Follow up on PTP case' })).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();
  });

  it('rolls the task back and shows an error when the server rejects the change', async () => {
    const user = userEvent.setup();
    productivityApi.getMyTasks.mockResolvedValue({ data: [makeTask()] });
    productivityApi.updateTask.mockRejectedValue(new Error('Task not found'));
    renderDashboard();

    await user.click(await screen.findByRole('checkbox', { name: 'Follow up on PTP case' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('"Follow up on PTP case" was not updated. Task not found');
    expect(screen.getByRole('checkbox', { name: 'Follow up on PTP case' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('0/1')).toBeInTheDocument();
  });

  it('offers to generate tasks when the server has none for today, and shows what it returns', async () => {
    const user = userEvent.setup();
    productivityApi.generateTasks.mockResolvedValue({ data: [makeTask({ id: 'g1', title: 'Contact stale case' })] });
    renderDashboard();

    expect(await screen.findByText('No tasks for today yet.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.queryByText(/completed/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Generate today\u2019s tasks' }));

    expect(productivityApi.generateTasks).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('checkbox', { name: 'Contact stale case' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate/ })).not.toBeInTheDocument();
  });

  it('shows an error and keeps the empty state when generation fails', async () => {
    const user = userEvent.setup();
    productivityApi.generateTasks.mockRejectedValue(new Error('Forbidden'));
    renderDashboard();

    await user.click(await screen.findByRole('button', { name: 'Generate today\u2019s tasks' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Tasks were not generated. Forbidden');
    expect(screen.getByRole('button', { name: 'Generate today\u2019s tasks' })).toBeEnabled();
  });

  it('reports a failed load and retries on request', async () => {
    const user = userEvent.setup();
    productivityApi.getMyTasks.mockRejectedValueOnce(new Error('Network down'));
    renderDashboard();

    expect(await screen.findByRole('alert')).toHaveTextContent('Tasks could not be loaded. Network down');
    expect(screen.queryByRole('button', { name: /Generate/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No tasks for today yet.')).toBeInTheDocument();
    expect(productivityApi.getMyTasks).toHaveBeenCalledTimes(2);
  });

  it('counts today\u2019s figures from the case history only', async () => {
    const worked = makeCase([
      { type: ActionType.PAYMENT_RECEIVED, timestamp: `${TODAY}T09:00:00.000Z`, amountPaid: 750 },
      { type: ActionType.SOFT_CALL, timestamp: `${TODAY}T08:00:00.000Z` },
      { type: ActionType.SOFT_CALL, timestamp: '2020-01-01T08:00:00.000Z' },
    ], { crmStatus: CRMStatus.PTP });
    const idle = makeCase([{ type: ActionType.SOFT_CALL, timestamp: '2020-01-01T08:00:00.000Z' }], { id: 'c2' });
    const someoneElses = makeCase([{ type: ActionType.SOFT_CALL, timestamp: `${TODAY}T08:00:00.000Z` }], { id: 'c3', assignedOfficerId: 'o2' });
    renderDashboard({ ...officer, dailyTarget: 4000 }, [worked, idle, someoneElses]);

    await screen.findByText('No tasks for today yet.');
    expect(kpi('Cases worked today')).toHaveTextContent('1');
    expect(kpi('Calls made today')).toHaveTextContent('1');
    expect(kpi('PTPs set today')).toHaveTextContent('1');
    expect(kpi('Collected today')).toHaveTextContent('AED 750');
    expect(kpi('Collected today')).toHaveTextContent('Daily target AED 4,000');
  });

  it('invents nothing when there is no activity', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    renderDashboard(officer, [makeCase()]);

    await screen.findByText('No tasks for today yet.');
    expect(kpi('Cases worked today')).toHaveTextContent(/^Cases worked today0$/);
    expect(kpi('Calls made today')).toHaveTextContent(/^Calls made today0$/);
    expect(kpi('PTPs set today')).toHaveTextContent(/^PTPs set today0$/);
    expect(kpi('Collected today')).toHaveTextContent(/^Collected todayAED 0$/);
    expect(screen.queryByText(/score|streak|yesterday|target|of 100|%/i)).not.toBeInTheDocument();
    expect(setItem).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
  });

  it('shows no figures at all when no assigned cases are loaded', async () => {
    renderDashboard(officer, []);

    await screen.findByText('No tasks for today yet.');
    expect(kpi('Cases worked today')).toHaveTextContent(/^Cases worked today\u2014$/);
    expect(kpi('Collected today')).toHaveTextContent(/^Collected today\u2014$/);
    expect(screen.getByText('No assigned cases are loaded, so there are no figures for today.')).toBeInTheDocument();
  });
});

describe('ProductivityDashboard (manager, admin, CEO)', () => {
  const makeRow = (over: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
    rank: 1, officerId: 'o1', officerName: 'Test Officer', agentCode: 'TO', totalCollected: 12000,
    casesClosed: 3, tasksCompleted: 4, badges: 0, score: 62,
    ...over,
  });

  it('shows the server leaderboard instead of an officer task list', async () => {
    const user = userEvent.setup();
    productivityApi.leaderboard.mockResolvedValue({ data: [makeRow()] });
    renderDashboard(manager, []);

    expect(await screen.findByRole('heading', { name: 'Team leaderboard' })).toBeInTheDocument();
    const row = (await screen.findByText('Test Officer')).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('1Test OfficerTO12,0003462');
    expect(productivityApi.leaderboard).toHaveBeenCalledWith('month');
    expect(productivityApi.getMyTasks).not.toHaveBeenCalled();

    await user.click(screen.getByRole('tab', { name: 'Last 7 days' }));
    await waitFor(() => expect(productivityApi.leaderboard).toHaveBeenLastCalledWith('week'));
  });

  it('shows no rank or score when nobody has recorded activity', async () => {
    productivityApi.leaderboard.mockResolvedValue({
      data: [makeRow({ totalCollected: 0, casesClosed: 0, tasksCompleted: 0, score: 0 })],
    });
    renderDashboard(manager, []);

    const row = (await screen.findByText('Test Officer')).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('\u2014Test OfficerTO000\u2014');
  });

  it('says so when there are no officers or the load fails', async () => {
    productivityApi.leaderboard.mockResolvedValueOnce({ data: [] });
    const { unmount } = renderDashboard(manager, []);
    expect(await screen.findByText('No active officers.')).toBeInTheDocument();
    unmount();

    productivityApi.leaderboard.mockRejectedValueOnce(new Error('Network down'));
    renderDashboard(manager, []);
    expect(await screen.findByRole('alert')).toHaveTextContent('The leaderboard could not be loaded. Network down');
  });
});
