import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaseMessage } from '../../src/api/communication.api';
import CaseMessages from './CaseMessages';

const api = vi.hoisted(() => ({
  communicationApi: { getMessages: vi.fn(), getTemplates: vi.fn(), send: vi.fn() },
}));

vi.mock('../../src/api', () => api);

const { communicationApi } = api;

const CASE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const PHONES = ['050 123 4567', '+92 300 1234567'];

/** Mirrors the client's ApiError shape (status + message) without importing the real module. */
class FakeApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const msg = (over: Partial<CaseMessage>): CaseMessage => ({
  id: 'm1', caseId: CASE_ID, debtorId: 'd1', direction: 'outbound', channel: 'whatsapp',
  toNumber: '+971501234567', fromNumber: null, body: 'Hello', status: 'sent', providerMessageId: 'SM1',
  errorCode: null, errorMessage: null, templateId: null, sentBy: 'o1',
  createdAt: '2026-09-29T06:00:00Z', updatedAt: '2026-09-29T06:00:00Z', ...over,
});

const renderMessages = (props: Partial<React.ComponentProps<typeof CaseMessages>> = {}) =>
  render(<CaseMessages caseId={CASE_ID} debtorName="Ali Khan" phones={PHONES} {...props} />);

beforeEach(() => {
  vi.resetAllMocks();
  communicationApi.getMessages.mockResolvedValue({ data: [] });
  communicationApi.getTemplates.mockResolvedValue({ data: [] });
});

describe('CaseMessages', () => {
  it('renders the stored history with direction, status and error text', async () => {
    communicationApi.getMessages.mockResolvedValue({
      data: [
        msg({ id: 'm3', direction: 'inbound', fromNumber: '+971501234567', body: 'I will pay Friday', status: 'received', createdAt: '2026-09-29T08:00:00Z' }),
        msg({ id: 'm2', body: 'Second try', status: 'failed', errorMessage: 'WhatsApp needs an approved template', createdAt: '2026-09-29T07:00:00Z' }),
        msg({ id: 'm1', body: 'Hello Ali', status: 'delivered' }),
      ],
    });
    renderMessages();

    const history = await screen.findByRole('list', { name: 'Message history' });
    await within(history).findByText('I will pay Friday');
    const items = within(history).getAllByRole('listitem');
    // Oldest first in the thread, newest at the bottom.
    expect(items.map(li => li.textContent)).toEqual([
      expect.stringContaining('Hello Ali'),
      expect.stringContaining('Second try'),
      expect.stringContaining('I will pay Friday'),
    ]);
    expect(items[0]).toHaveTextContent('Delivered');
    expect(items[1]).toHaveTextContent('Failed');
    expect(items[1]).toHaveTextContent('WhatsApp needs an approved template');
    expect(items[2]).toHaveTextContent('From +971501234567');
    expect(communicationApi.getMessages).toHaveBeenCalledWith(CASE_ID);
  });

  it("limits the recipient to the debtor's own phones", async () => {
    renderMessages();
    const select = await screen.findByRole('combobox', { name: 'Send to' });
    const options = within(select).getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual(PHONES);
    expect(screen.queryByRole('textbox', { name: /send to/i })).not.toBeInTheDocument();
  });

  it('shows the server guard block and reloads history so the blocked attempt is visible', async () => {
    const user = userEvent.setup();
    communicationApi.send.mockRejectedValue(new FakeApiError(422, 'Outside contact hours (08:00–21:00 Dubai)'));
    renderMessages();
    await screen.findByText(/No SMS or WhatsApp messages/);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Send to' }), '+92 300 1234567');
    await user.click(screen.getByRole('button', { name: 'SMS' }));
    await user.type(screen.getByRole('textbox', { name: /Message/ }), 'Please call us');
    await user.click(screen.getByRole('button', { name: 'Send SMS' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not sent — Outside contact hours (08:00–21:00 Dubai)');
    expect(communicationApi.send).toHaveBeenCalledWith({
      caseId: CASE_ID, channel: 'sms', to: '+92 300 1234567', message: 'Please call us', templateId: undefined,
    });
    await waitFor(() => expect(communicationApi.getMessages).toHaveBeenCalledTimes(2));
  });

  it('says clearly when the provider is not configured', async () => {
    const user = userEvent.setup();
    communicationApi.send.mockRejectedValue(new FakeApiError(503, 'WhatsApp/SMS provider not configured'));
    renderMessages();
    await user.type(await screen.findByRole('textbox', { name: /Message/ }), 'Hi');
    await user.click(screen.getByRole('button', { name: 'Send WhatsApp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('WhatsApp/SMS provider not configured');
  });

  it('fills the composer from a template', async () => {
    const user = userEvent.setup();
    communicationApi.getTemplates.mockResolvedValue({
      data: [{ id: 'demand-1', name: 'Initial Demand Letter', subject: 's', body: 'Dear {{debtorName}}, pay {{currency}} {{balance}}', type: 'demand' }],
    });
    renderMessages({ templateVariables: { debtorName: 'Ali Khan', currency: 'AED', balance: '12,500' } });
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Template' }), await screen.findByRole('option', { name: 'Initial Demand Letter' }));
    expect(screen.getByRole('textbox', { name: /Message/ })).toHaveValue('Dear Ali Khan, pay AED 12,500');
  });

  it('disables sending for a Do-Not-Contact debtor', async () => {
    renderMessages({ isDnc: true });
    expect(await screen.findByText(/Do-Not-Contact list/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send/ })).toBeDisabled();
  });
});
