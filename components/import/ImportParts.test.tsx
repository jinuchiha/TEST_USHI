import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImportPreview, ImportResult } from '../../src/api';
import { MappingEditor, ImportResultView, PreviewTable, Stepper, fieldLabel } from './ImportParts';

const REQUIRED = ['name', 'accountNumber', 'currentBalance'];

const makePreview = (mapping: Record<string, string>): ImportPreview => ({
  headers: ['Name', 'Account', 'O/S', 'Phone', 'Bank Name', ''],
  rowCount: 120,
  mapping,
  sampleRows: [{ Name: 'Ali Khan', Account: 'ACC-1', 'O/S': '1,000', Phone: '', 'Bank Name': 'ENBD' }],
  unmappedFields: [],
  missingRequired: REQUIRED.filter(f => !mapping[f]),
  fields: ['name', 'accountNumber', 'currentBalance', 'phone', 'bank', 'email'],
  requiredFields: REQUIRED,
});

const AUTO = { name: 'Name', accountNumber: 'Account', currentBalance: 'O/S', phone: 'Phone' };

const select = (label: string) => screen.getByRole('combobox', { name: `Sheet column for ${label}` }) as HTMLSelectElement;
/** The grid row holding a field's label, badge, select and sample. */
const rowOf = (label: string) => within(select(label).parentElement!);

/** Controlled host so edits flow back in like they do in ImportCenter. */
function Host({ preview, initial, onChange }: { preview: ImportPreview; initial: Record<string, string>; onChange?: (m: Record<string, string>) => void }) {
  const [mapping, setMapping] = useState(initial);
  return <MappingEditor preview={preview} mapping={mapping} onChange={m => { onChange?.(m); setMapping(m); }} />;
}

describe('fieldLabel', () => {
  it('labels known fields and passes unknown ones through', () => {
    expect(fieldLabel('currentBalance')).toBe('O/S balance');
    expect(fieldLabel('custom')).toBe('custom');
  });
});

describe('MappingEditor', () => {
  it('shows each required field with its column and first-row sample', () => {
    render(<MappingEditor preview={makePreview(AUTO)} mapping={AUTO} onChange={() => undefined} />);
    expect(select('Debtor name').value).toBe('Name');
    expect(rowOf('Debtor name').getByText('e.g. Ali Khan')).toBeInTheDocument();
    expect(rowOf('Phone').getByText('first row empty')).toBeInTheDocument();
    expect(screen.getAllByLabelText('required')).toHaveLength(3);
  });

  it('flags a required field that has no column', () => {
    const { currentBalance: _drop, ...mapping } = AUTO;
    render(<MappingEditor preview={makePreview(mapping)} mapping={mapping} onChange={() => undefined} />);
    expect(select('O/S balance').value).toBe('');
    expect(rowOf('O/S balance').getByText('required — pick a column')).toBeInTheDocument();
    expect(rowOf('Debtor name').queryByText('required — pick a column')).not.toBeInTheDocument();
  });

  it('marks detected columns Auto and changed ones Edited', async () => {
    const user = userEvent.setup();
    render(<Host preview={makePreview(AUTO)} initial={AUTO} />);
    expect(rowOf('Debtor name').getByText('Auto')).toBeInTheDocument();
    expect(screen.queryByText('Edited')).not.toBeInTheDocument();

    await user.selectOptions(select('Debtor name'), 'Bank Name');
    expect(rowOf('Debtor name').getByText('Edited')).toBeInTheDocument();
    expect(rowOf('Account no.').getByText('Auto')).toBeInTheDocument();

    await user.selectOptions(select('Debtor name'), 'Name');
    expect(rowOf('Debtor name').getByText('Auto')).toBeInTheDocument();
  });

  it('reports the new mapping on change', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MappingEditor preview={makePreview(AUTO)} mapping={AUTO} onChange={onChange} />);
    await user.selectOptions(select('Debtor name'), 'Bank Name');
    expect(onChange).toHaveBeenCalledWith({ ...AUTO, name: 'Bank Name' });
  });

  it('never maps one header to two fields: taking a used column frees it from the other field', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Host preview={makePreview(AUTO)} initial={AUTO} onChange={onChange} />);

    // "Account" is already used by Account no.; the option says so.
    expect(within(select('Debtor name')).getByRole('option', { name: /Account\s+\(used by Account no\.\)/ })).toBeInTheDocument();

    await user.selectOptions(select('Debtor name'), 'Account');
    const next = onChange.mock.calls[0][0] as Record<string, string>;
    expect(next).toEqual({ name: 'Account', currentBalance: 'O/S', phone: 'Phone' });
    const headers = Object.values(next);
    expect(new Set(headers).size).toBe(headers.length);

    // Account no. is now missing and flagged.
    expect(select('Account no.').value).toBe('');
    expect(rowOf('Account no.').getByText('required — pick a column')).toBeInTheDocument();
  });

  it('clears a field with "not in sheet"', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MappingEditor preview={makePreview(AUTO)} mapping={AUTO} onChange={onChange} />);
    await user.selectOptions(select('Phone'), '');
    expect(onChange).toHaveBeenCalledWith({ name: 'Name', accountNumber: 'Account', currentBalance: 'O/S' });
  });

  it('shows only detected optional fields until "Show all" is clicked', async () => {
    const user = userEvent.setup();
    render(<MappingEditor preview={makePreview(AUTO)} mapping={AUTO} onChange={() => undefined} />);
    expect(screen.queryByRole('combobox', { name: 'Sheet column for Bank' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all 3 fields' }));
    expect(select('Bank')).toBeInTheDocument();
    expect(select('Email')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show detected only' }));
    expect(screen.queryByRole('combobox', { name: 'Sheet column for Bank' })).not.toBeInTheDocument();
  });

  it('summarises column coverage and lists columns that will not be imported', () => {
    render(<MappingEditor preview={makePreview(AUTO)} mapping={AUTO} onChange={() => undefined} />);
    expect(screen.getByText('4 of 5 columns used')).toBeInTheDocument(); // blank header ignored
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('Not imported (1):').parentElement).toHaveTextContent('Bank Name');
  });
});

describe('PreviewTable', () => {
  it('puts mapped columns first', () => {
    render(<PreviewTable preview={makePreview({ name: 'Name', currentBalance: 'O/S' })} mapping={{ name: 'Name', currentBalance: 'O/S' }} />);
    const headers = screen.getAllByRole('columnheader').map(th => th.textContent);
    expect(headers.slice(0, 2)).toEqual(['Name', 'O/S']);
    expect(screen.getByText('1 of 120 rows')).toBeInTheDocument();
  });
});

describe('Stepper', () => {
  it('marks the current step', () => {
    render(<Stepper current={1} />);
    expect(screen.getByText('Map columns').closest('[aria-current]')).toHaveAttribute('aria-current', 'step');
  });
});

describe('ImportResultView', () => {
  const result = (over: Partial<ImportResult> = {}): ImportResult => ({
    imported: 12,
    skipped: 3,
    errors: ['Row 2: Ali — Account A1 already in DB'],
    mapping: {},
    balanceChanges: [
      { accountNumber: 'A1', bank: 'ENBD', name: 'Ali', crmBalance: 1000, sheetBalance: 800 },
      { accountNumber: 'A2', bank: null, name: 'Sara', crmBalance: 200, sheetBalance: 1200 },
    ],
    balanceChangeCount: 2,
    ...over,
  });

  const rows = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[0].textContent);

  it('shows every balance change by default with signed differences', () => {
    render(<ImportResultView result={result()} />);
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(rows()).toEqual(['A1 · ENBD', 'A2']);
    expect(screen.getByText('-200')).toHaveClass('text-[var(--color-success)]'); // lower O/S = likely payment
    expect(screen.getByText('+1,000')).toHaveClass('text-[var(--color-danger)]');
  });

  it('filters to dropped or increased balances', async () => {
    const user = userEvent.setup();
    render(<ImportResultView result={result()} />);

    await user.click(screen.getByRole('button', { name: 'O/S dropped' }));
    expect(screen.getByRole('button', { name: 'O/S dropped' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    expect(rows()).toEqual(['A1 · ENBD']);

    await user.click(screen.getByRole('button', { name: 'O/S increased' }));
    expect(rows()).toEqual(['A2']);

    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(rows()).toHaveLength(2);
  });

  it('says when a filter has nothing', async () => {
    const user = userEvent.setup();
    render(<ImportResultView result={result({ balanceChanges: [result().balanceChanges[0]], balanceChangeCount: 1 })} />);
    await user.click(screen.getByRole('button', { name: 'O/S increased' }));
    expect(screen.getByText('Nothing in this filter.')).toBeInTheDocument();
  });

  it('notes when only the first changes are listed', () => {
    render(<ImportResultView result={result({ balanceChangeCount: 250 })} />);
    expect(screen.getByText('Showing first 2 of 250.')).toBeInTheDocument();
  });

  it('hides the balance section when nothing changed', () => {
    render(<ImportResultView result={result({ balanceChanges: [], balanceChangeCount: 0 })} />);
    expect(screen.queryByRole('group', { name: 'Filter balance changes' })).not.toBeInTheDocument();
  });

  it('shows totals, officer distribution and skipped rows', () => {
    render(<ImportResultView result={result({
      byOfficer: [{ officerId: 'o1', officerName: 'Aleena', count: 9 }, { officerId: 'o2', officerName: 'Hamza', count: 3 }],
    })} />);
    expect(screen.getByText('12 new cases are live in the CRM.')).toBeInTheDocument();
    expect(screen.getByText('Aleena')).toBeInTheDocument();
    expect(screen.getByText(/^Skipped rows/)).toBeInTheDocument();
    expect(screen.getByText('Row 2: Ali — Account A1 already in DB')).toBeInTheDocument();
  });

  it('explains an import with no new accounts', () => {
    render(<ImportResultView result={result({ imported: 0 })} />);
    expect(screen.getByText('No new accounts. Everything here is already in the CRM.')).toBeInTheDocument();
  });
});
