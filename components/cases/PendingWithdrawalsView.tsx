import React, { useState, useMemo } from 'react';
import { EnrichedCase, CRMStatus } from '../../types';
import Card from '../shared/Card';
import { formatCurrency } from '../../utils';
import { ICONS } from '../../constants';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS, TABLE_HEAD_CLASS } from '../shared/KpiCell';
import EmptyState from '../shared/EmptyState';
import { useFeedback } from '../../src/contexts/FeedbackContext';

interface PendingWithdrawalsViewProps {
  cases: EnrichedCase[];
  onConfirmWithdrawal: (caseId: string) => void;
}

const PendingWithdrawalsView: React.FC<PendingWithdrawalsViewProps> = ({ cases, onConfirmWithdrawal }) => {
  const [requestedPage, setCurrentPage] = useState(1);
  const [casesPerPage, setCasesPerPage] = useState(50);
  const [searchTerm, setSearchTerm] = useState('');
  const { confirm } = useFeedback();

  const handleConfirmWithdrawal = async (caseToWithdraw: EnrichedCase) => {
    const isConfirmed = await confirm({
      title: `Confirm withdrawal for ${caseToWithdraw.debtor.name}?`,
      message: 'This cannot be undone.',
      confirmText: 'Confirm withdrawal',
      isDestructive: true,
    });
    if (isConfirmed) onConfirmWithdrawal(caseToWithdraw.id);
  };

  const pendingCases = useMemo(() => {
    let tempCases = cases.filter(c => c.crmStatus === CRMStatus.WDS);
    
    if (!searchTerm) return tempCases;
    const lowercasedFilter = searchTerm.toLowerCase();
    return tempCases.filter(c => 
        (c.debtor?.name || '').toLowerCase().includes(lowercasedFilter) ||
        (c.loan?.accountNumber || '').toLowerCase().includes(lowercasedFilter)
    );
  }, [cases, searchTerm]);

  const totalPages = Math.ceil(pendingCases.length / casesPerPage);
  // A search or a confirmed withdrawal can shrink the list below the page the user was on.
  const currentPage = Math.min(requestedPage, Math.max(1, totalPages));

  const paginatedCases = useMemo(() => {
    const startIndex = (currentPage - 1) * casesPerPage;
    return pendingCases.slice(startIndex, startIndex + casesPerPage);
  }, [pendingCases, currentPage, casesPerPage]);

  const TH_CLASS = `${TABLE_HEAD_CLASS} !px-4 sticky top-0`;
  const TD_CLASS = "px-4 py-4 whitespace-nowrap text-sm text-text-primary";
  
  const PaginationControls = () => pendingCases.length === 0 ? null : (
     <div className="mt-4 flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
            <div className="flex items-center gap-4">
                <div className="text-[13px] text-text-secondary">
                    Showing <span className="font-mono text-text-primary">{(currentPage - 1) * casesPerPage + 1}</span> to <span className="font-mono text-text-primary">{Math.min(currentPage * casesPerPage, pendingCases.length)}</span> of <span className="font-mono text-text-primary">{pendingCases.length}</span>
                </div>
                 <div className="flex items-center gap-2">
                    <label htmlFor="cases-per-page" className="text-sm text-text-secondary">Per page</label>
                    <select id="cases-per-page" value={casesPerPage} onChange={e => setCasesPerPage(Number(e.target.value))} className="h-8 rounded-md px-1.5 text-[13px]">
                        <option value={50}>50</option>
                        <option value={70}>70</option>
                        <option value={100}>100</option>
                    </select>
                </div>
            </div>
            <div className="flex items-center space-x-2">
                <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 h-9 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                    Previous
                </button>
                <span className="font-mono text-[13px] text-text-secondary">{currentPage} / {totalPages}</span>
                <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages || totalPages === 0}
                    className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 h-9 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                    Next
                </button>
            </div>
        </div>
  );

  return (
    <div className="min-h-full flex flex-col">
      <PageHeader
        eyebrow="Withdrawals"
        title="Pending withdrawals"
        meta="Cases flagged for withdrawal by officers, awaiting bank confirmation."
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-1 sm:w-56`}>
          <KpiCell label="Pending cases" value={pendingCases.length.toLocaleString()} tone={pendingCases.length > 0 ? 'warn' : undefined} />
        </div>
      </PageHeader>

      <div className="flex-1 pt-5 flex flex-col">
      <Card className="!p-4 flex-grow flex flex-col">
          <div className="flex flex-col md:flex-row items-center gap-4 mb-4">
              <div className="relative w-full md:flex-grow">
                   <div className="flex items-center rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] focus-within:border-[var(--color-accent)]">
                      <span className="pl-3 pr-2 text-text-secondary">
                          {ICONS.case('h-5 w-5')}
                      </span>
                      <input 
                          type="text" 
                          value={searchTerm} 
                          onChange={e => setSearchTerm(e.target.value)} 
                          placeholder="Search by name or account"
                          aria-label="Search by name or account" 
                          className="w-full pr-4 py-2 border-0 focus:outline-none bg-transparent text-text-primary"
                      />
                  </div>
              </div>
          </div>
          

        <div className="flex-grow overflow-auto rounded-lg border border-[var(--color-border)]">
            <table className="min-w-full">
                <thead>
                    <tr>
                        <th scope="col" className={TH_CLASS}>Debtor</th>
                        <th scope="col" className={TH_CLASS}>Bank</th>
                        <th scope="col" className={TH_CLASS}>Account</th>
                        <th scope="col" className={TH_CLASS}>Outstanding</th>
                        <th scope="col" className={TH_CLASS}>Requested by</th>
                        <th scope="col" className={TH_CLASS}>Action</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                    {paginatedCases.map(c => (
                        <tr key={c.id} className="hover:bg-[var(--color-bg-muted)]">
                            <td className={`${TD_CLASS} font-medium text-text-primary`}>{c.debtor.name}</td>
                            <td className={TD_CLASS}>{c.loan.bank}</td>
                            <td className={`${TD_CLASS} font-mono`}>{c.loan.accountNumber}</td>
                            <td className={`${TD_CLASS} font-mono`}>{formatCurrency(c.loan.currentBalance, c.loan.currency)}</td>
                            <td className={TD_CLASS}>{c.officer.name}</td>
                            <td className={TD_CLASS}>
                              <HeaderButton onClick={() => handleConfirmWithdrawal(c)} className="!h-8 !text-xs">Confirm withdrawal</HeaderButton>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
             {paginatedCases.length === 0 && (
                <EmptyState
                  title={searchTerm ? 'No pending withdrawals match this search' : 'No withdrawals are waiting for confirmation'}
                  description={searchTerm ? undefined : 'Requests appear here when an officer flags a case as WDS.'}
                />
             )}
        </div>

        <PaginationControls />
      </Card>
      </div>
    </div>
  );
};
export default PendingWithdrawalsView;