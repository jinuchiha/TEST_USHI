import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImportPreview, ImportResult, SheetSource } from '../../src/api';
import { Role, type User } from '../../types';
import ImportCenter from './ImportCenter';
import { FeedbackProvider } from '../../src/contexts/FeedbackContext';

const api = vi.hoisted(() => ({
  importApi: { preview: vi.fn(), importCases: vi.fn() },
  sheetSourcesApi: {
    list: vi.fn(), preview: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), sync: vi.fn(),
  },
}));

vi.mock('../../src/api', () => api);

const { importApi, sheetSourcesApi } = api;

const manager: User = { id: 'm1', name: 'Mona', role: Role.MANAGER };
const officers: User[] = [{ id: 'o1', name: 'Aleena Khan', role: Role.OFFICER, agentCode: 'AK' }];
const SHEET_LINK = 'https://docs.google.com/spreadsheets/d/AbC123/edit#gid=5';

const makeSource = (over: Partial<SheetSource> = {}): SheetSource => ({
  id: 's1', name: 'ENBD May', url: SHEET_LINK, assignedOfficerId: null, mapping: null, autoSync: true,
  intervalMinutes: 60, lastSyncAt: null, lastStatus: 'ok', lastError: null,
  lastResult: { rowCount: 100, imported: 7, skipped: 93, balanceChanges: 2 }, createdAt: '2026-09-01T00:00:00Z',
  ...over,
});

const makePreview = (mapping: Record<string, string>): ImportPreview => ({
  headers: ['Name', 'Account', 'Outstanding'],
  rowCount: 3,
  mapping,
  sampleRows: [{ Name: 'Ali', Account: 'A1', Outstanding: '1,000' }],
  unmappedFields: [],
  missingRequired: [],
  fields: ['name', 'accountNumber', 'currentBalance', 'phone'],
  requiredFields: ['name', 'accountNumber', 'currentBalance'],
});

const result: ImportResult = {
  imported: 3, skipped: 0, errors: [], mapping: {}, balanceChanges: [], balanceChangeCount: 0,
};

const renderCenter = (currentUser: User = manager, onImported = vi.fn()) =>
  render(<FeedbackProvider><ImportCenter users={[manager, ...officers]} currentUser={currentUser} onImported={onImported} /></FeedbackProvider>);

const linkInput = () => screen.getByRole('textbox', { name: 'Google Sheet link' });
const previewButton = () => screen.getByRole('button', { name: /Preview/ });
type UserEv = ReturnType<typeof userEvent.setup>;
/** Paste like a user copying from the address bar (typing a long URL key by key is slow on CI). */
const enterLink = async (user: UserEv, link: string) => {
  await user.clear(linkInput());
  await user.click(linkInput());
  await user.paste(link);
};

beforeEach(() => {
  vi.resetAllMocks();
  sheetSourcesApi.list.mockResolvedValue({ data: [] });
});

describe('ImportCenter', () => {
  it('blocks roles that cannot import', () => {
    renderCenter({ id: 'o1', name: 'Aleena', role: Role.OFFICER });
    expect(screen.getByText('Only Manager / Admin / CEO can import cases.')).toBeInTheDocument();
    expect(sheetSourcesApi.list).not.toHaveBeenCalled();
  });

  it('lists the linked sheets with their health and totals', async () => {
    sheetSourcesApi.list.mockResolvedValue({
      data: [makeSource(), makeSource({ id: 's2', name: 'ADCB Q3', lastStatus: 'error', lastError: 'Sheet is not public.', autoSync: false })],
    });
    renderCenter();

    expect(await screen.findByRole('heading', { name: 'ENBD May' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ADCB Q3' })).toBeInTheDocument();
    expect(screen.getByText('Connected sources · 2')).toBeInTheDocument();
    expect(screen.getByText('Sheet is not public.')).toBeInTheDocument();
    expect(screen.getByText('1 issue')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sync all/ })).toBeInTheDocument();
  });

  it('explains how it works when nothing is linked yet', async () => {
    renderCenter();
    expect(await screen.findByText('How it works')).toBeInTheDocument();
  });

  it('shows an error banner when the sources cannot be loaded', async () => {
    sheetSourcesApi.list.mockRejectedValue(new Error('Network down'));
    renderCenter();
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
  });

  describe('link validation', () => {
    it('only enables Preview for a Google Sheets link and describes the tab', async () => {
      const user = userEvent.setup();
      renderCenter();
      expect(previewButton()).toBeDisabled();

      await enterLink(user, 'https://example.com/sheet');
      expect(screen.getByText('Not a Google Sheets link yet')).toBeInTheDocument();
      expect(previewButton()).toBeDisabled();

      await enterLink(user, SHEET_LINK);
      expect(screen.getByText('Tab gid 5 detected')).toBeInTheDocument();
      expect(previewButton()).toBeEnabled();

      await enterLink(user, 'https://docs.google.com/spreadsheets/d/AbC123/edit');
      expect(screen.getByText('First tab (no #gid in link)')).toBeInTheDocument();
    });

    it('does not call the API for a non-sheets link submitted with Enter', async () => {
      const user = userEvent.setup();
      renderCenter();
      await enterLink(user, 'docs.google.com/spreadsheets/d/x');
      await user.keyboard('{Enter}');
      expect(screen.getByRole('alert')).toHaveTextContent('Paste the Google Sheets link');
      expect(sheetSourcesApi.preview).not.toHaveBeenCalled();
    });
  });

  describe('linking a new sheet', () => {
    it('keeps Import disabled until every required field is mapped, then links, syncs and shows the result', async () => {
      const user = userEvent.setup();
      const onImported = vi.fn();
      sheetSourcesApi.preview.mockResolvedValue({ data: makePreview({ name: 'Name', accountNumber: 'Account' }) });
      const created = makeSource({ id: 'new', name: 'May feed', lastResult: null, lastStatus: null });
      sheetSourcesApi.create.mockResolvedValue({ data: created });
      sheetSourcesApi.sync.mockResolvedValue({ data: { source: { ...created, lastStatus: 'ok' }, result } });
      renderCenter(manager, onImported);

      await enterLink(user, SHEET_LINK);
      await user.click(screen.getByRole('textbox', { name: 'Sheet name' }));
      await user.paste('May feed');
      await user.click(previewButton());

      expect(sheetSourcesApi.preview).toHaveBeenCalledWith(SHEET_LINK);
      const importButton = await screen.findByRole('button', { name: /Link sheet & import/ });
      expect(importButton).toBeDisabled();
      expect(screen.getByText('1 required missing')).toBeInTheDocument();
      expect(screen.getByText('Map the required (*) columns to continue.')).toBeInTheDocument();

      await user.selectOptions(screen.getByRole('combobox', { name: 'Sheet column for O/S balance' }), 'Outstanding');
      expect(importButton).toBeEnabled();
      expect(screen.getByText('Ready to import')).toBeInTheDocument();

      await user.click(importButton);

      expect(await screen.findByRole('heading', { name: 'Import complete' })).toBeInTheDocument();
      expect(sheetSourcesApi.create).toHaveBeenCalledWith({
        name: 'May feed', url: SHEET_LINK, autoSync: true, intervalMinutes: 60,
        mapping: { name: 'Name', accountNumber: 'Account', currentBalance: 'Outstanding' }, assignedOfficerId: null,
      });
      expect(sheetSourcesApi.sync).toHaveBeenCalledWith('new');
      expect(onImported).toHaveBeenCalledTimes(1);
    });

    it('returns to the preview with the server error when the import fails', async () => {
      const user = userEvent.setup();
      sheetSourcesApi.preview.mockResolvedValue({ data: makePreview({ name: 'Name', accountNumber: 'Account', currentBalance: 'Outstanding' }) });
      sheetSourcesApi.create.mockRejectedValue(new Error('This sheet tab is already linked as "ENBD May"'));
      renderCenter();

      await enterLink(user, SHEET_LINK);
      await user.click(previewButton());
      await user.click(await screen.findByRole('button', { name: /Link sheet & import/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent('already linked as "ENBD May"');
      expect(screen.getByRole('button', { name: /Link sheet & import/ })).toBeInTheDocument();
      expect(sheetSourcesApi.sync).not.toHaveBeenCalled();
    });

    it('shows the preview error (e.g. a private sheet) and stays on the sources step', async () => {
      const user = userEvent.setup();
      sheetSourcesApi.preview.mockRejectedValue(new Error('Sheet is not public.'));
      renderCenter();
      await enterLink(user, SHEET_LINK);
      await user.click(previewButton());
      expect(await screen.findByRole('alert')).toHaveTextContent('Sheet is not public.');
      expect(linkInput()).toBeInTheDocument();
    });
  });

  describe('CSV upload', () => {
    const fileInput = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement;

    it('rejects files that are not CSV', async () => {
      const user = userEvent.setup({ applyAccept: false });
      const { container } = renderCenter();
      await user.upload(fileInput(container), new File(['x'], 'cases.xlsx'));
      expect(screen.getByRole('alert')).toHaveTextContent('Only .csv files.');
      expect(importApi.preview).not.toHaveBeenCalled();
    });

    it('imports a CSV with the edited mapping and chosen officer', async () => {
      const user = userEvent.setup();
      importApi.preview.mockResolvedValue({ data: makePreview({ name: 'Name', accountNumber: 'Account', currentBalance: 'Outstanding' }) });
      importApi.importCases.mockResolvedValue({ data: result });
      const { container } = renderCenter();
      const file = new File(['Name,Account,Outstanding\nAli,A1,1000'], 'may.csv', { type: 'text/csv' });

      await user.upload(fileInput(container), file);
      const importButton = await screen.findByRole('button', { name: /Import 3 rows/ });
      await user.selectOptions(screen.getByRole('combobox', { name: 'Sheet column for Debtor name' }), '');
      expect(importButton).toBeDisabled();
      await user.selectOptions(screen.getByRole('combobox', { name: 'Sheet column for Debtor name' }), 'Name');
      await user.selectOptions(screen.getByDisplayValue(/Officer \/ Agent column/), 'o1');
      await user.click(importButton);

      await waitFor(() => expect(importApi.importCases).toHaveBeenCalledWith(
        file, 'o1', { name: 'Name', accountNumber: 'Account', currentBalance: 'Outstanding' },
      ));
      expect(await screen.findByText('3 new cases are live in the CRM.')).toBeInTheDocument();
    });
  });

  describe('syncing an existing sheet', () => {
    it('says so when the sheet has not changed', async () => {
      const user = userEvent.setup();
      const source = makeSource();
      sheetSourcesApi.list.mockResolvedValue({ data: [source] });
      sheetSourcesApi.sync.mockResolvedValue({ data: { source, result: null } });
      renderCenter();

      await user.click(await screen.findByRole('button', { name: 'Sync' }));
      expect(await screen.findByRole('status')).toHaveTextContent('"ENBD May" is up to date');
    });

    it('reloads sources after a failed sync so the stored error shows', async () => {
      const user = userEvent.setup();
      sheetSourcesApi.list.mockResolvedValue({ data: [makeSource()] });
      sheetSourcesApi.sync.mockRejectedValue(new Error('Google Sheets answered 404.'));
      renderCenter();

      await user.click(await screen.findByRole('button', { name: 'Sync' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Google Sheets answered 404.');
      expect(sheetSourcesApi.list).toHaveBeenCalledTimes(2);
    });

    it('rolls back an auto-sync toggle the server rejects', async () => {
      const user = userEvent.setup();
      sheetSourcesApi.list.mockResolvedValue({ data: [makeSource({ autoSync: true })] });
      sheetSourcesApi.update.mockRejectedValue(new Error('Forbidden'));
      renderCenter();

      const toggle = await screen.findByRole('switch', { name: 'Auto-sync ENBD May' });
      await user.click(toggle);
      expect(sheetSourcesApi.update).toHaveBeenCalledWith('s1', { autoSync: false });
      expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
      expect(screen.getByRole('switch', { name: 'Auto-sync ENBD May' })).toHaveAttribute('aria-checked', 'true');
    });
  });

  describe('unlinking a sheet', () => {
    it('unlinks only after the dialog is confirmed', async () => {
      const user = userEvent.setup();
      sheetSourcesApi.list.mockResolvedValue({ data: [makeSource()] });
      sheetSourcesApi.remove.mockResolvedValue({ data: null });
      renderCenter();

      await user.click(await screen.findByRole('button', { name: 'Unlink ENBD May' }));
      const dialog = screen.getByRole('alertdialog');
      expect(dialog).toHaveTextContent('Unlink "ENBD May"?');
      expect(dialog).toHaveTextContent('Cases already imported stay in the CRM.');
      expect(sheetSourcesApi.remove).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Unlink' }));
      expect(sheetSourcesApi.remove).toHaveBeenCalledWith('s1');
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Unlink ENBD May' })).not.toBeInTheDocument());
    });

    it('keeps the sheet linked when the dialog is cancelled', async () => {
      const user = userEvent.setup();
      sheetSourcesApi.list.mockResolvedValue({ data: [makeSource()] });
      renderCenter();

      await user.click(await screen.findByRole('button', { name: 'Unlink ENBD May' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(sheetSourcesApi.remove).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Unlink ENBD May' })).toBeInTheDocument();
    });
  });
});
