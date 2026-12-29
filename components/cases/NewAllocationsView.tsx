import React, { useState, useMemo, useEffect } from 'react';
import { EnrichedCase, CRMStatus } from '../../types';
import Card from '../shared/Card';
import { formatCurrency, formatDate, getStatusPillClasses, getAge, convertToAED, exportToCsv } from '../../utils';
import { ICONS } from '../../constants';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS, TABLE_HEAD_CLASS } from '../shared/KpiCell';
import EmptyState from '../shared/EmptyState';

interface NewAllocationsViewProps {
  cases: EnrichedCase[];
  onSelectCase: (caseId: string) => void;
}

type SortableKey = 'debtor.name' | 'loan.bank' | 'loan.currentBalance' | 'creationDate' | 'statusCode';

const NewAllocationsView: React.FC<NewAllocationsViewProps> = ({ cases, onSelectCase }) => {
  const [requestedPage, setCurrentPage] = useState(1);
  const [casesPerPage, setCasesPerPage] = useState(50);
  const [searchTerm, setSearchTerm] = useState('');
  
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [activeFilters, setActiveFilters] = useState({
      status: 'all',
      bank: 'all',
      os: 'all',
      age: 'all',
  });
  
  const [sortConfig, setSortConfig] = useState<{ key: SortableKey; direction: 'descending' | 'ascending' }>({ key: 'creationDate', direction: 'descending' });

  const uniqueBanks = useMemo(() => [...new Set(cases.map(c => c.loan?.bank || '').filter(Boolean).sort())], [cases]);
  
  const handleFilterChange = (filterName: string, value: string) => {
    setActiveFilters(prev => ({ ...prev, [filterName]: value }));
    setCurrentPage(1);
  }

  const requestSort = (key: SortableKey) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
        direction = 'descending';
    }
    setSortConfig({ key, direction });
  };
  
  const getNestedValue = (obj: any, path: string) => path.split('.').reduce((acc, part) => acc && acc[part], obj);

  const filteredCases = useMemo(() => {
    let tempCases = cases.filter(c => c.crmStatus !== CRMStatus.WITHDRAWN);

    if (activeFilters.bank !== 'all') {
      tempCases = tempCases.filter(c => c.loan?.bank === activeFilters.bank);
    }
    if (activeFilters.os !== 'all') {
        const [min, max] = activeFilters.os.split('-').map(Number);
        tempCases = tempCases.filter(c => {
            const balance = c.loan?.currentBalance || 0;
            return max ? (balance >= min && balance < max) : (balance >= min);
        });
    }
    if (activeFilters.age !== 'all') {
        const days = parseInt(activeFilters.age, 10);
        const cutoff = new Date(new Date().setDate(new Date().getDate() - days)).toISOString();
        tempCases = tempCases.filter(c => c.creationDate >= cutoff);
    }
    
    if (searchTerm) {
        const lowercasedFilter = searchTerm.toLowerCase();
        tempCases = tempCases.filter(c => 
            c.debtor?.name.toLowerCase().includes(lowercasedFilter) ||
            c.loan?.accountNumber.toLowerCase().includes(lowercasedFilter) ||
            c.debtor?.passport.toLowerCase().includes(lowercasedFilter)
        );
    }

    if (sortConfig !== null) {
      tempCases.sort((a, b) => {
        const aValue = getNestedValue(a, sortConfig.key);
        const bValue = getNestedValue(b, sortConfig.key);

        if (aValue === undefined || aValue === null) return 1;
        if (bValue === undefined || bValue === null) return -1;

        if (sortConfig.key === 'creationDate') {
            const dateA = new Date(aValue).getTime();
            const dateB = new Date(bValue).getTime();
            if (dateA < dateB) return sortConfig.direction === 'ascending' ? -1 : 1;
            if (dateA > dateB) return sortConfig.direction === 'ascending' ? 1 : -1;
            return 0;
        }

        if (aValue < bValue) {
          return sortConfig.direction === 'ascending' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'ascending' ? 1 : -1;
        }
        return 0;
      });
    }

    return tempCases;
  }, [cases, searchTerm, activeFilters, sortConfig]);

  const totalPages = Math.ceil(filteredCases.length / casesPerPage);
  // A search or filter can shrink the list below the page the user was on.
  const currentPage = Math.min(requestedPage, Math.max(1, totalPages));
  const hasActiveQuery = searchTerm.trim() !== '' || activeFilters.bank !== 'all' || activeFilters.os !== 'all' || activeFilters.age !== 'all';

  const paginatedCases = useMemo(() => {
    const startIndex = (currentPage - 1) * casesPerPage;
    return filteredCases.slice(startIndex, startIndex + casesPerPage);
  }, [filteredCases, currentPage, casesPerPage]);
  
   const handleExport = () => {
    const headers = {
        'debtor.name': 'Debtor',
        'debtor.passport': 'Passport',
        'loan.accountNumber': 'Account',
        'loan.bank': 'Bank',
        'loan.product': 'Product',
        'loan.currentBalance': 'O/S Balance',
        'loan.currency': 'Currency',
        'creationDate': 'Date Assigned',
        'statusCode': 'Status Code'
    };
    exportToCsv(`new_allocations_${new Date().toISOString().split('T')[0]}`, filteredCases, headers);
  };

  const TH_CLASS = `${TABLE_HEAD_CLASS} !px-4 sticky top-0`;
  const SORTABLE_TH_CLASS = `${TH_CLASS} cursor-pointer select-none hover:text-text-primary`;
  const TD_CLASS = "px-4 py-4 whitespace-nowrap text-sm text-text-primary";

  const getSortIndicator = (key: SortableKey) => {
    if (sortConfig?.key !== key) return null;
    return <span className="ml-1 opacity-70">{sortConfig.direction === 'ascending' ? '\u2191' : '\u2193'}</span>;
  };
  
  const FilterPanel = () => (
    <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-muted)] p-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label className="text-sm font-medium text-text-secondary">Bank</label>
          <select value={activeFilters.bank} onChange={e => handleFilterChange('bank', e.target.value)} className="mt-1 w-full rounded-md py-2 pl-3 pr-8 text-sm">
              <option value="all">All banks</option>
              {uniqueBanks.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div>
          <label className="text-sm font-medium text-text-secondary">Outstanding balance</label>
          <select value={activeFilters.os} onChange={e => handleFilterChange('os', e.target.value)} className="mt-1 w-full rounded-md py-2 pl-3 pr-8 text-sm">
              <option value="all">All balances</option>
              <option value="0-5000">&lt; 5,000</option>
              <option value="5000-10000">5,000 - 10,000</option>
              <option value="10000-25000">10,000 - 25,000</option>
              <option value="25000">25,000+</option>
          </select>
        </div>
         <div>
          <label className="text-sm font-medium text-text-secondary">Case age</label>
          <select value={activeFilters.age} onChange={e => handleFilterChange('age', e.target.value)} className="mt-1 w-full rounded-md py-2 pl-3 pr-8 text-sm">
              <option value="all">Any time</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
          </select>
        </div>
      </div>
    </div>
  );
  
  const PaginationControls = () => filteredCases.length === 0 ? null : (
    <div className="mt-4 flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
            <div className="flex items-center gap-4">
                <div className="text-[13px] text-text-secondary">
                    Showing <span className="font-mono text-text-primary">{(currentPage - 1) * casesPerPage + 1}</span> to <span className="font-mono text-text-primary">{Math.min(currentPage * casesPerPage, filteredCases.length)}</span> of <span className="font-mono text-text-primary">{filteredCases.length}</span> results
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
        eyebrow="Inbox"
        title="New allocations"
        meta="Open a case and log an action to move it to your active workload."
        actions={<HeaderButton onClick={handleExport}>{ICONS.export('w-4 h-4')} Export CSV</HeaderButton>}
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-1 sm:w-56`}>
          <KpiCell label="Awaiting action" value={filteredCases.length.toLocaleString()} />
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
                      placeholder="Search by name, account or passport"
                      aria-label="Search by name, account or passport"
                      className="block h-9 w-full rounded-md pl-10 pr-3 sm:text-sm"
                  />
              </div>
              <button onClick={() => setIsFilterOpen(!isFilterOpen)} aria-expanded={isFilterOpen} className="flex h-9 w-full items-center justify-center gap-2 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] md:w-auto">
                  {ICONS.filter('w-4 h-4')}
                  <span>Filters</span>
              </button>
          </div>
          {isFilterOpen && <FilterPanel />}
          


        <div className="mt-4 flex-grow overflow-auto rounded-lg border border-[var(--color-border)]">
            <table className="min-w-full">
                <thead>
                    <tr>
                        <th scope="col" className={SORTABLE_TH_CLASS} onClick={() => requestSort('debtor.name')}>
                            Debtor {getSortIndicator('debtor.name')}
                        </th>
                         <th scope="col" className={TH_CLASS}>
                            Account
                        </th>
                         <th scope="col" className={SORTABLE_TH_CLASS} onClick={() => requestSort('loan.bank')}>
                            Bank {getSortIndicator('loan.bank')}
                        </th>
                        <th scope="col" className={SORTABLE_TH_CLASS} onClick={() => requestSort('loan.currentBalance')}>
                            Outstanding {getSortIndicator('loan.currentBalance')}
                        </th>
                        <th scope="col" className={SORTABLE_TH_CLASS} onClick={() => requestSort('creationDate')}>
                            Date assigned {getSortIndicator('creationDate')}
                        </th>
                        <th scope="col" className={SORTABLE_TH_CLASS} onClick={() => requestSort('statusCode')}>
                            Status code {getSortIndicator('statusCode')}
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                    {paginatedCases.map(c => {
                        return (
                        <tr key={c.id} onClick={() => onSelectCase(c.id)} className="cursor-pointer hover:bg-[var(--color-bg-muted)]">
                            <td className={TD_CLASS}>
                                <div className="font-medium text-text-primary">{c.debtor.name}</div>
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
                            <td className={TD_CLASS}>{formatDate(c.creationDate)}</td>
                            <td className={TD_CLASS}>
                                <span className="inline-flex rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 font-mono text-xs text-text-secondary">
                                    {c.statusCode}
                                </span>
                            </td>
                        </tr>
                    )})}
                </tbody>
            </table>
             {paginatedCases.length === 0 && (
                <EmptyState
                  title={hasActiveQuery ? 'No new allocations match these filters' : 'No new allocations'}
                  description={hasActiveQuery ? undefined : 'Cases appear here when your manager assigns them to you.'}
                />
             )}
        </div>
          {/* Pagination Controls */}
          <PaginationControls />
      </Card>
      </div>
    </div>
  );
};

export default NewAllocationsView;