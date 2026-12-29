import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import RecoveryCoachPanel from './RecoveryCoachPanel';

interface RecoveryCoachProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const RecoveryCoach: React.FC<RecoveryCoachProps> = ({ cases, currentUser }) => {
  const [search, setSearch] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const filtered = useMemo(() => {
    if (!search) return myCases.slice(0, 200);
    const q = search.toLowerCase();
    return myCases.filter(c =>
      c.debtor.name.toLowerCase().includes(q) ||
      c.loan.accountNumber.toLowerCase().includes(q) ||
      (c.debtor.cnic || '').toLowerCase().includes(q),
    ).slice(0, 200);
  }, [myCases, search]);

  const selectedCase = cases.find(c => c.id === selectedCaseId);

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Recovery coach"
        meta="Rule-based case notes. Replies are built from fixed rules over the case record, matched on keywords in your question. This is not AI."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="flex max-h-[calc(100vh-200px)] flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
          <div className="border-b border-[var(--color-border)] p-3">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name, account or CNIC"
              aria-label="Search cases"
              className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none"
            />
            <p className="mt-1.5 text-[12px] text-text-tertiary">
              <span className="font-mono">{filtered.length}</span> {filtered.length === 1 ? 'case' : 'cases'}
              {filtered.length === 200 ? ' (first 200 shown)' : ''}
            </p>
          </div>
          <div className="flex-1 divide-y divide-[var(--color-border)] overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="p-6 text-center text-[13px] text-text-secondary">No cases match.</p>
            ) : filtered.map(c => {
              const isSelected = selectedCaseId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCaseId(c.id)}
                  className={`w-full border-l-2 px-3 py-2.5 text-left hover:bg-[var(--color-bg-tertiary)] ${
                    isSelected ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]' : 'border-transparent'
                  }`}
                >
                  <p className="truncate text-[13px] font-medium text-text-primary">{c.debtor.name}</p>
                  <p className="truncate text-[12px] text-text-tertiary">
                    {c.loan.bank} · <span className="font-mono">{c.loan.accountNumber}</span>
                  </p>
                  <p className="font-mono text-[12px] text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-3">
          {selectedCase ? (
            <RecoveryCoachPanel case={selectedCase} allCases={cases} />
          ) : (
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-6 py-12 text-center">
              <h2 className="text-[15px] font-semibold text-text-primary">Pick a case</h2>
              <p className="mx-auto mt-1.5 max-w-md text-[13px] text-text-secondary">
                The notes read the case record (payments, promises to pay, status, age) and apply fixed rules.
                Questions are matched on keywords such as settlement, next step or opening line.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default RecoveryCoach;
