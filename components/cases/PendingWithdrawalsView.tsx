import React, { useState, useMemo } from 'react';
import { EnrichedCase, CRMStatus } from '../../types';
import Card from '../shared/Card';
import { formatCurrency } from '../../utils';
import { ICONS } from '../../constants';

interface PendingWithdrawalsViewProps {
  cases: EnrichedCase[];
  onConfirmWithdrawal: (caseId: string) => void;
}

const PendingWithdrawalsView: React.FC<PendingWithdrawalsViewProps> = ({ cases, onConfirmWithdrawal }) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [casesPerPage, setCasesPerPage] = useState(50);
  const [searchTerm, setSearchTerm] = useState('');

  const pendingCases = useMemo(() => {
    let tempCases = cases.filter(c => c.crmStatus === CRMStatus.WDS);
    
    if (!searchTerm) return tempCases;
    const lowercasedFilter = searchTerm.toLowerCase();
    return tempCases.filter(c => 
        (c.debtor?.name || '').toLowerCase().includes(lowercasedFilter) ||
        (c.loan?.accountNumber || '').toLowerCase().includes(lowercasedFilter)
    );
  }, [cases, searchTerm]);

  const paginatedCases = useMemo(() => {
    const startIndex = (currentPage - 1) * casesPerPage;
    return pendingCases.slice(startIndex, startIndex + casesPerPage);
  }, [pendingCases, currentPage, casesPerPage]);
  
  const totalPages = Math.ceil(pendingCases.length / casesPerPage);

  const TH_CLASS = "px-4 py-3 text-left text-[10px] font-black uppercase tracking-[0.15em] sticky top-0";
  const TH_STYLE: React.CSSProperties = { background: '#0A1628', color: 'rgba(255,255,255,0.7)' };
  const TD_CLASS = "px-4 py-4 whitespace-nowrap text-sm text-text-primary";
  
  const PaginationControls = () => (
     <div className="flex items-center justify-between flex-shrink-0 pt-4 border-t border-border">
            <div className="flex items-center gap-4">
                <div className="text-sm text-text-primary">
                    Showing <span className="font-medium">{(currentPage - 1) * casesPerPage + 1}</span> to <span className="font-medium">{Math.min(currentPage * casesPerPage, pendingCases.length)}</span> of <span className="font-medium">{pendingCases.length}</span> results
                </div>
                 <div className="flex items-center gap-2">
                    <label htmlFor="cases-per-page" className="text-sm text-text-secondary">Per Page:</label>
                    <select id="cases-per-page" value={casesPerPage} onChange={e => setCasesPerPage(Number(e.target.value))} className="text-sm bg-surface border border-border rounded-md p-1 focus:ring-1">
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
                    className="px-4 py-2 text-sm font-medium text-text-primary bg-surface border border-border rounded-md hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    Previous
                </button>
                <span className="text-sm text-text-secondary">Page {currentPage} of {totalPages}</span>
                <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages || totalPages === 0}
                    className="px-4 py-2 text-sm font-medium text-text-primary bg-surface border border-border rounded-md hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    Next
                </button>
            </div>
        </div>
  );

  return (
    <div className="min-h-full flex flex-col" style={{ background: 'var(--color-bg-primary)' }}>
      <div style={{ background: 'linear-gradient(135deg, #06111F 0%, #0D1F3C 60%, #1B2A4A 100%)', flexShrink: 0 }}>
        <div className="px-6 pt-5 pb-5 flex items-end justify-between flex-wrap gap-4">
          <div>
            <p className="text-[10px] font-black tracking-[0.25em] uppercase mb-1" style={{ color: '#F28C28' }}>WITHDRAWAL QUEUE</p>
            <h1 className="text-4xl font-black text-white leading-none tracking-tight">Pending Withdrawals</h1>
            <p className="text-[12px] text-white/60 mt-2">Cases flagged for withdrawal by officers, awaiting bank confirmation.</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-wider text-white/50">Pending Cases</p>
            <p className="text-2xl font-black" style={{ color: '#F28C28' }}>{pendingCases.length}</p>
          </div>
        </div>
      </div>

      <div className="p-4 md:p-6 flex-grow flex flex-col">
      <Card className="!p-4 flex-grow flex flex-col">
          <div className="flex flex-col md:flex-row items-center gap-4 mb-4">
              <div className="relative w-full md:flex-grow">
                   <div className="flex items-center bg-surface border border-border rounded-md shadow-sm focus-within:ring-2 focus-within:ring-accent focus-within:border-accent transition-shadow duration-200">
                      <span className="pl-3 pr-2 text-text-secondary">
                          {ICONS.case('h-5 w-5')}
                      </span>
                      <input 
                          type="text" 
                          value={searchTerm} 
                          onChange={e => setSearchTerm(e.target.value)} 
                          placeholder="Search by name or account..." 
                          className="w-full pr-4 py-2 border-0 focus:outline-none bg-transparent text-text-primary"
                      />
                  </div>
              </div>
          </div>
          
          <div className="mt-4"><PaginationControls /></div>

        <div className="overflow-auto border-t border-border flex-grow mt-4">
            <table className="min-w-full divide-y divide-border">
                <thead>
                    <tr style={{ background: '#0A1628' }}>
                        <th scope="col" className={TH_CLASS} style={TH_STYLE}>Debtor Name</th>
                        <th scope="col" className={TH_CLASS} style={TH_STYLE}>Bank</th>
                        <th scope="col" className={TH_CLASS} style={TH_STYLE}>Account No.</th>
                        <th scope="col" className={TH_CLASS} style={TH_STYLE}>O/S Balance</th>
                        <th scope="col" className={TH_CLASS} style={TH_STYLE}>Requested By</th>
                        <th scope="col" className={TH_CLASS} style={TH_STYLE}>Action</th>
                    </tr>
                </thead>
                <tbody className="bg-surface divide-y divide-border">
                    {paginatedCases.map(c => (
                        <tr key={c.id} className="hover:bg-surface-muted">
                            <td className={`${TD_CLASS} font-medium text-text-primary`}>{c.debtor.name}</td>
                            <td className={TD_CLASS}>{c.loan.bank}</td>
                            <td className={TD_CLASS}>{c.loan.accountNumber}</td>
                            <td className={`${TD_CLASS} font-semibold text-red-600`}>{formatCurrency(c.loan.currentBalance, c.loan.currency)}</td>
                            <td className={TD_CLASS}>{c.officer.name}</td>
                            <td className={TD_CLASS}>
                              <button 
                                onClick={() => {
                                    if(window.confirm(`Are you sure you want to confirm the withdrawal for ${c.debtor.name}? This action cannot be undone.`)) {
                                        onConfirmWithdrawal(c.id)
                                    }
                                }} 
                                className="px-3 py-1 text-xs font-medium text-white bg-primary rounded-md hover:bg-primary-dark"
                              >
                                  Confirm Withdrawal
                              </button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
             {paginatedCases.length === 0 && (
                <div className="flex flex-col items-center justify-center text-center p-12">
                  <div className="inline-flex items-center justify-center w-14 h-14 rounded-full mb-3" style={{ background: 'rgba(16,185,129,0.1)', color: '#16A34A' }}>
                    {ICONS.success('w-7 h-7')}
                  </div>
                  <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>Nothing pending</h3>
                  <p className="text-sm mt-1 max-w-sm" style={{ color: 'var(--color-text-secondary)' }}>
                    There are no withdrawal requests waiting for confirmation. New requests appear here when an officer flags a case as WDS.
                  </p>
                </div>
             )}
        </div>

        <div className="mt-4">
            <PaginationControls />
        </div>
      </Card>
      </div>
    </div>
  );
};
export default PendingWithdrawalsView;