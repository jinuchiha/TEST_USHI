import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, CRMStatus, Role, SubStatus } from '../../types';
import Card from '../shared/Card';
import { formatCurrency, formatDate, getAge, exportToCsv, convertToAED } from '../../utils';
import { ICONS } from '../../constants';
import ImportCasesModal from './ImportCasesModal';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS, TABLE_HEAD_CLASS } from '../shared/KpiCell';
import EmptyState from '../shared/EmptyState';
import { useDialogFocus, useFeedback } from '../../src/contexts/FeedbackContext';


interface WithdrawnCasesViewProps {
  cases: EnrichedCase[];
  coordinators: User[];
  onReactivate: (caseId: string, newOfficerId: string) => void;
  onSelectCase: (caseId: string) => void;
  currentUser: User;
  onBulkReactivate: (caseIds: string[], newOfficerId: string) => void;
}

const ReactivateModal: React.FC<{
    caseInfo: EnrichedCase;
    coordinators: User[];
    onClose: () => void;
    onConfirm: (caseId: string, officerId: string) => void;
}> = ({ caseInfo, coordinators, onClose, onConfirm }) => {
    const [selectedOfficerId, setSelectedOfficerId] = useState('');
    const { showToast } = useFeedback();
    const dialogRef = useDialogFocus<HTMLDivElement>({ isOpen: true, onClose });

    const handleConfirm = () => {
        if (!selectedOfficerId) {
            showToast('Select a coordinator to reactivate the case.', 'error');
            return;
        }
        onConfirm(caseInfo.id, selectedOfficerId);
        onClose();
    };

    return (
        <div className="fixed inset-0 z-[var(--z-overlay)] flex items-center justify-center bg-[var(--color-scrim)] p-4" onClick={onClose}>
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="reactivate-title"
                className="w-full max-w-md rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-floating"
                onClick={e => e.stopPropagation()}
            >
                <div className="px-5 pb-4 pt-5">
                    <h3 id="reactivate-title" className="text-[17px] font-semibold text-text-primary">Reactivate case</h3>
                    <p className="mt-1 text-sm text-text-secondary">Reassign this case to an active workload.</p>

                    <dl className="mt-4 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] text-sm">
                        <div className="flex items-center justify-between px-3 py-2">
                            <dt className="text-text-secondary">Debtor</dt>
                            <dd className="font-medium text-text-primary">{caseInfo.debtor.name}</dd>
                        </div>
                        <div className="flex items-center justify-between px-3 py-2">
                            <dt className="text-text-secondary">Account</dt>
                            <dd className="font-mono text-text-primary">{caseInfo.loan.accountNumber}</dd>
                        </div>
                        <div className="flex items-center justify-between px-3 py-2">
                            <dt className="text-text-secondary">Outstanding</dt>
                            <dd className="font-mono text-text-primary">{formatCurrency(caseInfo.loan.currentBalance, caseInfo.loan.currency)}</dd>
                        </div>
                    </dl>

                    <label htmlFor="coordinator-select" className="mt-4 block text-[12px] text-text-tertiary">Assign to</label>
                    <select
                        id="coordinator-select"
                        value={selectedOfficerId}
                        onChange={e => setSelectedOfficerId(e.target.value)}
                        className="mt-1 block h-9 w-full rounded-md px-3 text-[13px]"
                    >
                        <option value="" disabled>Select a coordinator</option>
                        {coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </div>

                <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-5 py-3">
                    <HeaderButton onClick={onClose}>Cancel</HeaderButton>
                    <HeaderButton primary onClick={handleConfirm} disabled={!selectedOfficerId}>Reactivate and assign</HeaderButton>
                </div>
            </div>
        </div>
    );
};


const WithdrawnCasesView: React.FC<WithdrawnCasesViewProps> = ({ cases, coordinators, onReactivate, onSelectCase, currentUser, onBulkReactivate }) => {
  const [requestedPage, setCurrentPage] = useState(1);
  const [casesPerPage, setCasesPerPage] = useState(50);
  const [searchTerm, setSearchTerm] = useState('');
  const [reactivateCase, setReactivateCase] = useState<EnrichedCase | null>(null);
  const { showToast } = useFeedback();
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isBulkReactivateModalOpen, setIsBulkReactivateModalOpen] = useState(false);
  const [activeFilters, setActiveFilters] = useState({
      bank: 'all',
      subStatus: 'all',
      coordinatorId: 'all',
  });

  const uniqueBanks = useMemo(() => [...new Set(cases.map(c => c.loan?.bank || '').filter(Boolean).sort())], [cases]);
  const uniqueSubStatuses = useMemo(() => [...new Set(cases.map(c => c.subStatus || '').filter(Boolean).sort())], [cases]);

  const handleFilterChange = (filterName: string, value: string) => {
    setActiveFilters(prev => ({ ...prev, [filterName]: value }));
    setCurrentPage(1);
  };
  
  const withdrawnCases = useMemo(() => {
    let tempCases = cases.filter(c => c.crmStatus === CRMStatus.WITHDRAWN);

    // Hide archived cases from non-admins
    if (currentUser.role !== Role.ADMIN) {
        tempCases = tempCases.filter(c => c.subStatus !== SubStatus.ARCHIVED_BANK_RECALL && c.subStatus !== SubStatus.ARCHIVED_PAID_AND_WITHDRAWN);
    }
    
    if (activeFilters.bank !== 'all') {
      tempCases = tempCases.filter(c => c.loan?.bank === activeFilters.bank);
    }
    if (activeFilters.subStatus !== 'all') {
      tempCases = tempCases.filter(c => c.subStatus === activeFilters.subStatus);
    }
    if (currentUser.role !== Role.OFFICER && activeFilters.coordinatorId !== 'all') {
      tempCases = tempCases.filter(c => c.assignedOfficerId === activeFilters.coordinatorId);
    }

    if (searchTerm) {
        const lowercasedFilter = searchTerm.toLowerCase();
        return tempCases.filter(c => 
            (c.debtor?.name || '').toLowerCase().includes(lowercasedFilter) ||
            (c.loan?.accountNumber || '').toLowerCase().includes(lowercasedFilter)
        );
    }
    return tempCases;
  }, [cases, searchTerm, activeFilters, currentUser.role]);

    const stats = useMemo(() => {
        const totalInactive = withdrawnCases.length;
        const totalInactiveOS = withdrawnCases.reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);
        return { totalInactive, totalInactiveOS };
    }, [withdrawnCases]);

  const totalPages = Math.ceil(withdrawnCases.length / casesPerPage);
  // A search or filter can shrink the list below the page the user was on.
  const currentPage = Math.min(requestedPage, Math.max(1, totalPages));
  const hasActiveQuery = searchTerm.trim() !== '' || activeFilters.bank !== 'all' || activeFilters.subStatus !== 'all' || activeFilters.coordinatorId !== 'all';

  const paginatedCases = useMemo(() => {
    const startIndex = (currentPage - 1) * casesPerPage;
    return withdrawnCases.slice(startIndex, startIndex + casesPerPage);
  }, [withdrawnCases, currentPage, casesPerPage]);
  
  const handleBulkReactivateImport = (file: File, officerId?: string) => {
    if (!officerId) {
        showToast('Select a coordinator to assign the reactivated cases to.', 'error');
        return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
        const text = event.target?.result;
        if (typeof text === 'string') {
            const caseIds = text.split('\n').map(id => id.trim()).filter(Boolean);
            onBulkReactivate(caseIds, officerId);
        }
    };
    reader.readAsText(file);
    setIsBulkReactivateModalOpen(false);
  };

  const handleExport = () => {
    const headers = {
        'debtor.name': 'Debtor',
        'debtor.passport': 'Passport',
        'loan.accountNumber': 'Account',
        'loan.bank': 'Bank',
        'loan.currentBalance': 'O/S Balance',
        'loan.currency': 'Currency',
        'subStatus': 'Reason',
        'history.0.notes': 'Last Note',
        'officer.name': 'Last Officer'
    };
    exportToCsv(`inactive_cases_${new Date().toISOString().split('T')[0]}`, withdrawnCases, headers);
  };

  const TH_CLASS = `${TABLE_HEAD_CLASS} !px-4 sticky top-0`;
  const TD_CLASS = "px-4 py-4 whitespace-nowrap text-sm text-text-primary";
  
  const FilterPanel = () => (
    <div className="mb-4 space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-muted)] p-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label className="text-sm font-medium text-text-secondary">Bank</label>
          <select value={activeFilters.bank} onChange={e => handleFilterChange('bank', e.target.value)} className="mt-1 w-full rounded-md py-2 pl-3 pr-8 text-sm">
              <option value="all">All banks</option>
              {uniqueBanks.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div>
          <label className="text-sm font-medium text-text-secondary">Reason</label>
          <select value={activeFilters.subStatus} onChange={e => handleFilterChange('subStatus', e.target.value)} className="mt-1 w-full rounded-md py-2 pl-3 pr-8 text-sm">
              <option value="all">All reasons</option>
              {uniqueSubStatuses.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        {currentUser.role !== Role.OFFICER && (
             <div>
                <label className="text-sm font-medium text-text-secondary">Coordinator</label>
                <select value={activeFilters.coordinatorId} onChange={e => handleFilterChange('coordinatorId', e.target.value)} className="mt-1 w-full rounded-md py-2 pl-3 pr-8 text-sm">
                    <option value="all">All coordinators</option>
                    {coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
             </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="min-h-full flex flex-col">
        <PageHeader
          eyebrow="Archive"
          title="Inactive cases"
          meta="Cases marked inactive or withdrawn. Review, search and reactivate."
          actions={
            <>
              <HeaderButton onClick={handleExport}>{ICONS.export('w-4 h-4')} Export CSV</HeaderButton>
              {(currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
                <HeaderButton primary onClick={() => setIsBulkReactivateModalOpen(true)}>
                  {ICONS.upload('w-4 h-4')} Bulk reactivate
                </HeaderButton>
              )}
            </>
          }
        >
          <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:max-w-xl`}>
            <KpiCell label="Inactive cases" value={stats.totalInactive.toLocaleString()} />
            <KpiCell label="Outstanding in archive" value={formatCurrency(stats.totalInactiveOS, 'AED')} />
          </div>
        </PageHeader>

        <div className="flex-1 pt-5 flex flex-col">
        <Card className="!p-4 flex-grow flex flex-col">
            <div className="flex flex-col md:flex-row items-center gap-4 mb-4">
                 <div className="relative w-full md:flex-grow">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      {ICONS.search('h-5 w-5 text-text-secondary')}
                  </div>
                  <input 
                      type="text" 
                      value={searchTerm} 
                      onChange={e => setSearchTerm(e.target.value)} 
                      placeholder="Search by name or account"
                      aria-label="Search by name or account"
                      className="block h-9 w-full rounded-md pl-10 pr-3 sm:text-sm"
                  />
              </div>
                 <button onClick={() => setIsFilterOpen(!isFilterOpen)} aria-expanded={isFilterOpen} className="flex h-9 w-full items-center justify-center gap-2 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] md:w-auto">
                  {ICONS.filter('w-4 h-4')}
                  Filters
              </button>
            </div>
             {isFilterOpen && <FilterPanel />}

          <div className="flex-grow overflow-auto rounded-lg border border-[var(--color-border)]">
              <table className="min-w-full">
                  <thead>
                      <tr>
                          <th scope="col" className={TH_CLASS}>Debtor</th>
                          <th scope="col" className={TH_CLASS}>Account</th>
                          <th scope="col" className={TH_CLASS}>Bank</th>
                          <th scope="col" className={TH_CLASS}>Outstanding</th>
                          <th scope="col" className={TH_CLASS}>Reason</th>
                          <th scope="col" className={TH_CLASS + " w-1/4"}>Last note</th>
                          <th scope="col" className={TH_CLASS}>Last officer</th>
                          {(currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
                            <th scope="col" className={TH_CLASS}>Action</th>
                          )}
                      </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                      {paginatedCases.map(c => (
                          <tr key={c.id} className="hover:bg-[var(--color-bg-muted)]">
                              <td onClick={() => onSelectCase(c.id)} className={`${TD_CLASS} font-medium text-text-primary cursor-pointer hover:underline`}>
                                  <div>{c.debtor.name}</div>
                                  <div className="text-xs text-text-secondary">{getAge(c.debtor.dob)} years old</div>
                              </td>
                              <td className={TD_CLASS}>
                                  <div className="font-mono">{c.loan.accountNumber}</div>
                                  <div className="text-xs text-text-secondary">{c.debtor.passport}</div>
                              </td>
                              <td className={TD_CLASS}>
                                  <div>{c.loan.bank}</div>
                                  <div className="text-xs text-text-secondary">{c.loan.product}</div>
                              </td>
                              <td className={`${TD_CLASS} font-mono`}>{formatCurrency(c.loan.currentBalance, c.loan.currency)}</td>
                              <td className={TD_CLASS}>{c.subStatus}</td>
                              <td className={`${TD_CLASS} whitespace-normal`}>{c.history[0]?.notes || '\u2014'}</td>
                              <td className={TD_CLASS}>{c.officer.name}</td>
                              {(currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
                                <td className={TD_CLASS}>
                                    {c.subStatus !== SubStatus.ARCHIVED_BANK_RECALL && c.subStatus !== SubStatus.ARCHIVED_PAID_AND_WITHDRAWN && (
                                        <HeaderButton onClick={() => setReactivateCase(c)} className="!h-8 !text-xs">Reactivate</HeaderButton>
                                    )}
                                </td>
                              )}
                          </tr>
                      ))}
                  </tbody>
              </table>
               {paginatedCases.length === 0 && (
                 <EmptyState title={hasActiveQuery ? 'No inactive cases match these filters' : 'No inactive cases'} />
               )}
          </div>

            {withdrawnCases.length > 0 && (
            <div className="mt-4 flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
                <div className="flex items-center gap-4">
                    <div className="text-[13px] text-text-secondary">
                        Showing <span className="font-mono text-text-primary">{(currentPage - 1) * casesPerPage + 1}</span> to <span className="font-mono text-text-primary">{Math.min(currentPage * casesPerPage, withdrawnCases.length)}</span> of <span className="font-mono text-text-primary">{withdrawnCases.length}</span>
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
                  <button onClick={() => setCurrentPage(Math.max(1, currentPage - 1))} disabled={currentPage === 1} className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 h-9 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
                  <span className="font-mono text-[13px] text-text-secondary">{currentPage} / {totalPages}</span>
                  <button onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))} disabled={currentPage === totalPages} className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 h-9 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50">Next</button>
              </div>
            </div>
            )}
        </Card>
        </div>
      </div>
      {reactivateCase && (
        <ReactivateModal 
            caseInfo={reactivateCase}
            coordinators={coordinators}
            onClose={() => setReactivateCase(null)}
            onConfirm={onReactivate}
        />
      )}
      {isBulkReactivateModalOpen && (
          <ImportCasesModal 
            isOpen={isBulkReactivateModalOpen}
            onClose={() => setIsBulkReactivateModalOpen(false)}
            onImport={handleBulkReactivateImport}
            title="Bulk reactivate cases"
            instructions="Upload a text file with one Case ID per line. All found cases will be reactivated and assigned to the selected coordinator."
            fileType=".txt"
            showCoordinatorSelect={true}
            coordinators={coordinators}
          />
      )}
    </>
  );
};

export default WithdrawnCasesView;