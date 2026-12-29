import React, { useMemo, useState } from 'react';
import type { ImportPreview, ImportResult } from '../../src/api';
import { Icon, formatAmount } from './importUi';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const SECTION_LABEL_CLASS = 'text-[12px] font-medium text-text-tertiary';
const TH_CLASS = 'whitespace-nowrap px-4 py-2.5 text-[12px] font-medium text-text-tertiary';

const FIELD_LABELS: Record<string, string> = {
  name: 'Debtor name', accountNumber: 'Account no.', currentBalance: 'O/S balance', originalAmount: 'Original amount',
  product: 'Product', subProduct: 'Sub product', bank: 'Bank', bucket: 'Bucket', phone: 'Phone', email: 'Email',
  eid: 'Emirates ID', cnic: 'CNIC', passport: 'Passport', currency: 'Currency', statusCode: 'Status code',
  contactStatus: 'Contact status', workStatus: 'Work status', crmStatus: 'CRM status', subStatus: 'Sub status',
  tracingStatus: 'Tracing status', cyber: 'Cyber', cif: 'CIF', ica: 'ICA', bankCoordinator: 'Bank coordinator',
  lpd: 'Last payment date', dob: 'Date of birth', wod: 'Write-off date', address: 'Address', date: 'Case date',
  officer: 'Officer / agent',
};

export const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field;

/** Connect, map, import progress. Sits in the page header. */
export function Stepper({ current }: { current: 0 | 1 | 2 }) {
  const steps = ['Connect', 'Map columns', 'Import'];
  return (
    <ol className="flex items-center gap-2" aria-label="Import progress">
      {steps.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'active' : 'todo';
        return (
          <li key={label} className="flex items-center gap-2 flex-1 last:flex-none">
            <span
              aria-current={state === 'active' ? 'step' : undefined}
              className={`inline-flex items-center gap-2 whitespace-nowrap text-[13px] ${state === 'active' ? 'font-medium text-text-primary' : state === 'done' ? 'text-text-secondary' : 'text-text-tertiary'}`}
            >
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] ${state === 'active' ? 'border-[var(--color-accent)] text-text-primary' : state === 'done' ? 'border-[var(--color-border-strong)] text-text-secondary' : 'border-[var(--color-border)] text-text-tertiary'}`}>
                {state === 'done' ? <Icon.check className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </span>
            {i < steps.length - 1 && <span className={`h-px flex-1 ${i < current ? 'bg-[var(--color-border-strong)]' : 'bg-[var(--color-border)]'}`} />}
          </li>
        );
      })}
    </ol>
  );
}

type MappingEditorProps = {
  preview: ImportPreview;
  mapping: Record<string, string>;
  onChange: (mapping: Record<string, string>) => void;
};

/**
 * Every CRM field with a dropdown of sheet columns and the first row's value, so a wrong match is obvious.
 * "Auto" = what the server detected; "Edited" = changed here (remembered for this sheet).
 */
export function MappingEditor({ preview, mapping, onChange }: MappingEditorProps) {
  const [showAll, setShowAll] = useState(false);
  const required = new Set(preview.requiredFields);
  const firstRow = preview.sampleRows[0] ?? {};
  const headers = preview.headers.filter(Boolean);
  const usedBy = new Map(Object.entries(mapping).map(([field, header]) => [header, field]));
  const unmapped = headers.filter(h => !usedBy.has(h));
  const optional = preview.fields.filter(f => !required.has(f));
  const visibleOptional = showAll ? optional : optional.filter(f => mapping[f]);
  const coverage = headers.length ? Math.round((usedBy.size / headers.length) * 100) : 0;

  const setField = (field: string, header: string) => {
    const next = Object.fromEntries(Object.entries(mapping).filter(([f, h]) => f !== field && h !== header));
    onChange(header ? { ...next, [field]: header } : next);
  };

  const row = (field: string) => {
    const header = mapping[field];
    const isRequired = required.has(field);
    const isMissing = isRequired && !header;
    const isEdited = (preview.mapping[field] ?? '') !== (header ?? '');
    const sample = header ? firstRow[header] : '';
    return (
      <div
        key={field}
        className={`grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,13rem)] ${isMissing ? 'border-[var(--color-danger)]' : 'border-transparent'}`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate text-[13px] text-text-primary">{fieldLabel(field)}</span>
          {isRequired && <span className="text-[var(--color-danger)] text-xs" aria-label="required">*</span>}
          {header && (
            <span className={`rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[11px] ${isEdited ? 'text-text-primary' : 'text-text-tertiary'}`}>
              {isEdited ? 'Edited' : 'Auto'}
            </span>
          )}
        </div>
        <select
          value={header ?? ''}
          onChange={e => setField(field, e.target.value)}
          aria-label={`Sheet column for ${fieldLabel(field)}`}
          className="h-8 w-full min-w-0 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none"
        >
          <option value="">Not in sheet</option>
          {headers.map(h => (
            <option key={h} value={h}>{h}{usedBy.has(h) && usedBy.get(h) !== field ? `  (used by ${fieldLabel(usedBy.get(h)!)})` : ''}</option>
          ))}
        </select>
        <p className={`col-span-2 truncate font-mono text-[12px] sm:col-span-1 ${isMissing ? 'text-[var(--color-danger)]' : 'text-text-tertiary'}`} title={sample}>
          {header ? (sample ? `e.g. ${sample}` : 'first row empty') : isMissing ? 'required — pick a column' : ''}
        </p>
      </div>
    );
  };

  return (
    <section className={`${PANEL_CLASS} space-y-5 p-5`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-text-primary">Column mapping</h3>
          <p className="mt-0.5 text-[13px] text-text-secondary">Check the sample values on the right. Fixes are remembered for this sheet.</p>
        </div>
        <div className="w-48">
          <div className="mb-1 flex justify-between text-[12px]">
            <span className="text-text-secondary">{usedBy.size} of {headers.length} columns used</span>
            <span className="font-mono text-text-primary">{coverage}%</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
            <div className="h-full rounded-full bg-[var(--color-text-secondary)]" style={{ width: `${coverage}%` }} />
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <p className={`px-3 ${SECTION_LABEL_CLASS}`}>Required</p>
        {preview.requiredFields.map(row)}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between px-3">
          <p className={SECTION_LABEL_CLASS}>Optional{showAll ? '' : ` · ${visibleOptional.length} detected`}</p>
          <button type="button" onClick={() => setShowAll(v => !v)} className="text-[12px] text-text-primary underline underline-offset-2 hover:text-[var(--color-accent)]">
            {showAll ? 'Show detected only' : `Show all ${optional.length} fields`}
          </button>
        </div>
        {visibleOptional.map(row)}
        {!showAll && visibleOptional.length === 0 && <p className="px-3 text-[13px] text-text-tertiary">No optional fields detected.</p>}
      </div>

      {unmapped.length > 0 && (
        <div className="rounded-md bg-[var(--color-bg-tertiary)] px-3 py-2">
          <p className="text-[12px] text-text-secondary">
            <span className="font-medium">Not imported ({unmapped.length}):</span> {unmapped.join(' · ')}
          </p>
        </div>
      )}
    </section>
  );
}

export function PreviewTable({ preview, mapping }: { preview: ImportPreview; mapping: Record<string, string> }) {
  const mappedHeaders = new Set(Object.values(mapping));
  // Mapped columns first, so the preview shows what will actually land in the CRM.
  const headers = preview.headers.filter(Boolean).sort((a, b) => Number(mappedHeaders.has(b)) - Number(mappedHeaders.has(a)));
  const shown = headers.slice(0, 8);
  return (
    <section className={`${PANEL_CLASS} overflow-hidden`}>
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--color-border)] px-5 py-3">
        <h3 className="text-[14px] font-semibold text-text-primary">Data preview</h3>
        <span className="font-mono text-[12px] text-text-tertiary">{preview.sampleRows.length} of {preview.rowCount.toLocaleString()} rows</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-[var(--color-bg-tertiary)]">
            <tr>
              {shown.map(h => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2.5 text-left text-[12px] font-medium">
                  <span className={mappedHeaders.has(h) ? 'text-text-primary' : 'text-text-tertiary'}>{h}</span>
                  {mappedHeaders.has(h) && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--color-success)] align-middle" title="Mapped" />}
                </th>
              ))}
              {headers.length > 8 && <th scope="col" className="px-3 py-2.5 text-left text-[12px] font-normal text-text-tertiary">+{headers.length - 8} more</th>}
            </tr>
          </thead>
          <tbody>
            {preview.sampleRows.map((r, i) => (
              <tr key={i} className="border-t border-[var(--color-border)]">
                {shown.map(h => <td key={h} className="py-2 px-3 text-text-secondary truncate max-w-[160px]">{r[h] || <span className="text-text-tertiary">—</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type ChangeFilter = 'all' | 'down' | 'up';
const FILTER_LABEL: Record<ChangeFilter, string> = { all: 'All', down: 'O/S dropped', up: 'O/S increased' };

export function ImportResultView({ result }: { result: ImportResult }) {
  const [filter, setFilter] = useState<ChangeFilter>('all');
  const changes = useMemo(
    () => result.balanceChanges.filter(c => filter === 'all' || (filter === 'down' ? c.sheetBalance < c.crmBalance : c.sheetBalance > c.crmBalance)),
    [result.balanceChanges, filter],
  );
  const totalOfficerCases = result.byOfficer?.reduce((sum, o) => sum + o.count, 0) ?? 0;

  return (
    <div className="space-y-4">
      <div className={`${PANEL_CLASS} px-5 py-4`}>
        <h2 className="text-[17px] font-semibold text-text-primary">Import complete</h2>
        <p className="mt-0.5 text-[13px] text-text-secondary">
          {result.imported ? `${result.imported.toLocaleString()} new cases are live in the CRM.` : 'No new accounts. Everything here is already in the CRM.'}
        </p>
      </div>

      <div className={`${KPI_GRID_CLASS} grid-cols-1 sm:grid-cols-3`}>
        <KpiCell label="New cases created" value={result.imported.toLocaleString()} />
        <KpiCell label="O/S differs from CRM" value={result.balanceChangeCount.toLocaleString()} tone={result.balanceChangeCount > 0 ? 'warn' : undefined} />
        <KpiCell label="Skipped (already in CRM or invalid)" value={result.skipped.toLocaleString()} />
      </div>

      {result.byOfficer && result.byOfficer.length > 0 && (
        <section className={`${PANEL_CLASS} overflow-hidden`}>
          <h3 className="border-b border-[var(--color-border)] px-5 py-3 text-[14px] font-semibold text-text-primary">New cases by officer</h3>
          <ul className="divide-y divide-[var(--color-border)]">
            {result.byOfficer.map(o => (
              <li key={o.officerId} className="flex items-center justify-between gap-3 px-5 py-2 text-[13px]">
                <span className="text-text-primary">{o.officerName}</span>
                <span className="font-mono text-text-primary">
                  {o.count.toLocaleString()}
                  <span className="ml-2 text-[12px] text-text-tertiary">{totalOfficerCases ? `${Math.round((o.count / totalOfficerCases) * 100)}%` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.balanceChangeCount > 0 && (
        <section className={`${PANEL_CLASS} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-3">
            <div>
              <h3 className="text-[14px] font-semibold text-text-primary">
                Balance changes <span className="font-mono font-normal text-text-tertiary">{result.balanceChangeCount.toLocaleString()}</span>
              </h3>
              <p className="text-[12px] text-text-tertiary">Existing cases were not changed. A lower O/S in the sheet can mean a payment the CRM has not logged.</p>
            </div>
            <div className="inline-flex overflow-hidden rounded-md border border-[var(--color-border-strong)] text-[12px]" role="group" aria-label="Filter balance changes">
              {(Object.keys(FILTER_LABEL) as ChangeFilter[]).map(f => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`border-r border-[var(--color-border-strong)] px-2.5 py-1 last:border-r-0 ${filter === f ? 'bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}
                >
                  {FILTER_LABEL[f]}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[320px] overflow-y-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-[var(--color-bg-tertiary)]">
                <tr>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Account</th>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Debtor</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>CRM</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Sheet</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Change</th>
                </tr>
              </thead>
              <tbody>
                {changes.map(c => {
                  const diff = c.sheetBalance - c.crmBalance;
                  return (
                    <tr key={`${c.accountNumber}|${c.bank ?? ''}`} className="border-t border-[var(--color-border)]">
                      <td className="px-4 py-2 font-mono text-[12px] text-text-primary">{c.accountNumber}{c.bank && <span className="text-text-tertiary"> · {c.bank}</span>}</td>
                      <td className="px-4 py-2 text-text-primary">{c.name}</td>
                      <td className="px-4 py-2 text-right font-mono text-text-secondary">{formatAmount(c.crmBalance)}</td>
                      <td className="px-4 py-2 text-right font-mono text-text-primary">{formatAmount(c.sheetBalance)}</td>
                      <td className={`px-4 py-2 text-right font-mono ${diff < 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}`}>
                        {`${diff > 0 ? '+' : ''}${formatAmount(diff)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {changes.length === 0 && <p className="p-4 text-[13px] text-text-tertiary">Nothing in this filter.</p>}
            {result.balanceChangeCount > result.balanceChanges.length && (
              <p className="border-t border-[var(--color-border)] px-4 py-3 text-[12px] text-text-tertiary">Showing first {result.balanceChanges.length} of {result.balanceChangeCount}.</p>
            )}
          </div>
        </section>
      )}

      {result.errors.length > 0 && (
        <details className={PANEL_CLASS}>
          <summary className="cursor-pointer px-5 py-3 text-[14px] font-semibold text-text-primary">
            Skipped rows <span className="font-mono font-normal text-text-tertiary">{result.errors.length.toLocaleString()}</span>
          </summary>
          <div className="max-h-[300px] space-y-1 overflow-y-auto px-5 pb-4 font-mono text-[12px]">
            {result.errors.slice(0, 200).map((e, i) => <p key={i} className="text-text-secondary">{e}</p>)}
            {result.errors.length > 200 && <p className="text-text-tertiary">and {result.errors.length - 200} more</p>}
          </div>
        </details>
      )}
    </div>
  );
}
