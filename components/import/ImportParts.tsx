import React, { useMemo, useState } from 'react';
import type { ImportPreview, ImportResult } from '../../src/api';
import { Icon, Eyebrow, formatAmount } from './importUi';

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

/** Connect → Map → Import progress; styled for the dark Import Center hero. */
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
              className={`inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap ${state === 'todo' ? 'text-white/40' : 'text-white'}`}
            >
              <span className={`h-6 w-6 rounded-full inline-flex items-center justify-center text-[11px] ${state === 'done' ? 'bg-[var(--color-success)] text-white' : state === 'active' ? 'bg-[var(--color-accent)] text-white shadow-[0_0_0_4px_var(--color-accent-glow)]' : 'bg-white/10 text-white/50'}`}>
                {state === 'done' ? <Icon.check className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </span>
            {i < steps.length - 1 && <span className={`h-px flex-1 ${i < current ? 'bg-[var(--color-success)]' : 'bg-white/15'}`} />}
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
        className={`grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,13rem)] items-center gap-x-3 gap-y-1 px-3 py-2 rounded-lg border transition-colors ${isMissing ? 'border-[var(--color-danger)]/50 bg-[var(--color-danger-light)]' : 'border-transparent hover:bg-[var(--color-bg-muted)]'}`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-text-primary truncate">{fieldLabel(field)}</span>
          {isRequired && <span className="text-[var(--color-danger)] text-xs" aria-label="required">*</span>}
          {header && (
            <span className={`font-mono text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded ${isEdited ? 'bg-[var(--color-info-light)] text-[var(--color-info)]' : 'bg-[var(--color-success-light)] text-[var(--color-success)]'}`}>
              {isEdited ? 'Edited' : 'Auto'}
            </span>
          )}
        </div>
        <select
          value={header ?? ''}
          onChange={e => setField(field, e.target.value)}
          aria-label={`Sheet column for ${fieldLabel(field)}`}
          className="h-8 px-2 text-xs rounded-lg min-w-0 w-full text-text-primary"
        >
          <option value="">— not in sheet —</option>
          {headers.map(h => (
            <option key={h} value={h}>{h}{usedBy.has(h) && usedBy.get(h) !== field ? `  (used by ${fieldLabel(usedBy.get(h)!)})` : ''}</option>
          ))}
        </select>
        <p className={`col-span-2 sm:col-span-1 font-mono text-[11px] truncate ${isMissing ? 'text-[var(--color-danger)]' : 'text-text-tertiary'}`} title={sample}>
          {header ? (sample ? `e.g. ${sample}` : 'first row empty') : isMissing ? 'required — pick a column' : ''}
        </p>
      </div>
    );
  };

  return (
    <section className="panel p-5 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <Eyebrow>Step 2</Eyebrow>
          <h3 className="text-base font-bold text-text-primary">Column mapping</h3>
          <p className="text-xs text-text-secondary mt-0.5">Check the sample values on the right. Fixes are remembered for this sheet.</p>
        </div>
        <div className="w-48">
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-text-secondary">{usedBy.size} of {headers.length} columns used</span>
            <span className="font-mono text-text-tertiary">{coverage}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--color-bg-tertiary)] overflow-hidden">
            <div className="h-full rounded-full bg-[var(--color-accent)] transition-all duration-500" style={{ width: `${coverage}%` }} />
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <div className="px-3"><Eyebrow>Required</Eyebrow></div>
        {preview.requiredFields.map(row)}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between px-3">
          <Eyebrow>Optional{showAll ? '' : ` · ${visibleOptional.length} detected`}</Eyebrow>
          <button type="button" onClick={() => setShowAll(v => !v)} className="text-[11px] font-semibold text-[var(--color-accent)] hover:underline">
            {showAll ? 'Show detected only' : `Show all ${optional.length} fields`}
          </button>
        </div>
        {visibleOptional.map(row)}
        {!showAll && visibleOptional.length === 0 && <p className="px-3 text-xs text-text-tertiary">No optional fields detected.</p>}
      </div>

      {unmapped.length > 0 && (
        <div className="rounded-lg bg-[var(--color-bg-muted)] px-3 py-2">
          <p className="text-[11px] text-text-secondary">
            <span className="font-semibold">Not imported ({unmapped.length}):</span> {unmapped.join(' · ')}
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
    <section className="panel overflow-hidden">
      <div className="px-5 py-3 border-b border-[var(--color-border)] flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">Data preview</h3>
        <span className="font-mono text-[11px] text-text-tertiary">{preview.sampleRows.length} of {preview.rowCount.toLocaleString()} rows</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[var(--color-bg-muted)]">
            <tr>
              {shown.map(h => (
                <th key={h} scope="col" className="text-left py-2 px-3 font-semibold whitespace-nowrap">
                  <span className={mappedHeaders.has(h) ? 'text-text-primary' : 'text-text-tertiary'}>{h}</span>
                  {mappedHeaders.has(h) && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--color-success)] align-middle" title="mapped" />}
                </th>
              ))}
              {headers.length > 8 && <th scope="col" className="text-left py-2 px-3 text-text-tertiary font-normal">+{headers.length - 8} more</th>}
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

function StatCard({ value, label, tone, icon }: { value: number; label: string; tone: string; icon: React.ReactNode }) {
  return (
    <div className="panel p-4 flex items-center gap-3">
      <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${tone}`}>{icon}</div>
      <div>
        <p className="text-2xl font-bold tabular-nums text-text-primary leading-none">{value.toLocaleString()}</p>
        <p className="text-[11px] text-text-tertiary mt-1">{label}</p>
      </div>
    </div>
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
      <div className="panel p-6 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[var(--color-success)] opacity-10 blur-2xl" aria-hidden="true" />
        <div className="flex items-center gap-4">
          <div className="h-11 w-11 rounded-full bg-[var(--color-success)] text-white flex items-center justify-center shadow-[0_0_0_6px_var(--color-success-light)]">
            <Icon.check className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-text-primary">Import complete</h2>
            <p className="text-xs text-text-secondary">
              {result.imported ? `${result.imported.toLocaleString()} new cases are live in the CRM.` : 'No new accounts — everything here is already in the CRM.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard value={result.imported} label="New cases created" tone="bg-[var(--color-success-light)] text-[var(--color-success)]" icon={<Icon.spark className="w-5 h-5" />} />
        <StatCard value={result.balanceChangeCount} label="O/S differs from CRM" tone="bg-[var(--color-info-light)] text-[var(--color-info)]" icon={<Icon.trend className="w-5 h-5" />} />
        <StatCard value={result.skipped} label="Skipped (already in CRM / invalid)" tone="bg-[var(--color-warning-light)] text-[var(--color-warning)]" icon={<Icon.alert className="w-5 h-5" />} />
      </div>

      {result.byOfficer && result.byOfficer.length > 0 && (
        <section className="panel p-5 space-y-3">
          <h3 className="text-sm font-bold">Distribution by officer</h3>
          {result.byOfficer.map(o => (
            <div key={o.officerId} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-text-primary">{o.officerName}</span>
                <span className="font-mono text-text-secondary">{o.count.toLocaleString()}</span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--color-bg-tertiary)] overflow-hidden">
                <div className="h-full rounded-full bg-[var(--color-accent)]" style={{ width: `${totalOfficerCases ? (o.count / totalOfficerCases) * 100 : 0}%` }} />
              </div>
            </div>
          ))}
        </section>
      )}

      {result.balanceChangeCount > 0 && (
        <section className="panel overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--color-border)] flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm font-bold">Balance changes ({result.balanceChangeCount.toLocaleString()})</h3>
              <p className="text-[11px] text-text-tertiary">Existing cases were not changed. A lower O/S in the sheet usually means a payment the CRM has not logged.</p>
            </div>
            <div className="inline-flex rounded-lg border border-[var(--color-border)] p-0.5 text-[11px] font-semibold" role="group" aria-label="Filter balance changes">
              {(Object.keys(FILTER_LABEL) as ChangeFilter[]).map(f => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`px-2.5 py-1 rounded-md transition ${filter === f ? 'bg-[var(--color-primary)] text-white dark:text-[#0C1220]' : 'text-text-secondary hover:text-text-primary'}`}
                >
                  {FILTER_LABEL[f]}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[320px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--color-bg-muted)] sticky top-0">
                <tr>
                  <th scope="col" className="text-left py-2 px-4 font-semibold">Account</th>
                  <th scope="col" className="text-left py-2 px-4 font-semibold">Debtor</th>
                  <th scope="col" className="text-right py-2 px-4 font-semibold">CRM</th>
                  <th scope="col" className="text-right py-2 px-4 font-semibold">Sheet</th>
                  <th scope="col" className="text-right py-2 px-4 font-semibold">Change</th>
                </tr>
              </thead>
              <tbody>
                {changes.map(c => {
                  const diff = c.sheetBalance - c.crmBalance;
                  return (
                    <tr key={`${c.accountNumber}|${c.bank ?? ''}`} className="border-t border-[var(--color-border)] hover:bg-[var(--color-bg-muted)]">
                      <td className="py-2 px-4 font-mono">{c.accountNumber}{c.bank && <span className="text-text-tertiary"> · {c.bank}</span>}</td>
                      <td className="py-2 px-4 text-text-primary">{c.name}</td>
                      <td className="py-2 px-4 text-right tabular-nums text-text-secondary">{formatAmount(c.crmBalance)}</td>
                      <td className="py-2 px-4 text-right tabular-nums text-text-primary font-semibold">{formatAmount(c.sheetBalance)}</td>
                      <td className="py-2 px-4 text-right">
                        <span className={`inline-block px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold ${diff < 0 ? 'pill-success' : 'pill-danger'}`}>
                          {diff > 0 ? '+' : ''}{formatAmount(diff)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {changes.length === 0 && <p className="p-4 text-xs text-text-tertiary">Nothing in this filter.</p>}
            {result.balanceChangeCount > result.balanceChanges.length && (
              <p className="px-4 py-3 text-[11px] text-text-tertiary border-t border-[var(--color-border)]">Showing first {result.balanceChanges.length} of {result.balanceChangeCount}.</p>
            )}
          </div>
        </section>
      )}

      {result.errors.length > 0 && (
        <details className="panel">
          <summary className="px-5 py-3 text-sm font-bold cursor-pointer">Skipped rows ({result.errors.length.toLocaleString()})</summary>
          <div className="max-h-[300px] overflow-y-auto px-5 pb-4 space-y-1 font-mono text-[11px]">
            {result.errors.slice(0, 200).map((e, i) => <p key={i} className="text-text-secondary">{e}</p>)}
            {result.errors.length > 200 && <p className="text-text-tertiary">… and {result.errors.length - 200} more</p>}
          </div>
        </details>
      )}
    </div>
  );
}
