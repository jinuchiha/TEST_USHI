import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StatementDetail, StatementLine, StatementSummary } from '../../src/api';
import { Role, type User } from '../../types';
import ReconciliationView from './ReconciliationView';

const api = vi.hoisted(() => ({
  reconciliationApi: {
    upload: vi.fn(), list: vi.fn(), get: vi.fn(), confirmLine: vi.fn(), ignoreLine: vi.fn(), confirmAutoMatched: vi.fn(),
  },
}));
vi.mock('../../src/api', () => api);
const { reconciliationApi } = api;

const finance: User = { id: 'f1', name: 'Fatima', role: Role.FINANCE };
const manager: User = { id: 'm1', name: 'Mona', role: Role.MANAGER };

const summary = (over: Partial<StatementSummary> = {}): StatementSummary => ({
  lines: 3, autoMatched: 1, suggested: 1, unmatched: 1, confirmed: 0, ignored: 0,
  totalAmount: 6749, autoMatchedAmount: 5000, suggestedAmount: 750, unmatchedAmount: 999, confirmedAmount: 0, matchedAmount: 5000,
  ...over,
});

const line = (over: Partial<StatementLine>): StatementLine => ({
  id: 'L1', statementId: 'st1', lineNo: 1, txnDate: '2026-09-10', amount: 5000, currency: 'AED', reference: 'CDM 4000123456',
  accountRef: null, matchStatus: 'unmatched', matchedActionId: null, matchScore: null, matchReason: null, candidates: null,
  resolvedBy: null, resolvedAt: null, ...over,
});

const candidate = (actionId: string, debtorName: string, amount: number, score: number) => ({
  actionId, caseId: `c-${actionId}`, score, reasons: ['amount matches exactly'], amount, debtorName, accountNumber: `ACC-${actionId}`,
  loggedAt: '2026-09-10T08:00:00Z', officerId: 'o1',
});

const makeDetail = (over: Partial<StatementDetail> = {}): StatementDetail => ({
  statement: {
    id: 'st1', fileName: 'enbd-sep.csv', uploadedBy: 'f1', uploadedByName: 'Fatima', lineCount: 3, skippedRows: 1, creditTotal: 6749,
    periodFrom: '2026-09-10', periodTo: '2026-09-12', mapping: {}, createdAt: '2026-09-29T08:00:00Z',
  },
  summary: summary(),
  lines: [
    line({ id: 'L1', lineNo: 1, matchStatus: 'auto_matched', matchedActionId: 'a1', matchScore: 92, matchReason: 'Auto-matched (score 92): amount 5,000.00 matches exactly', candidates: [candidate('a1', 'Rashid Qureshi', 5000, 92)] }),
    line({ id: 'L2', lineNo: 2, amount: 750, reference: 'IPI SANA', matchStatus: 'suggested', matchReason: 'Best score 63 is below the auto-match threshold 75', candidates: [candidate('a2', 'Sana Iqbal', 750, 63), candidate('a3', 'Sana Malik', 750, 48)] }),
    line({ id: 'L3', lineNo: 3, amount: 999, reference: 'Unknown sender', matchStatus: 'unmatched', matchReason: 'No logged payment with this amount or account' }),
  ],
  missingPayments: [{
    actionId: 'a9', caseId: 'c9', amount: 1200, loggedAt: '2026-09-11T10:00:00Z', attributionDate: '2026-09-11', officerId: 'o1',
    accountNumber: '4777', debtorName: 'Imran Butt', currency: 'AED', suggestedOnLine: null,
  }],
  missingAmount: 1200,
  ...over,
});

const listItem = { ...makeDetail().statement, summary: summary() };

beforeEach(() => {
  vi.resetAllMocks();
  reconciliationApi.list.mockResolvedValue({ data: [] });
});

async function openDetail(user: ReturnType<typeof userEvent.setup>, currentUser: User = finance, onBalancesChanged = vi.fn()) {
  reconciliationApi.list.mockResolvedValue({ data: [listItem] });
  reconciliationApi.get.mockResolvedValue({ data: makeDetail() });
  render(<ReconciliationView currentUser={currentUser} onBalancesChanged={onBalancesChanged} />);
  await user.click(await screen.findByRole('button', { name: /enbd-sep\.csv/ }));
  await screen.findByRole('heading', { name: 'enbd-sep.csv' });
  return onBalancesChanged;
}

describe('ReconciliationView', () => {
  it('blocks roles that cannot reconcile', () => {
    render(<ReconciliationView currentUser={{ id: 'o1', name: 'Aleena', role: Role.OFFICER }} />);
    expect(screen.getByText(/Only Finance \/ Manager \/ Admin \/ CEO/)).toBeInTheDocument();
    expect(reconciliationApi.list).not.toHaveBeenCalled();
  });

  it('lists uploaded statements with what is left to do', async () => {
    reconciliationApi.list.mockResolvedValue({ data: [listItem] });
    render(<ReconciliationView currentUser={finance} />);
    const row = await screen.findByRole('button', { name: /enbd-sep\.csv/ });
    expect(row).toHaveTextContent('1 to confirm');
    expect(row).toHaveTextContent('1 suggested');
    expect(row).toHaveTextContent('1 unmatched');
  });

  it('uploads a CSV with the optional column override and opens the matched statement', async () => {
    const user = userEvent.setup();
    reconciliationApi.upload.mockResolvedValue({ data: makeDetail() });
    render(<ReconciliationView currentUser={finance} />);
    await screen.findByText('No statements uploaded yet.');

    await user.click(screen.getByText(/Column names/));
    await user.type(screen.getByRole('textbox', { name: 'Reference column' }), 'Narration');
    const file = new File(['Date,Credit\n2026-09-10,5000'], 'enbd-sep.csv', { type: 'text/csv' });
    await user.upload(screen.getByLabelText('Bank statement CSV'), file);

    expect(reconciliationApi.upload).toHaveBeenCalledWith(file, { reference: 'Narration' });
    expect(await screen.findByRole('heading', { name: 'enbd-sep.csv' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nothing is verified until you confirm');
    const strip = screen.getByRole('region', { name: 'Statement summary' });
    expect(within(strip).getByText('Auto-matched')).toBeInTheDocument();
    expect(within(strip).getByText('AED 5,000 · awaiting confirm')).toBeInTheDocument();
  });

  it('rejects a non-CSV file without calling the server', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<ReconciliationView currentUser={finance} />);
    await user.upload(screen.getByLabelText('Bank statement CSV'), new File(['x'], 'statement.xlsx'));
    expect(screen.getByRole('alert')).toHaveTextContent('Upload the statement as .csv');
    expect(reconciliationApi.upload).not.toHaveBeenCalled();
  });

  it('shows the server error when the upload is refused', async () => {
    const user = userEvent.setup();
    reconciliationApi.upload.mockRejectedValue(new Error('Map these columns first: Amount or Credit column'));
    render(<ReconciliationView currentUser={finance} />);
    await user.upload(screen.getByLabelText('Bank statement CSV'), new File(['a'], 's.csv', { type: 'text/csv' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Map these columns first');
  });

  it('confirms a suggested line with the candidate Finance picked', async () => {
    const user = userEvent.setup();
    const onBalancesChanged = await openDetail(user);
    reconciliationApi.confirmLine.mockResolvedValue({ data: { line: line({ id: 'L2', lineNo: 2, matchStatus: 'confirmed', matchedActionId: 'a3' }), loanBalance: 250, alreadyConfirmed: false } });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Candidate payment for line 2' }), 'a3');
    await user.click(screen.getByRole('button', { name: 'Confirm line 2' }));

    expect(reconciliationApi.confirmLine).toHaveBeenCalledWith('L2', 'a3');
    expect(await screen.findByRole('status')).toHaveTextContent('Line 2 confirmed. Payment verified; loan balance now 250.');
    expect(onBalancesChanged).toHaveBeenCalledTimes(1);
    expect(reconciliationApi.get).toHaveBeenCalledTimes(2); // refreshed summary after the change
  });

  it('confirms an auto-matched line against its matched payment', async () => {
    const user = userEvent.setup();
    await openDetail(user);
    reconciliationApi.confirmLine.mockResolvedValue({ data: { line: line({ matchStatus: 'confirmed', matchedActionId: 'a1' }), loanBalance: 0, alreadyConfirmed: false } });
    await user.click(screen.getByRole('button', { name: 'Confirm line 1' }));
    expect(reconciliationApi.confirmLine).toHaveBeenCalledWith('L1', 'a1');
  });

  it('asks before confirming all auto-matched lines and then verifies them', async () => {
    const user = userEvent.setup();
    const onBalancesChanged = await openDetail(user);
    reconciliationApi.confirmAutoMatched.mockResolvedValue({
      data: { confirmed: 1, confirmedAmount: 5000, failed: [], detail: makeDetail({ summary: summary({ autoMatched: 0, confirmed: 1, autoMatchedAmount: 0, confirmedAmount: 5000 }) }) },
    });

    await user.click(screen.getByRole('button', { name: 'Confirm all auto-matched (1, AED 5,000)' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Verify 1 auto-matched payments?');
    expect(dialog).toHaveTextContent('AED 5,000 in total');
    expect(reconciliationApi.confirmAutoMatched).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Confirm 1' }));
    expect(reconciliationApi.confirmAutoMatched).toHaveBeenCalledWith('st1');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('1 payments verified (AED 5,000).');
    expect(onBalancesChanged).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Confirm all auto-matched/ })).not.toBeInTheDocument();
  });

  it('cancelling the confirm-all dialog changes nothing', async () => {
    const user = userEvent.setup();
    await openDetail(user);
    await user.click(screen.getByRole('button', { name: /Confirm all auto-matched/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(reconciliationApi.confirmAutoMatched).not.toHaveBeenCalled();
  });

  it('ignores a line', async () => {
    const user = userEvent.setup();
    await openDetail(user);
    reconciliationApi.ignoreLine.mockResolvedValue({ data: line({ id: 'L3', lineNo: 3, matchStatus: 'ignored' }) });
    await user.click(screen.getByRole('button', { name: 'Ignore line 3' }));
    expect(reconciliationApi.ignoreLine).toHaveBeenCalledWith('L3');
  });

  it('filters lines by status', async () => {
    const user = userEvent.setup();
    await openDetail(user);
    await user.click(screen.getByRole('button', { name: 'Unmatched', pressed: false }));
    expect(screen.getByText('Unknown sender')).toBeInTheDocument();
    expect(screen.queryByText('IPI SANA')).not.toBeInTheDocument();
  });

  it('lists payments officers logged that the statement does not contain', async () => {
    const user = userEvent.setup();
    await openDetail(user);
    const section = screen.getByRole('heading', { name: 'Logged payments missing from this statement' }).closest('section')!;
    expect(section).toHaveTextContent('Imran Butt');
    expect(section).toHaveTextContent('AED 1,200');
  });

  it('is read-only for a Manager: no confirm buttons', async () => {
    const user = userEvent.setup();
    await openDetail(user, manager);
    expect(screen.queryByRole('button', { name: /^Confirm (line|all)/ })).not.toBeInTheDocument();
    expect(screen.getByText(/only Finance can confirm lines/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ignore line 1' })).toBeInTheDocument();
  });
});
