import React, { useState, useMemo } from 'react';
import { User, EnrichedCase } from '../../types';
import { formatCurrency, formatDate, exportToCsv, convertToAED } from '../../utils';
import { UNASSIGNED_USER } from '../../constants';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { useFeedback } from '../../src/contexts/FeedbackContext';

interface TeamAllocationViewProps {
  cases: EnrichedCase[];
  coordinators: User[];
  onSelectCase: (caseId: string) => void;
  onReassign: (caseIds: string[], newOfficerId: string) => void;
}

const FIELD = 'block w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const LABEL = 'mb-1 block text-[12px] text-text-tertiary';
const PANEL = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const TH_CLASS = 'sticky top-0 bg-[var(--color-bg-tertiary)] px-4 py-2 text-left text-[12px] font-medium text-text-tertiary';
const TD_CLASS = 'whitespace-nowrap px-4 py-2.5 text-[13px] text-text-primary';
const CHECKBOX = 'h-4 w-4 rounded border-[var(--color-border-strong)]';

type SortableKey = 'debtor.name' | 'loan.bank' | 'loan.currentBalance' | 'creationDate';

const TeamAllocationView: React.FC<TeamAllocationViewProps> = ({ cases, coordinators, onSelectCase, onReassign }) => {
  const [selectedCaseIds, setSelectedCaseIds] = useState<string[]>([]);
  const { showToast, confirm } = useFeedback();
  const [targetOfficerId, setTargetOfficerId] = useState<string>('');
  const [numCasesToAssign, setNumCasesToAssign] = useState(10);
  const [sortConfig, setSortConfig] = useState<{ key: SortableKey; direction: 'descending' | 'ascending' }>({ key: 'creationDate', direction: 'descending' });
  const [bankOfficerMap, setBankOfficerMap] = useState<Record<string, string>>({});

  const requestSort = (key: SortableKey) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
        direction = 'descending';
    }
    setSortConfig({ key, direction });
  };
  
  const getNestedValue = (obj: any, path: string) => path.split('.').reduce((acc, part) => acc && acc[part], obj);

  const assignableCases = useMemo(() => {
    let sortedCases = cases.filter(c => c.statusCode === 'UNASSIGNED' || c.assignedOfficerId === UNASSIGNED_USER.id);

    if (sortConfig !== null) {
        sortedCases.sort((a, b) => {
            const aValue = getNestedValue(a, sortConfig.key);
            const bValue = getNestedValue(b, sortConfig.key);
            
            if (aValue === bValue) return 0;
            if (aValue === undefined || aValue === null) return 1;
            if (bValue === undefined || bValue === null) return -1;
            
            let comparison = 0;
            if (typeof aValue === 'number' && typeof bValue === 'number') {
                comparison = aValue > bValue ? 1 : -1;
            } else {
                comparison = String(aValue).localeCompare(String(bValue));
            }
            
            return sortConfig.direction === 'ascending' ? comparison : -comparison;
        });
    }

    return sortedCases;
  }, [cases, sortConfig]);

  const bankStats = useMemo(() => {
    const stats: Record<string, { bank: string; caseCount: number; totalOutstanding: number; caseIds: string[] }> = {};
    assignableCases.forEach(c => {
      const bank = c.loan?.bank || 'Unknown';
      if (!stats[bank]) {
        stats[bank] = { bank, caseCount: 0, totalOutstanding: 0, caseIds: [] };
      }
      stats[bank].caseCount++;
      stats[bank].totalOutstanding += convertToAED(c.loan?.currentBalance || 0, c.loan?.currency || 'AED');
      stats[bank].caseIds.push(c.id);
    });
    return Object.values(stats).sort((a, b) => b.caseCount - a.caseCount);
  }, [assignableCases]);

  const handleBankOfficerChange = (bank: string, officerId: string) => {
    setBankOfficerMap(prev => ({ ...prev, [bank]: officerId }));
  };

  const handleBankAssignAll = (bank: string) => {
    const officerId = bankOfficerMap[bank];
    if (!officerId) {
      showToast('Select a coordinator first.', 'error');
      return;
    }
    const stat = bankStats.find(s => s.bank === bank);
    if (!stat || stat.caseIds.length === 0) return;
    onReassign(stat.caseIds, officerId);
    setBankOfficerMap(prev => { const next = { ...prev }; delete next[bank]; return next; });
  };

  const handleSelectCase = (caseId: string) => {
    setSelectedCaseIds(prev =>
      prev.includes(caseId) ? prev.filter(id => id !== caseId) : [...prev, caseId]
    );
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedCaseIds(assignableCases.map(c => c.id));
    } else {
      setSelectedCaseIds([]);
    }
  };

  const handleAssign = () => {
    if (selectedCaseIds.length === 0 || !targetOfficerId) {
      showToast('Select at least one case and a coordinator.', 'error');
      return;
    }
    onReassign(selectedCaseIds, targetOfficerId);
    setSelectedCaseIds([]);
    setTargetOfficerId('');
  };

  const handleAutoAssign = async () => {
    if (numCasesToAssign <= 0 || coordinators.length === 0) {
        showToast('Enter how many cases each coordinator gets. At least one coordinator must be available.', 'error');
        return;
    }

    const shuffledCases = [...assignableCases].sort(() => 0.5 - Math.random());
    let caseIndex = 0;

    if (shuffledCases.length < numCasesToAssign * coordinators.length) {
        const isConfirmed = await confirm({
            title: 'Assign only the available cases?',
            message: `${shuffledCases.length} new cases are available, fewer than the ${numCasesToAssign * coordinators.length} needed to give every coordinator ${numCasesToAssign}. Some coordinators get fewer or none.`,
            confirmText: 'Assign',
        });
        if (!isConfirmed) return;
    }
    
    coordinators.forEach(coordinator => {
        const casesForThisCoordinator = [];
        for (let i = 0; i < numCasesToAssign; i++) {
            if (caseIndex < shuffledCases.length) {
                casesForThisCoordinator.push(shuffledCases[caseIndex].id);
                caseIndex++;
            }
        }
        if (casesForThisCoordinator.length > 0) {
            onReassign(casesForThisCoordinator, coordinator.id);
        }
    });

    showToast(`Auto-assign finished. ${caseIndex} ${caseIndex === 1 ? 'case was' : 'cases were'} distributed.`, 'success');
    setSelectedCaseIds([]);
  };
  
  const handleExport = () => {
    const headers = {
        'debtor.name': 'Debtor',
        'loan.bank': 'Bank',
        'loan.currentBalance': 'O/S Balance',
        'loan.currency': 'Currency',
        'creationDate': 'Date Added',
        'statusCode': 'Reason'
    };
    exportToCsv(`unassigned_cases_${new Date().toISOString().split('T')[0]}`, assignableCases, headers);
  };

  const sortableHeader = (key: SortableKey, label: string, extraClass = '') => (
    <th
      scope="col"
      aria-sort={sortConfig.key === key ? sortConfig.direction : 'none'}
      className={`${TH_CLASS} ${extraClass}`}
    >
      <button type="button" onClick={() => requestSort(key)} className="font-medium hover:text-text-primary">
        {label}
        {sortConfig.key === key && <span className="ml-1">{sortConfig.direction === 'ascending' ? '▲' : '▼'}</span>}
      </button>
    </th>
  );
  const totalOutstandingAed = bankStats.reduce((sum, stat) => sum + stat.totalOutstanding, 0);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Cases"
        title="Case allocation"
        meta="Assign new and unassigned cases to coordinators."
        actions={<HeaderButton onClick={handleExport}>Export list</HeaderButton>}
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-3`}>
          <KpiCell label="Unassigned cases" value={assignableCases.length.toLocaleString()} />
          <KpiCell label="Banks with unassigned cases" value={bankStats.length} />
          <KpiCell label="Unassigned outstanding (AED)" value={assignableCases.length > 0 ? formatCurrency(totalOutstandingAed, 'AED') : '—'} />
        </div>
      </PageHeader>

      {bankStats.length > 0 && (
        <section className={`${PANEL} mt-5 overflow-hidden`}>
          <h2 className="px-4 py-2.5 text-[13px] font-semibold text-text-primary">Allocate by bank</h2>
          <div className="overflow-x-auto border-t border-[var(--color-border)]">
            <table className="min-w-full">
              <thead>
                <tr>
                  <th scope="col" className={TH_CLASS}>Bank</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Unassigned cases</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Outstanding (AED)</th>
                  <th scope="col" className={TH_CLASS}>Assign all to</th>
                  <th scope="col" className={TH_CLASS}><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {bankStats.map(stat => (
                  <tr key={stat.bank}>
                    <td className={`${TD_CLASS} font-medium`}>{stat.bank}</td>
                    <td className={`${TD_CLASS} text-right font-mono`}>{stat.caseCount}</td>
                    <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(stat.totalOutstanding, 'AED')}</td>
                    <td className={TD_CLASS}>
                      <select
                        aria-label={`Coordinator for ${stat.bank}`}
                        value={bankOfficerMap[stat.bank] || ''}
                        onChange={e => handleBankOfficerChange(stat.bank, e.target.value)}
                        className={`${FIELD} min-w-[160px]`}
                      >
                        <option value="" disabled>Select coordinator</option>
                        {coordinators.map(coord => (
                          <option key={coord.id} value={coord.id}>{coord.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className={`${TD_CLASS} text-right`}>
                      <HeaderButton onClick={() => handleBankAssignAll(stat.bank)} disabled={!bankOfficerMap[stat.bank]} className="!h-8">
                        Assign all {stat.caseCount}
                      </HeaderButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className={`${PANEL} flex max-h-[70vh] flex-col overflow-hidden lg:col-span-2`}>
          <h2 className="border-b border-[var(--color-border)] px-4 py-2.5 text-[13px] font-semibold text-text-primary">
            Unassigned queue <span className="font-mono font-normal text-text-secondary">{assignableCases.length}</span>
          </h2>
          <div className="overflow-y-auto">
            <table className="min-w-full">
              <thead>
                <tr>
                  <th scope="col" className={`${TH_CLASS} w-10`}>
                    <input type="checkbox" aria-label="Select all cases" onChange={handleSelectAll} checked={selectedCaseIds.length === assignableCases.length && assignableCases.length > 0} className={CHECKBOX} />
                  </th>
                  {sortableHeader('debtor.name', 'Debtor')}
                  {sortableHeader('loan.bank', 'Bank')}
                  {sortableHeader('loan.currentBalance', 'Outstanding', 'text-right')}
                  {sortableHeader('creationDate', 'Date added')}
                  <th scope="col" className={TH_CLASS}>Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {assignableCases.length > 0 ? assignableCases.map(c => (
                  <tr key={c.id} className={selectedCaseIds.includes(c.id) ? 'bg-[var(--color-bg-tertiary)]' : 'hover:bg-[var(--color-bg-tertiary)]'}>
                    <td className={TD_CLASS}>
                      <input type="checkbox" aria-label={`Select ${c.debtor?.name || 'case'}`} checked={selectedCaseIds.includes(c.id)} onChange={() => handleSelectCase(c.id)} className={CHECKBOX} />
                    </td>
                    <td className={TD_CLASS}>
                      <button type="button" onClick={() => onSelectCase(c.id)} className="font-medium hover:underline">{c.debtor?.name || '—'}</button>
                    </td>
                    <td className={TD_CLASS}>{c.loan?.bank}</td>
                    <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(c.loan?.currentBalance, c.loan?.currency)}</td>
                    <td className={TD_CLASS}>{formatDate(c.creationDate)}</td>
                    <td className={TD_CLASS}>
                      <span className="rounded-sm border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
                        {c.statusCode}
                      </span>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-[13px] text-text-tertiary">No unassigned cases.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside className={`${PANEL} sticky top-6 h-fit p-4`}>
          <div className="space-y-3">
            <h3 className="text-[13px] font-semibold text-text-primary">Manual assignment</h3>
            <p className="text-[13px] text-text-secondary">
              Selected cases <span className="font-mono text-text-primary">{selectedCaseIds.length}</span>
            </p>
            <div>
              <label htmlFor="coordinator-select" className={LABEL}>Assign to</label>
              <select id="coordinator-select" value={targetOfficerId} onChange={e => setTargetOfficerId(e.target.value)} className={FIELD}>
                <option value="" disabled>Select coordinator</option>
                {coordinators.map(coord => (
                  <option key={coord.id} value={coord.id}>{coord.name}</option>
                ))}
              </select>
            </div>
            <HeaderButton primary onClick={handleAssign} disabled={selectedCaseIds.length === 0 || !targetOfficerId} className="w-full justify-center">
              Assign selected
            </HeaderButton>
          </div>

          <div className="mt-4 space-y-3 border-t border-[var(--color-border)] pt-4">
            <h3 className="text-[13px] font-semibold text-text-primary">Random equal split</h3>
            <p className="text-[12px] text-text-tertiary">Shuffles the queue and gives each coordinator the same number of cases.</p>
            <div>
              <label htmlFor="num-cases" className={LABEL}>Cases per coordinator</label>
              <input
                type="number"
                id="num-cases"
                value={numCasesToAssign}
                onChange={e => setNumCasesToAssign(parseInt(e.target.value, 10))}
                className={`${FIELD} font-mono`}
              />
            </div>
            <HeaderButton onClick={handleAutoAssign} disabled={assignableCases.length === 0} className="w-full justify-center">
              Assign randomly
            </HeaderButton>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default TeamAllocationView;
