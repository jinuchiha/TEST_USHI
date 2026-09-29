import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Role, type EnrichedCase, type User } from '../../types';
import BulkComms from './BulkComms';

const api = vi.hoisted(() => ({
  communicationApi: { sendBulk: vi.fn(), sendEmail: vi.fn() },
}));

vi.mock('../../src/api', () => api);

const { communicationApi } = api;

class FakeApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const manager: User = { id: 'm1', name: 'Mona', role: Role.MANAGER };
const officer: User = { id: 'o1', name: 'Aleena', role: Role.OFFICER };

const makeCase = (id: string, name: string, over: Partial<EnrichedCase['debtor']> = {}) => ({
  id, assignedOfficerId: 'o1', crmStatus: 'CB', creationDate: '2026-01-01T00:00:00Z',
  debtor: { id: `d-${id}`, name, phones: ['0501234567'], emails: [`${id}@x.com`], ...over },
  loan: { accountNumber: `ACC-${id}`, bank: 'ENBD', currentBalance: 1000, currency: 'AED' },
  officer: { id: 'o1', name: 'Aleena', role: Role.OFFICER },
}) as unknown as EnrichedCase;

const cases = [makeCase('c1', 'Ali Khan'), makeCase('c2', 'Sara Noor', { isDnc: true })];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('BulkComms', () => {
  it('sends through the server and shows per-case results', async () => {
    const user = userEvent.setup();
    communicationApi.sendBulk.mockResolvedValue({
      data: [
        { caseId: 'c1', status: 'sent', messageId: 'm1' },
        { caseId: 'c2', status: 'blocked', reason: 'Debtor is on the Do-Not-Contact list' },
      ],
    });
    render(<BulkComms cases={cases} currentUser={manager} />);

    await user.click(screen.getByRole('button', { name: 'Select All' }));
    await user.click(screen.getByRole('button', { name: /Send via SMS to 2 eligible/ }));

    expect(communicationApi.sendBulk).toHaveBeenCalledWith({
      channel: 'sms', caseIds: ['c1', 'c2'], message: expect.stringContaining('{{debtorName}}'),
    });
    const results = await screen.findByLabelText('Send results');
    expect(results).toHaveTextContent('1 sent');
    expect(results).toHaveTextContent('1 blocked');
    const rows = within(results).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Ali Khan');
    expect(rows[0]).toHaveTextContent('sent');
    expect(rows[1]).toHaveTextContent('Sara Noor');
    expect(rows[1]).toHaveTextContent('Debtor is on the Do-Not-Contact list');
  });

  it('reports that nothing was sent when the provider is not configured', async () => {
    const user = userEvent.setup();
    communicationApi.sendBulk.mockRejectedValue(new FakeApiError(503, 'WhatsApp/SMS provider not configured'));
    render(<BulkComms cases={cases} currentUser={manager} />);
    await user.click(screen.getByRole('button', { name: 'Select All' }));
    await user.click(screen.getByRole('button', { name: /Send via SMS/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('WhatsApp/SMS provider not configured. Nothing was sent');
  });

  it('shows email as not configured on 503', async () => {
    const user = userEvent.setup();
    communicationApi.sendEmail.mockRejectedValue(new FakeApiError(503, 'Email provider not configured'));
    render(<BulkComms cases={cases} currentUser={manager} />);
    await user.click(screen.getByRole('button', { name: /EMAIL/ }));
    await user.click(screen.getByRole('button', { name: 'Select All' }));
    await user.click(screen.getByRole('button', { name: /Send via EMAIL/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email provider not configured');
    expect(communicationApi.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('does not let officers bulk send', async () => {
    const user = userEvent.setup();
    render(<BulkComms cases={cases} currentUser={officer} />);
    expect(screen.getByRole('note')).toHaveTextContent('Bulk sending is limited to managers');
    await user.click(screen.getByRole('button', { name: 'Select All' }));
    expect(screen.getByRole('button', { name: /Send via SMS/ })).toBeDisabled();
  });

  it('keeps settlement templates preview-only', async () => {
    const user = userEvent.setup();
    render(<BulkComms cases={cases} currentUser={manager} />);
    await user.click(screen.getByRole('button', { name: /^Settlement Offer/ }));
    await user.click(screen.getByRole('button', { name: 'Select All' }));
    expect(screen.getByRole('button', { name: /Send via SMS/ })).toBeDisabled();
    expect(screen.getByText(/needs per-case settlement amounts/)).toBeInTheDocument();
  });
});
