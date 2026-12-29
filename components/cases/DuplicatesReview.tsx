import React, { useState, useEffect, useCallback } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { casesApi } from '../../src/api/cases.api';
import { useFeedback } from '../../src/contexts/FeedbackContext';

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
  const [actionId, setActionId] = useState<string | null>(null);
  const { showToast, confirm } = useFeedback();

  const isAdmin = currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await casesApi.getFlaggedDuplicates();
      setFlagged(data);
    } catch {
      setFlagged([]);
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
    return <div className="p-8 text-center text-[var(--color-text-tertiary)] text-sm">Loading flagged duplicates...</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">Duplicate Cases Review</h2>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
            Officers flag cases they believe are duplicates. Admins approve (delete) or reject each flag.
          </p>
        </div>
        <span className="px-3 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
          {flagged.length} pending
        </span>
      </div>

      {flagged.length === 0 ? (
        <div className="text-center py-12 text-[var(--color-text-tertiary)]">
          <p className="text-sm">No duplicate flags pending review.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {flagged.map((c) => {
            const flaggedByUser = users.find(u => u.id === c.duplicateFlaggedBy);
            const originalCase = c.duplicateOfCaseId
              ? allCases.find(ac => ac.id === c.duplicateOfCaseId)
              : null;
            const isBusy = actionId === c.id;

            return (
              <div key={c.id} className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20 overflow-hidden">
                <div className="px-4 py-3 flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button onClick={() => onSelectCase(c.id)}
                        className="text-sm font-bold text-[var(--color-text-primary)] hover:text-[var(--color-accent)] hover:underline truncate">
                        {c.debtor?.name || 'Unknown Debtor'}
                      </button>
                      <span className="text-[10px] font-mono bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 rounded border border-[var(--color-border)] text-[var(--color-text-secondary)]">
                        {c.loan?.accountNumber}
                      </span>
                      {c.loan?.bank && <span className="text-[11px] text-[var(--color-text-tertiary)]">{c.loan.bank}</span>}
                    </div>
                    <div className="mt-1 flex items-center gap-3 flex-wrap text-[11px] text-[var(--color-text-secondary)]">
                      <span>O/S: <strong className="text-red-600 dark:text-red-400">{formatCurrency(c.loan?.currentBalance, c.loan?.currency)}</strong></span>
                      <span>Flagged by: <strong>{flaggedByUser?.name || 'Unknown'}</strong></span>
                      <span>On: {c.duplicateFlaggedAt ? formatDate(c.duplicateFlaggedAt) : '—'}</span>
                    </div>
                    {c.duplicateFlagNote && (
                      <p className="mt-1 text-[11px] text-[var(--color-text-secondary)] italic">Note: {c.duplicateFlagNote}</p>
                    )}
                    {originalCase && (
                      <div className="mt-2 text-[11px] p-2 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                        <span className="font-bold text-[var(--color-text-primary)]">Flagged as duplicate of: </span>
                        <button onClick={() => onSelectCase(originalCase.id)} className="text-[var(--color-accent)] hover:underline">
                          {originalCase.debtor.name} — {originalCase.loan.accountNumber}
                        </button>
                        <span className="ml-2 text-[var(--color-text-tertiary)]">({formatCurrency(originalCase.loan.currentBalance, originalCase.loan.currency)})</span>
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        disabled={isBusy}
                        onClick={() => handleReject(c.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)] transition disabled:opacity-40">
                        Not Duplicate
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() => handleApprove(c.id)}
                        className="px-3 py-1.5 text-xs font-bold text-white rounded-lg bg-red-600 hover:bg-red-700 transition disabled:opacity-40">
                        {isBusy ? 'Processing...' : 'Delete Duplicate'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default DuplicatesReview;
