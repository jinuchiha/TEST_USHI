import React, { useState, useEffect, useCallback } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { casesApi } from '../../src/api/cases.api';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import { HeaderButton } from '../shared/PageHeader';

interface Props {
  currentUser: User;
  allCases: EnrichedCase[];
  users: User[];
  onSelectCase: (id: string) => void;
  onCaseDeleted: () => void;
}

const DuplicatesReview: React.FC<Props> = ({ currentUser, allCases, users, onSelectCase, onCaseDeleted }) => {
  const [flagged, setFlagged] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const { showToast, confirm } = useFeedback();

  const isAdmin = currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await casesApi.getFlaggedDuplicates();
      setFlagged(data);
      setLoadError(null);
    } catch (e) {
      setFlagged([]);
      setLoadError(e instanceof Error ? e.message : 'Could not load flagged duplicates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleApprove = async (id: string) => {
    if (!(await confirm({ title: 'Delete this duplicate case?', message: 'The case is removed as a confirmed duplicate. This cannot be undone.', confirmText: 'Delete', isDestructive: true }))) return;
    setActionId(id);
    try {
      await casesApi.delete(id, 'Confirmed duplicate — removed by admin');
      onCaseDeleted();
      await load();
    } catch (e: any) {
      showToast(e.message || 'Could not delete the case.', 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleReject = async (id: string) => {
    setActionId(id);
    try {
      await casesApi.unflagDuplicate(id);
      await load();
    } catch (e: any) {
      showToast(e.message || 'Could not clear the duplicate flag.', 'error');
    } finally {
      setActionId(null);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-[13px] text-text-tertiary">Loading flagged duplicates…</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-text-primary">Duplicate cases review</h2>
          <p className="mt-0.5 text-[12px] text-text-secondary">
            Officers flag cases they believe are duplicates. Admins and managers delete the duplicate or clear the flag.
          </p>
        </div>
        {!loadError && (
          <span className="text-[13px] text-text-secondary">
            <span className="font-mono text-text-primary">{flagged.length}</span> pending
          </span>
        )}
      </div>

      {loadError ? (
        <p role="alert" className="rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-[13px] text-[var(--color-danger)]">
          Could not load flagged duplicates. {loadError}
        </p>
      ) : flagged.length === 0 ? (
        <p className="py-12 text-center text-[13px] text-text-tertiary">No duplicate flags pending review.</p>
      ) : (
        <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
          {flagged.map((c) => {
            const flaggedByUser = users.find(u => u.id === c.duplicateFlaggedBy);
            const originalCase = c.duplicateOfCaseId
              ? allCases.find(ac => ac.id === c.duplicateOfCaseId)
              : null;
            const isBusy = actionId === c.id;

            return (
              <div key={c.id} className="flex flex-wrap items-start justify-between gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => onSelectCase(c.id)}
                      className="truncate text-[13.5px] font-medium text-text-primary hover:underline">
                      {c.debtor?.name || 'Unknown debtor'}
                    </button>
                    <span className="font-mono text-[12px] text-text-secondary">{c.loan?.accountNumber}</span>
                    {c.loan?.bank && <span className="text-[12px] text-text-tertiary">{c.loan.bank}</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12px] text-text-secondary">
                    <span>Outstanding <span className="font-mono text-text-primary">{formatCurrency(c.loan?.currentBalance, c.loan?.currency)}</span></span>
                    <span>Flagged by <span className="text-text-primary">{flaggedByUser?.name || 'Unknown'}</span></span>
                    <span>On {c.duplicateFlaggedAt ? formatDate(c.duplicateFlaggedAt) : '—'}</span>
                  </div>
                  {c.duplicateFlagNote && (
                    <p className="mt-1 text-[12px] text-text-secondary">Note: {c.duplicateFlagNote}</p>
                  )}
                  {originalCase && (
                    <p className="mt-1.5 text-[12px] text-text-secondary">
                      Flagged as duplicate of{' '}
                      <button type="button" onClick={() => onSelectCase(originalCase.id)} className="font-medium text-text-primary underline">
                        {originalCase.debtor.name} · <span className="font-mono">{originalCase.loan.accountNumber}</span>
                      </button>
                      <span className="ml-2 font-mono text-text-tertiary">{formatCurrency(originalCase.loan.currentBalance, originalCase.loan.currency)}</span>
                    </p>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <HeaderButton disabled={isBusy} onClick={() => handleReject(c.id)} className="!h-8">Not a duplicate</HeaderButton>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleApprove(c.id)}
                      className="inline-flex h-8 items-center rounded-md bg-[var(--color-danger)] px-3 text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-40">
                      {isBusy ? 'Working…' : 'Delete duplicate'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default DuplicatesReview;
