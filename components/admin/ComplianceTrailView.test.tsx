import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComplianceEvent, CompliancePage } from '../../src/api';
import { Role, type User } from '../../types';
import ComplianceTrailView from './ComplianceTrailView';

const api = vi.hoisted(() => ({
  complianceApi: { events: vi.fn(), verify: vi.fn(), head: vi.fn(), exportCsv: vi.fn() },
}));
vi.mock('../../src/api', () => api);
const { complianceApi } = api;

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const users: User[] = [
  { id: 'u-admin', name: 'Zul Kifl', role: Role.ADMIN },
  { id: 'u-off', name: 'Aleena Khan', role: Role.OFFICER },
];

const makeEvent = (over: Partial<ComplianceEvent> = {}): ComplianceEvent => ({
  id: `e${over.seq ?? '1'}`, seq: '1', occurredAt: '2026-09-29T10:00:00.000Z', actorId: 'u-off', actorRole: 'Officer', actorName: null,
  action: 'case.view', entityType: 'cases', entityId: CASE_ID, caseId: CASE_ID, outcome: 'success', ip: '10.0.0.7',
  userAgent: 'Chrome', details: { status: 200 }, prevHash: '0'.repeat(64), hash: 'a'.repeat(64), ...over,
});

const page = (data: ComplianceEvent[], meta: Partial<CompliancePage['meta']> = {}): CompliancePage => ({
  data, meta: { total: data.length, page: 1, limit: 25, totalPages: 1, ...meta },
});

const EVENTS = [
  makeEvent({ seq: '4', id: 'e4', outcome: 'denied', action: 'access.denied', caseId: null, actorName: 'Aleena Khan' }),
  makeEvent({ seq: '3', id: 'e3', outcome: 'blocked', action: 'message.blocked' }),
  makeEvent({ seq: '2', id: 'e2', outcome: 'failed', action: 'http.PATCH /api/cases/:id' }),
  makeEvent({ seq: '1', id: 'e1', outcome: 'success', details: { status: 200, query: { tab: 'history' } } }),
];

const renderView = (onSelectCase = vi.fn()) => ({ onSelectCase, ...render(<ComplianceTrailView users={users} onSelectCase={onSelectCase} />) });
const lastEventsCall = () => complianceApi.events.mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.resetAllMocks();
  complianceApi.events.mockResolvedValue(page(EVENTS));
  complianceApi.head.mockResolvedValue({ data: { seq: 4, hash: 'f'.repeat(64), occurredAt: '2026-09-29T10:00:00.000Z' } });
});

describe('ComplianceTrailView', () => {
  it('renders events newest first with actor names resolved from users', async () => {
    renderView();
    const rows = await screen.findAllByRole('row');
    // header + 4 events
    expect(rows).toHaveLength(5);
    expect(within(rows[1]).getByText('access.denied')).toBeInTheDocument();
    expect(within(rows[4]).getByText('case.view')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Aleena Khan')).toBeInTheDocument(); // actorName null -> users lookup
    expect(lastEventsCall()).toEqual({ page: 1, limit: 25 });
  });

  it('shows a coloured chip for every outcome', async () => {
    renderView();
    for (const outcome of ['success', 'failed', 'blocked', 'denied']) {
      const chip = await screen.findByText(outcome, { selector: 'span' });
      expect(chip.className).toMatch(/color-(success|warning|info|danger)/);
    }
    expect(screen.getByText('denied', { selector: 'span' }).className).toContain('--color-danger');
    expect(screen.getByText('success', { selector: 'span' }).className).toContain('--color-success');
  });

  it('opens the case when its link is clicked', async () => {
    const user = userEvent.setup();
    const { onSelectCase } = renderView();
    const links = await screen.findAllByTitle(CASE_ID);
    await user.click(links[0]);
    expect(onSelectCase).toHaveBeenCalledWith(CASE_ID);
  });

  it('expands the details JSON', async () => {
    const user = userEvent.setup();
    renderView();
    await user.click(await screen.findByRole('button', { name: 'Details for event 1' }));
    expect(screen.getByText(/"tab": "history"/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Details for event 1' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows the chain head hash', async () => {
    renderView();
    expect(await screen.findByTestId('head-hash')).toHaveTextContent('f'.repeat(64));
    expect(screen.getByText('#4')).toBeInTheDocument();
  });

  it('reports an intact chain', async () => {
    const user = userEvent.setup();
    complianceApi.verify.mockResolvedValue({ data: { ok: true, checked: 1234 } });
    renderView();
    await user.click(await screen.findByRole('button', { name: /Verify integrity/ }));
    expect(await screen.findByRole('status')).toHaveTextContent('✓ Chain intact (1,234 events)');
  });

  it('reports tampering prominently', async () => {
    const user = userEvent.setup();
    complianceApi.verify.mockResolvedValue({ data: { ok: false, checked: 41, brokenAtSeq: 42, reason: 'event content changed' } });
    renderView();
    await user.click(await screen.findByRole('button', { name: /Verify integrity/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('✗ Tampering detected at seq 42 (event content changed)');
  });

  it('requests the next page', async () => {
    const user = userEvent.setup();
    complianceApi.events.mockResolvedValue(page(EVENTS, { total: 60, totalPages: 3 }));
    renderView();
    expect(await screen.findByText(/Page 1 of 3/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(lastEventsCall()).toEqual({ page: 2, limit: 25 }));
  });

  it('applies filters as a new query from page 1', async () => {
    const user = userEvent.setup();
    renderView();
    await screen.findAllByRole('row');
    await user.selectOptions(screen.getByLabelText('Actor'), 'u-off');
    await user.selectOptions(screen.getByLabelText('Outcome'), 'denied');
    await user.type(screen.getByLabelText('Action'), 'case.view');
    await user.type(screen.getByLabelText('Case ID'), CASE_ID);
    await user.type(screen.getByLabelText('From'), '2026-09-01');
    await user.type(screen.getByLabelText('To'), '2026-09-29');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(lastEventsCall()).toEqual({
      actorId: 'u-off', outcome: 'denied', action: 'case.view', caseId: CASE_ID,
      from: '2026-09-01T00:00:00.000Z', to: '2026-09-29T23:59:59.999Z', page: 1, limit: 25,
    }));
  });

  it('rejects a partial case id without querying', async () => {
    const user = userEvent.setup();
    renderView();
    await screen.findAllByRole('row');
    const calls = complianceApi.events.mock.calls.length;
    await user.type(screen.getByLabelText('Case ID'), '2222');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Case ID must be the full case UUID')).toBeInTheDocument();
    expect(complianceApi.events.mock.calls.length).toBe(calls);
  });

  it('shows an empty state', async () => {
    complianceApi.events.mockResolvedValue(page([]));
    renderView();
    expect(await screen.findByText('No events match these filters')).toBeInTheDocument();
  });

  it('shows an error banner with retry', async () => {
    const user = userEvent.setup();
    complianceApi.events.mockRejectedValueOnce(new Error('Forbidden resource'));
    renderView();
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden resource');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findAllByRole('row')).toHaveLength(5);
  });

  it('exports the filtered trail as a downloaded blob', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    complianceApi.exportCsv.mockResolvedValue({ blob: new Blob(['a,b']), filename: 'trail.csv' });
    renderView();
    await user.click(await screen.findByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(complianceApi.exportCsv).toHaveBeenCalledWith({});
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });
});
