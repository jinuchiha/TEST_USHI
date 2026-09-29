import React, { useState, useMemo, useEffect } from 'react';
import { Case, CRMStatus, SubStatus, User, EnrichedCase, Role } from '../../types';
import { formatCurrency, getStatusPillClasses, formatDate, getAge, convertToAED, exportToCsv } from '../../utils';
import { ICONS, STATUS_MAP } from '../../constants';
import Card from '../shared/Card';
import ImportCasesModal from '../cases/ImportCasesModal';
import ConfirmationModal from '../shared/ConfirmationModal';
import EmptyState from '../shared/EmptyState';
import { usePortfolioSummary } from '../../hooks/usePortfolioSummary';
import SummarySourceBadge from './SummarySourceBadge';

interface OfficerDashboardProps {
  cases: EnrichedCase[];
  onSelectCase: (caseId: string) => void;
  currentUser: User;
  onAddCase: () => void;
  onImportCases: () => void;
  onBulkInactive: (caseIds: string[]) => void;
  onReassign: (caseIds: string[], newOfficerId: string) => void;
  filters: any;
  clearFilters: () => void;
  coordinators?: User[];
  onQuickLog?: (caseId: string, crm: CRMStatus, sub: SubStatus, contact: 'Contact' | 'Non Contact', work: 'Work' | 'Non Work', note: string) => void;
}

type SortableKey = 'loan.bank' | 'loan.product' | 'loan.accountNumber' | 'debtor.name' | 'loan.currentBalance' | 'crmStatus' | 'officer.name' | 'lastActionDate' | 'creationDate';

type OfficerTab = 'all' | 'thisMonth' | 'newAssigned' | 'paid' | 'duplicates';

// Fix 1: FilterPanel defined outside OfficerDashboard to prevent unmount on every render
interface FilterPanelProps {
  activeFilters: {
    status: string;
    subStatus: string;
    bank: string;
    product: string;
    age: string;
    ladStartDate: string;
    ladEndDate: string;
    coordinatorId: string;
    dpdMin: string;
    dpdMax: string;
    balanceMin: string;
    balanceMax: string;
    contactStatus: string;
    workStatus: string;
    tracingStatus: string;
    cyber: string;
  };
  availableSubStatuses: SubStatus[];
  uniqueBanks: string[];
  uniqueProducts: string[];
  uniqueTracingStatuses: string[];
  currentUserRole: Role;
  coordinators?: User[];
  onFilterChange: (filterName: string, value: string) => void;
  onClearAll: () => void;
}

const FilterPanel: React.FC<FilterPanelProps> = ({
  activeFilters,
  availableSubStatuses,
  uniqueBanks,
  uniqueProducts,
  uniqueTracingStatuses,
  currentUserRole,
  coordinators,
  onFilterChange,
  onClearAll,
}) => (
  <div className="p-4 rounded-xl mb-3" style={{ background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border)' }}>
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-end">
      <div>
        <label htmlFor="filter-status" className="block text-sm font-medium text-text-secondary">CRM Status</label>
        <select id="filter-status" value={activeFilters.status} onChange={e => onFilterChange('status', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All Statuses</option>
            {Object.values(CRMStatus).filter(s => s !== CRMStatus.WITHDRAWN).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
       <div>
        <label htmlFor="filter-sub-status" className="block text-sm font-medium text-text-secondary">Sub Status</label>
        <select id="filter-sub-status" value={activeFilters.subStatus} onChange={e => onFilterChange('subStatus', e.target.value)} disabled={availableSubStatuses.length === 0} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md disabled:bg-slate-800 disabled:cursor-not-allowed">
            <option value="all">All Sub-Statuses</option>
            {availableSubStatuses.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="filter-bank" className="block text-sm font-medium text-text-secondary">Bank</label>
        <select id="filter-bank" value={activeFilters.bank} onChange={e => onFilterChange('bank', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All Banks</option>
            {uniqueBanks.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="filter-product" className="block text-sm font-medium text-text-secondary">Product</label>
        <select id="filter-product" value={activeFilters.product} onChange={e => onFilterChange('product', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All Products</option>
            {uniqueProducts.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="filter-age" className="block text-sm font-medium text-text-secondary">Case Age</label>
        <select id="filter-age" value={activeFilters.age} onChange={e => onFilterChange('age', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">Any Time</option>
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
            <option value="90">Last 90 Days</option>
        </select>
      </div>
      <div className="lg:col-span-2 grid grid-cols-2 gap-2 items-end">
          <div>
              <label htmlFor="filter-lad-start" className="block text-sm font-medium text-text-secondary">LAD Start Date</label>
              <input id="filter-lad-start" type="date" value={activeFilters.ladStartDate} onChange={e => onFilterChange('ladStartDate', e.target.value)} className="mt-1 block w-full py-2 text-base sm:text-sm rounded-md"/>
          </div>
           <div>
              <label htmlFor="filter-lad-end" className="block text-sm font-medium text-text-secondary">LAD End Date</label>
              <input id="filter-lad-end" type="date" value={activeFilters.ladEndDate} onChange={e => onFilterChange('ladEndDate', e.target.value)} className="mt-1 block w-full py-2 text-base sm:text-sm rounded-md"/>
          </div>
      </div>
      {currentUserRole !== Role.OFFICER && coordinators && (
          <div>
            <label htmlFor="filter-coordinator" className="block text-sm font-medium text-text-secondary">Coordinator</label>
            <select
                id="filter-coordinator"
                value={activeFilters.coordinatorId}
                onChange={e => onFilterChange('coordinatorId', e.target.value)}
                className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md"
            >
                <option value="all">All Coordinators</option>
                {coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
      )}

      {/* DPD Range */}
      <div className="grid grid-cols-2 gap-2 items-end">
          <div>
              <label htmlFor="filter-dpd-min" className="block text-sm font-medium text-text-secondary">Min DPD</label>
              <input id="filter-dpd-min" type="number" min="0" placeholder="0" value={activeFilters.dpdMin} onChange={e => onFilterChange('dpdMin', e.target.value)} className="mt-1 block w-full py-2 text-base sm:text-sm rounded-md"/>
          </div>
          <div>
              <label htmlFor="filter-dpd-max" className="block text-sm font-medium text-text-secondary">Max DPD</label>
              <input id="filter-dpd-max" type="number" min="0" placeholder="999" value={activeFilters.dpdMax} onChange={e => onFilterChange('dpdMax', e.target.value)} className="mt-1 block w-full py-2 text-base sm:text-sm rounded-md"/>
          </div>
      </div>

      {/* Balance Range */}
      <div className="grid grid-cols-2 gap-2 items-end">
          <div>
              <label htmlFor="filter-balance-min" className="block text-sm font-medium text-text-secondary">Min Balance</label>
              <input id="filter-balance-min" type="number" min="0" placeholder="0" value={activeFilters.balanceMin} onChange={e => onFilterChange('balanceMin', e.target.value)} className="mt-1 block w-full py-2 text-base sm:text-sm rounded-md"/>
          </div>
          <div>
              <label htmlFor="filter-balance-max" className="block text-sm font-medium text-text-secondary">Max Balance</label>
              <input id="filter-balance-max" type="number" min="0" placeholder="Any" value={activeFilters.balanceMax} onChange={e => onFilterChange('balanceMax', e.target.value)} className="mt-1 block w-full py-2 text-base sm:text-sm rounded-md"/>
          </div>
      </div>

      {/* Contact Status */}
      <div>
        <label htmlFor="filter-contact-status" className="block text-sm font-medium text-text-secondary">Contact Status</label>
        <select id="filter-contact-status" value={activeFilters.contactStatus} onChange={e => onFilterChange('contactStatus', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All</option>
            <option value="Contact">Contact</option>
            <option value="Non Contact">Non Contact</option>
        </select>
      </div>

      {/* Work Status */}
      <div>
        <label htmlFor="filter-work-status" className="block text-sm font-medium text-text-secondary">Work Status</label>
        <select id="filter-work-status" value={activeFilters.workStatus} onChange={e => onFilterChange('workStatus', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All</option>
            <option value="Work">Work</option>
            <option value="Non Work">Non Work</option>
        </select>
      </div>

      {/* Tracing Status */}
      <div>
        <label htmlFor="filter-tracing-status" className="block text-sm font-medium text-text-secondary">Tracing Status</label>
        <select id="filter-tracing-status" value={activeFilters.tracingStatus} onChange={e => onFilterChange('tracingStatus', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All</option>
            {uniqueTracingStatuses.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      {/* Cyber */}
      <div>
        <label htmlFor="filter-cyber" className="block text-sm font-medium text-text-secondary">Cyber</label>
        <select id="filter-cyber" value={activeFilters.cyber} onChange={e => onFilterChange('cyber', e.target.value)} className="mt-1 block w-full pl-3 pr-10 py-2 text-base sm:text-sm rounded-md">
            <option value="all">All</option>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
        </select>
      </div>
    </div>

    {/* Reset button */}
    <div className="mt-4 flex justify-end">
      <button onClick={onClearAll} className="px-4 py-2 text-sm font-medium rounded-md border border-border text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors">
        Reset Filters
      </button>
    </div>
  </div>
);

// FIX: Changed to a named export to resolve module import error.
export const OfficerDashboard: React.FC<OfficerDashboardProps> = ({ cases, onSelectCase, currentUser, onAddCase, onImportCases, onBulkInactive, onReassign, filters, clearFilters, coordinators, onQuickLog }) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [casesPerPage, setCasesPerPage] = useState(50);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');

  const [selectedCaseIds, setSelectedCaseIds] = useState<string[]>([]);
  const [targetReassignOfficerId, setTargetReassignOfficerId] = useState('');

  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isBulkInactiveModalOpen, setIsBulkInactiveModalOpen] = useState(false);
  const [isConfirmReassignOpen, setIsConfirmReassignOpen] = useState(false);
  const [isConfirmInactiveOpen, setIsConfirmInactiveOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<OfficerTab>('all');

  const [activeFilters, setActiveFilters] = useState({
      status: 'all',
      subStatus: 'all',
      bank: 'all',
      product: 'all',
      age: 'all',
      ladStartDate: '',
      ladEndDate: '',
      coordinatorId: 'all',
      dpdMin: '',
      dpdMax: '',
      balanceMin: '',
      balanceMax: '',
      contactStatus: 'all',
      workStatus: 'all',
      tracingStatus: 'all',
      cyber: 'all',
  });

  const [sortConfig, setSortConfig] = useState<{ key: SortableKey; direction: 'ascending' | 'descending' }>({ key: 'lastActionDate', direction: 'descending' });

  const isManager = useMemo(() => currentUser.role === Role.MANAGER || currentUser.role === Role.ADMIN, [currentUser.role]);
  const isOfficer = useMemo(() => currentUser.role === Role.OFFICER, [currentUser.role]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 300);

    return () => {
      clearTimeout(handler);
    };
  }, [searchTerm]);


  useEffect(() => {
    if (filters?.globalSearch) {
      setSearchTerm(filters.globalSearch);
      clearFilters();
    }
  }, [filters]);

  const currentYearMonth = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }, []);

  const uniqueBanks = useMemo(() => [...new Set(cases.map(c => c.loan?.bank || '').filter(Boolean).sort())], [cases]);
  const uniqueProducts = useMemo(() => [...new Set(cases.map(c => c.loan?.product || '').filter(Boolean).sort())], [cases]);
  const uniqueTracingStatuses = useMemo(() => [...new Set(cases.map(c => c.tracingStatus || '').filter(Boolean).sort())], [cases]);
  const availableSubStatuses = useMemo(() => activeFilters.status !== 'all' ? STATUS_MAP[activeFilters.status as CRMStatus] || [] : [], [activeFilters.status]);

  const handleFilterChange = (filterName: string, value: string) => {
    setActiveFilters(prev => {
        const newFilters = { ...prev, [filterName]: value };
        if (filterName === 'status' && value === 'all') {
            newFilters.subStatus = 'all';
        }
        return newFilters;
    });
    setCurrentPage(1);
  }

  const handleClearAllFilters = () => {
      clearFilters();
      setActiveFilters({
          status: 'all',
          subStatus: 'all',
          bank: 'all',
          product: 'all',
          age: 'all',
          ladStartDate: '',
          ladEndDate: '',
          coordinatorId: 'all',
          dpdMin: '',
          dpdMax: '',
          balanceMin: '',
          balanceMax: '',
          contactStatus: 'all',
          workStatus: 'all',
          tracingStatus: 'all',
          cyber: 'all',
      });
      setSearchTerm('');
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (activeFilters.status !== 'all') count++;
    if (activeFilters.subStatus !== 'all') count++;
    if (activeFilters.bank !== 'all') count++;
    if (activeFilters.product !== 'all') count++;
    if (activeFilters.age !== 'all') count++;
    if (activeFilters.ladStartDate) count++;
    if (activeFilters.ladEndDate) count++;
    if (activeFilters.coordinatorId !== 'all') count++;
    if (activeFilters.dpdMin) count++;
    if (activeFilters.dpdMax) count++;
    if (activeFilters.balanceMin) count++;
    if (activeFilters.balanceMax) count++;
    if (activeFilters.contactStatus !== 'all') count++;
    if (activeFilters.workStatus !== 'all') count++;
    if (activeFilters.tracingStatus !== 'all') count++;
    if (activeFilters.cyber !== 'all') count++;
    return count;
  }, [activeFilters]);

  const requestSort = (key: SortableKey) => {
    let direction: 'ascending' | 'descending' = 'descending';
    if (sortConfig.key === key) {
        direction = sortConfig.direction === 'ascending' ? 'descending' : 'ascending';
    } else {
        switch(key) {
            case 'debtor.name':
            case 'loan.bank':
            case 'loan.product':
            case 'loan.accountNumber':
            case 'crmStatus':
            case 'officer.name':
                direction = 'ascending';
                break;
            case 'loan.currentBalance':
            case 'lastActionDate':
            case 'creationDate':
            default:
                direction = 'descending';
                break;
        }
    }
    setSortConfig({ key, direction });
  };


  const getNestedValue = (obj: any, path: string) => path.split('.').reduce((acc, part) => acc && acc[part], obj);

  const getDpd = (c: EnrichedCase): number => {
    const lpd = c.loan?.lpd ? new Date(c.loan.lpd) : null;
    return lpd ? Math.max(0, Math.floor((Date.now() - lpd.getTime()) / 86400000)) : 0;
  };

  const allCasesBase = useMemo(() => {
    let tempCases = cases;
    if (currentUser.role === Role.OFFICER) {
      tempCases = tempCases.filter(c => c.assignedOfficerId === currentUser.id && c.statusCode !== 'NEW' && c.statusCode !== 'RE-ASSIGN');
    } else {
      tempCases = tempCases.filter(c => c.statusCode !== 'NEW' && c.statusCode !== 'RE-ASSIGN' && c.statusCode !== 'UNASSIGNED');
    }
    tempCases = tempCases.filter(c => c.crmStatus !== CRMStatus.WITHDRAWN && c.crmStatus !== CRMStatus.CLOSED);
    return tempCases;
  }, [cases, currentUser]);

  const thisMonthCasesBase = useMemo(() => {
    return cases.filter(c => {
      if (isOfficer && c.assignedOfficerId !== currentUser.id) return false;
      return (c.creationDate || '').toString().startsWith(currentYearMonth);
    });
  }, [cases, currentUser, currentYearMonth, isOfficer]);

  const newAssignedCasesBase = useMemo(() => {
    if (!isOfficer) return [];
    return cases.filter(c =>
      c.assignedOfficerId === currentUser.id &&
      (c.statusCode === 'NEW' || c.statusCode === 'RE-ASSIGN')
    );
  }, [cases, currentUser, isOfficer]);

  const paidCasesBase = useMemo(() => {
    if (isOfficer) return cases.filter(c => c.assignedOfficerId === currentUser.id && c.crmStatus === CRMStatus.CLOSED);
    return cases.filter(c => c.crmStatus === CRMStatus.CLOSED);
  }, [cases, currentUser, isOfficer]);

  const duplicatesCasesBase = useMemo(() => {
    if (isOfficer) return cases.filter(c => c.isDuplicateFlagged && c.assignedOfficerId === currentUser.id);
    return cases.filter(c => c.isDuplicateFlagged);
  }, [cases, currentUser, isOfficer]);

  const tabBaseCases = useMemo(() => {
    if (activeTab === 'paid') return paidCasesBase;
    if (activeTab === 'duplicates') return duplicatesCasesBase;
    if (!isOfficer) return allCasesBase;
    switch (activeTab) {
      case 'thisMonth': return thisMonthCasesBase;
      case 'newAssigned': return newAssignedCasesBase;
      case 'all':
      default: return allCasesBase;
    }
  }, [activeTab, allCasesBase, thisMonthCasesBase, newAssignedCasesBase, paidCasesBase, duplicatesCasesBase, isOfficer]);

  const applyFilters = (inputCases: EnrichedCase[]): EnrichedCase[] => {
    let tempCases = [...inputCases];

    if (filters && Object.keys(filters).length > 0) {
      if (filters.crmStatus) {
        tempCases = tempCases.filter(c => c.crmStatus === filters.crmStatus);
      }
    }

    if (currentUser.role !== Role.OFFICER && activeFilters.coordinatorId !== 'all') {
      tempCases = tempCases.filter(c => c.assignedOfficerId === activeFilters.coordinatorId);
    }
    if (activeFilters.status !== 'all') {
      tempCases = tempCases.filter(c => c.crmStatus === activeFilters.status);
    }
    if (activeFilters.subStatus !== 'all') {
      tempCases = tempCases.filter(c => c.subStatus === activeFilters.subStatus);
    }
    if (activeFilters.bank !== 'all') {
      tempCases = tempCases.filter(c => c.loan?.bank === activeFilters.bank);
    }
    if (activeFilters.product !== 'all') {
      tempCases = tempCases.filter(c => c.loan?.product === activeFilters.product);
    }
    if (activeFilters.age !== 'all') {
      const days = parseInt(activeFilters.age, 10);
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);
      tempCases = tempCases.filter(c => new Date(c.creationDate) >= cutoff);
    }
    if (activeFilters.ladStartDate) {
      const startDate = new Date(activeFilters.ladStartDate + 'T00:00:00');
      tempCases = tempCases.filter(c => c.lastActionDate && new Date(c.lastActionDate) >= startDate);
    }
    if (activeFilters.ladEndDate) {
      const endDate = new Date(activeFilters.ladEndDate + 'T23:59:59');
      tempCases = tempCases.filter(c => c.lastActionDate && new Date(c.lastActionDate) <= endDate);
    }

    if (activeFilters.dpdMin) {
      const min = parseInt(activeFilters.dpdMin, 10);
      if (!isNaN(min)) {
        tempCases = tempCases.filter(c => getDpd(c) >= min);
      }
    }
    if (activeFilters.dpdMax) {
      const max = parseInt(activeFilters.dpdMax, 10);
      if (!isNaN(max)) {
        tempCases = tempCases.filter(c => getDpd(c) <= max);
      }
    }

    if (activeFilters.balanceMin) {
      const min = parseFloat(activeFilters.balanceMin);
      if (!isNaN(min)) {
        tempCases = tempCases.filter(c => (c.loan?.currentBalance ?? 0) >= min);
      }
    }
    if (activeFilters.balanceMax) {
      const max = parseFloat(activeFilters.balanceMax);
      if (!isNaN(max)) {
        tempCases = tempCases.filter(c => (c.loan?.currentBalance ?? 0) <= max);
      }
    }

    if (activeFilters.contactStatus !== 'all') {
      tempCases = tempCases.filter(c => c.contactStatus === activeFilters.contactStatus);
    }

    if (activeFilters.workStatus !== 'all') {
      tempCases = tempCases.filter(c => c.workStatus === activeFilters.workStatus);
    }

    if (activeFilters.tracingStatus !== 'all') {
      tempCases = tempCases.filter(c => c.tracingStatus === activeFilters.tracingStatus);
    }

    if (activeFilters.cyber !== 'all') {
      tempCases = tempCases.filter(c => c.cyber === activeFilters.cyber);
    }

    if (debouncedSearchTerm) {
      const lowercasedFilter = debouncedSearchTerm.toLowerCase();
      tempCases = tempCases.filter(c => {
        const searchIn = [
          c.debtor?.name, c.loan?.accountNumber, c.debtor?.passport,
          c.debtor?.eid, c.debtor?.cnic, c.loan?.cif,
          c.debtor?.address, c.officer?.name,
          c.crmStatus, c.subStatus,
          ...(c.debtor?.phones || []), ...(c.debtor?.emails || []),
          c.history[0]?.notes, c.id,
        ].filter(Boolean).join(' ').toLowerCase();
        return searchIn.includes(lowercasedFilter);
      });
    }

    return tempCases;
  };

  const filteredCases = useMemo(() => {
    let tempCases = applyFilters(tabBaseCases);

    if (sortConfig !== null) {
      tempCases.sort((a, b) => {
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

    return tempCases;
  }, [tabBaseCases, debouncedSearchTerm, activeFilters, currentUser, filters, sortConfig, currentYearMonth]);

  const allCasesCount = useMemo(() => applyFilters(allCasesBase).length, [allCasesBase, debouncedSearchTerm, activeFilters, filters, currentUser]);
  const thisMonthCount = useMemo(() => applyFilters(thisMonthCasesBase).length, [thisMonthCasesBase, debouncedSearchTerm, activeFilters, filters, currentUser]);
  const newAssignedCount = useMemo(() => applyFilters(newAssignedCasesBase).length, [newAssignedCasesBase, debouncedSearchTerm, activeFilters, filters, currentUser]);
  const paidCount = useMemo(() => applyFilters(paidCasesBase).length, [paidCasesBase, debouncedSearchTerm, activeFilters, filters, currentUser]);
  const duplicatesCount = useMemo(() => duplicatesCasesBase.length, [duplicatesCasesBase]);

  const paginatedCases = useMemo(() => {
    const startIndex = (currentPage - 1) * casesPerPage;
    return filteredCases.slice(startIndex, startIndex + casesPerPage);
  }, [filteredCases, currentPage, casesPerPage]);

  const totalPages = Math.ceil(filteredCases.length / casesPerPage);

  const handleExport = () => {
    const headers = {
        'debtor.name': 'Debtor',
        'debtor.passport': 'Passport',
        'loan.accountNumber': 'Account',
        'loan.bank': 'Bank',
        'loan.product': 'Product',
        'loan.currentBalance': 'O/S Balance',
        'loan.currency': 'Currency',
        'crmStatus': 'CRM Status',
        'subStatus': 'Sub Status',
        'officer.name': 'Coordinator',
        'lastActionDate': 'Last Action Date',
        'history.0.notes': 'Last Note'
    };
    exportToCsv(`all_cases_export_${new Date().toISOString().split('T')[0]}`, filteredCases, headers);
  };

  const handleBulkImport = (file: File) => {
        const reader = new FileReader();
        reader.onload = (event) => {
            const text = event.target?.result;
            if (typeof text === 'string') {
                const caseIds = text.split('\n').map(id => id.trim()).filter(Boolean);
                onBulkInactive(caseIds);
            }
        };
        reader.readAsText(file);
        setIsBulkInactiveModalOpen(false);
    };

    const handleToggleSelect = (caseId: string) => {
        setSelectedCaseIds(prev => {
            if (prev.includes(caseId)) {
                return prev.filter(id => id !== caseId);
            } else {
                return [...prev, caseId];
            }
        });
    };

    const handleSelectAllOnPage = (e: React.ChangeEvent<HTMLInputElement>) => {
        const pageCaseIds = paginatedCases.map(c => c.id);
        if (e.target.checked) {
            setSelectedCaseIds(prev => [...new Set([...prev, ...pageCaseIds])]);
        } else {
            setSelectedCaseIds(prev => prev.filter(id => !pageCaseIds.includes(id)));
        }
    };

    const areAllOnPageSelected = useMemo(() => {
        const pageCaseIds = paginatedCases.map(c => c.id);
        return pageCaseIds.length > 0 && pageCaseIds.every(id => selectedCaseIds.includes(id));
    }, [selectedCaseIds, paginatedCases]);

    const handleBulkReassign = () => {
        if (!targetReassignOfficerId) {
            alert('Please select a coordinator to assign cases to.');
            return;
        }
        setIsConfirmReassignOpen(true);
    }

    const confirmBulkReassign = () => {
        onReassign(selectedCaseIds, targetReassignOfficerId);
        setSelectedCaseIds([]);
        setTargetReassignOfficerId('');
        setIsConfirmReassignOpen(false);
    }

    const confirmBulkInactive = () => {
        onBulkInactive(selectedCaseIds);
        setSelectedCaseIds([]);
        setIsConfirmInactiveOpen(false);
    }

    const handleTabChange = (tab: OfficerTab) => {
      setActiveTab(tab);
      setCurrentPage(1);
      setSelectedCaseIds([]);
    };


  const contactCount = useMemo(() => filteredCases.filter(c => c.contactStatus === 'Contact').length, [filteredCases]);
  const workCount = useMemo(() => filteredCases.filter(c => c.workStatus === 'Work').length, [filteredCases]);
  const totalOsBalance = useMemo(() => filteredCases.reduce((sum, c) => sum + convertToAED(c.loan?.currentBalance || 0, c.loan?.currency || 'AED'), 0), [filteredCases]);

  // An officer's unfiltered worklist ("All Cases", no search/filters) takes its headline tiles from the
  // server's SQL aggregates; any filtered view keeps counting the rows on screen.
  const isUnfilteredOwnPortfolio = isOfficer && activeTab === 'all' && activeFilterCount === 0 && !debouncedSearchTerm && !filters?.crmStatus;
  const summary = usePortfolioSummary({}, { enabled: isOfficer });
  const serverTiles = isUnfilteredOwnPortfolio ? summary.data?.workable ?? null : null;
  const tilesPending = isUnfilteredOwnPortfolio && !serverTiles && summary.isLoading;
  const tilesEstimate = isUnfilteredOwnPortfolio && !serverTiles && !!summary.error;
  const tileTotal = serverTiles?.cases ?? filteredCases.length;
  const tileContact = serverTiles?.contacted ?? contactCount;
  const tileWork = serverTiles?.worked ?? workCount;
  const tileOs = serverTiles?.outstanding.aed ?? totalOsBalance;

  const getSortIndicator = (key: SortableKey) => {
    if (sortConfig?.key !== key) return <span className="ml-1 opacity-20">↕</span>;
    return <span className="ml-1" style={{ color: '#F28C28' }}>{sortConfig.direction === 'ascending' ? '▲' : '▼'}</span>;
  };

  // Fix 4: TH with scope="col" and aria-sort
  const TH = ({ children, sortKey, className = '' }: { children: React.ReactNode; sortKey?: SortableKey; className?: string }) => {
    const ariaSort = sortKey
      ? (sortConfig?.key === sortKey
          ? (sortConfig.direction === 'ascending' ? 'ascending' : 'descending')
          : 'none')
      : undefined;
    return (
      <th
        scope="col"
        aria-sort={ariaSort as React.AriaAttributes['aria-sort']}
        className={`px-4 py-3.5 text-left text-[10px] font-bold uppercase tracking-widest select-none sticky top-0 z-10 ${sortKey ? 'cursor-pointer hover:opacity-75' : ''} ${className}`}
        style={{ color: '#94A3B8', background: '#0A1628' }}
        onClick={sortKey ? () => requestSort(sortKey) : undefined}
      >
        {children}{sortKey && getSortIndicator(sortKey)}
      </th>
    );
  };

  return (
    <>
    <div className="h-full flex flex-col overflow-hidden">

      {/* ── DARK NAVY HEADER BANNER ── */}
      <div style={{ background: 'linear-gradient(135deg, #06111F 0%, #0D1F3C 60%, #1B2A4A 100%)', flexShrink: 0 }}>
        <div className="px-6 pt-5 pb-0">
          {/* Title row */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4">
            <div>
              <p className="text-[10px] font-black tracking-[0.25em] uppercase mb-1" style={{ color: '#F28C28' }}>Recovery Management</p>
              <h1 className="text-4xl font-black text-white leading-none tracking-tight">Cases</h1>
            </div>
            <div className="flex items-center gap-2 mt-3 sm:mt-0 flex-wrap">
              {(currentUser.role === Role.OFFICER || currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
                <button onClick={onAddCase}
                  className="px-4 py-2 text-sm font-bold rounded-xl text-white shadow-lg transition-all hover:brightness-110 active:scale-95"
                  style={{ background: 'linear-gradient(135deg, #F28C28, #E07820)' }}>
                  + Add Case
                </button>
              )}
              {currentUser.role === Role.ADMIN && (
                <button onClick={onImportCases}
                  className="px-4 py-2 text-sm font-semibold rounded-xl transition-all hover:bg-white/10"
                  style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.8)' }}>
                  Import
                </button>
              )}
              {(currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
                <button onClick={() => setIsBulkInactiveModalOpen(true)}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl transition-all hover:bg-red-500/10"
                  style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: '#FCA5A5' }}>
                  {ICONS.upload('w-4 h-4')} Bulk Off
                </button>
              )}
              <button onClick={handleExport}
                className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl transition-all hover:bg-white/10"
                style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.8)' }}>
                {ICONS.export('w-4 h-4')} Export
              </button>
            </div>
          </div>

          {/* ── KPI STAT CARDS ── */}
          <SummarySourceBadge isLoading={tilesPending} isEstimate={tilesEstimate} className="mb-1" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4" aria-busy={tilesPending || undefined} style={tilesPending ? { opacity: 0.55 } : undefined}>
            {/* Total Cases */}
            <div className="relative rounded-xl overflow-hidden" style={{ background: 'linear-gradient(135deg, rgba(27,42,74,0.9) 0%, rgba(13,31,60,0.9) 100%)', border: '1px solid rgba(255,255,255,0.12)' }}>
              <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: 'linear-gradient(90deg, #F28C28, #F5A855)' }} />
              <div className="p-4">
                <div className="text-[9px] font-black tracking-[0.2em] uppercase mb-2" style={{ color: '#94A3B8' }}>Total Cases</div>
                <div className="text-4xl font-black text-white leading-none tabular-nums">{tileTotal.toLocaleString()}</div>
                <div className="text-[9px] mt-1.5" style={{ color: '#94A3B8' }}>active portfolio</div>
              </div>
            </div>
            {/* Contact */}
            <div className="relative rounded-xl overflow-hidden" style={{ background: 'linear-gradient(135deg, rgba(16,185,129,0.12) 0%, rgba(5,150,105,0.08) 100%)', border: '1px solid rgba(16,185,129,0.25)' }}>
              <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: 'linear-gradient(90deg, #34D399, #10B981)' }} />
              <div className="p-4">
                <div className="text-[9px] font-black tracking-[0.2em] uppercase mb-2" style={{ color: '#6EE7B7' }}>Contact</div>
                <div className="text-4xl font-black leading-none tabular-nums" style={{ color: '#34D399' }}>{tileContact.toLocaleString()}</div>
                <div className="flex items-center gap-1.5 mt-1.5">
                  <div className="flex-1 h-1 rounded-full" style={{ background: 'rgba(52,211,153,0.15)' }}>
                    <div className="h-full rounded-full" style={{ background: '#34D399', width: `${tileTotal > 0 ? Math.round(tileContact / tileTotal * 100) : 0}%`, transition: 'width 0.6s ease' }} />
                  </div>
                  <span className="text-[9px] font-bold" style={{ color: 'rgba(52,211,153,0.7)' }}>{tileTotal > 0 ? Math.round(tileContact / tileTotal * 100) : 0}%</span>
                </div>
              </div>
            </div>
            {/* Work */}
            <div className="relative rounded-xl overflow-hidden" style={{ background: 'linear-gradient(135deg, rgba(59,130,246,0.12) 0%, rgba(37,99,235,0.08) 100%)', border: '1px solid rgba(59,130,246,0.25)' }}>
              <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: 'linear-gradient(90deg, #60A5FA, #3B82F6)' }} />
              <div className="p-4">
                <div className="text-[9px] font-black tracking-[0.2em] uppercase mb-2" style={{ color: '#93C5FD' }}>Work</div>
                <div className="text-4xl font-black leading-none tabular-nums" style={{ color: '#60A5FA' }}>{tileWork.toLocaleString()}</div>
                <div className="flex items-center gap-1.5 mt-1.5">
                  <div className="flex-1 h-1 rounded-full" style={{ background: 'rgba(96,165,250,0.15)' }}>
                    <div className="h-full rounded-full" style={{ background: '#60A5FA', width: `${tileTotal > 0 ? Math.round(tileWork / tileTotal * 100) : 0}%`, transition: 'width 0.6s ease' }} />
                  </div>
                  <span className="text-[9px] font-bold" style={{ color: 'rgba(96,165,250,0.7)' }}>{tileTotal > 0 ? Math.round(tileWork / tileTotal * 100) : 0}%</span>
                </div>
              </div>
            </div>
            {/* Total O/S */}
            <div className="relative rounded-xl overflow-hidden" style={{ background: 'linear-gradient(135deg, rgba(242,140,40,0.12) 0%, rgba(217,119,6,0.08) 100%)', border: '1px solid rgba(242,140,40,0.25)' }}>
              <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: 'linear-gradient(90deg, #FBBF24, #F59E0B)' }} />
              <div className="p-4">
                <div className="text-[9px] font-black tracking-[0.2em] uppercase mb-2" style={{ color: '#FCD34D' }}>Total O/S</div>
                <div className="text-xl font-black leading-tight tabular-nums" style={{ color: '#FBBF24' }}>{formatCurrency(tileOs, 'AED')}</div>
                <div className="text-[9px] mt-1.5" style={{ color: '#FCD34D' }}>outstanding balance</div>
              </div>
            </div>
          </div>

          {/* ── TABS ── */}
          <div className="flex items-end gap-0.5 overflow-x-auto">
            {([
              { key: 'all' as OfficerTab, label: 'All Cases', count: allCasesCount, activeColor: '#F28C28' },
              { key: 'thisMonth' as OfficerTab, label: 'This Month', count: thisMonthCount, activeColor: '#F28C28' },
              ...(isOfficer ? [{ key: 'newAssigned' as OfficerTab, label: 'New Assigned', count: newAssignedCount, activeColor: '#60A5FA' }] : []),
              { key: 'paid' as OfficerTab, label: 'Paid / Closed', count: paidCount, activeColor: '#34D399' },
              { key: 'duplicates' as OfficerTab, label: 'Duplicates', count: duplicatesCount, activeColor: '#F87171' },
            ]).map(tab => (
              <button
                key={tab.key}
                onClick={() => handleTabChange(tab.key)}
                className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold whitespace-nowrap rounded-t-xl transition-all"
                style={activeTab === tab.key
                  ? { background: 'var(--color-bg-secondary)', color: tab.activeColor, borderTop: `2px solid ${tab.activeColor}`, borderLeft: '1px solid rgba(255,255,255,0.08)', borderRight: '1px solid rgba(255,255,255,0.08)', marginBottom: '-1px' }
                  : { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.65)', border: '1px solid transparent', borderBottom: '2px solid transparent' }
                }
              >
                {tab.label}
                <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full"
                  style={activeTab === tab.key
                    ? { background: tab.activeColor, color: '#fff' }
                    : { background: 'rgba(255,255,255,0.10)', color: '#94A3B8' }
                  }
                >{tab.count}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── CONTENT PANEL ── */}
      <div className="flex-1 flex flex-col overflow-hidden" style={{ background: '#080F1D' }}>

        {/* Search + filter toolbar */}
        <div className="flex items-center gap-3 px-4 py-3 flex-shrink-0" style={{ background: '#080F1D', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="relative flex-1 min-w-0">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              {ICONS.search('h-4 w-4')}
            </div>
            <input
              type="text"
              aria-label="Search cases"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search name, account, passport, notes..."
              className="block w-full pl-9 pr-4 py-2 text-sm rounded-lg transition focus:outline-none"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)',
                color: '#E2E8F0',
              }}
              onFocus={e => {
                e.currentTarget.style.borderColor = '#F28C28';
                e.currentTarget.style.boxShadow = '0 0 0 3px rgba(242,140,40,0.12)';
              }}
              onBlur={e => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
                e.currentTarget.style.boxShadow = 'none';
              }}
            />
          </div>
          <button
            onClick={() => setIsFilterOpen(!isFilterOpen)}
            className="relative flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-all flex-shrink-0"
            style={{
              background: isFilterOpen ? 'rgba(242,140,40,0.12)' : 'rgba(255,255,255,0.04)',
              border: `1px solid ${isFilterOpen ? '#F28C28' : 'rgba(255,255,255,0.08)'}`,
              color: isFilterOpen ? '#F28C28' : '#94A3B8',
              boxShadow: isFilterOpen ? '0 0 0 3px rgba(242,140,40,0.12)' : 'none',
            }}
          >
            {ICONS.filter('w-4 h-4')} Filters
            {activeFilterCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 text-[9px] font-black rounded-full flex items-center justify-center text-white" style={{ background: '#F28C28' }}>
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {isFilterOpen && (
          <div className="px-4 pt-3 flex-shrink-0">
            <FilterPanel
              activeFilters={activeFilters}
              availableSubStatuses={availableSubStatuses}
              uniqueBanks={uniqueBanks}
              uniqueProducts={uniqueProducts}
              uniqueTracingStatuses={uniqueTracingStatuses}
              currentUserRole={currentUser.role}
              coordinators={coordinators}
              onFilterChange={handleFilterChange}
              onClearAll={handleClearAllFilters}
            />
          </div>
        )}

        {/* ── TABLE ── */}
        <div className="flex-1 overflow-auto">
          <table className="min-w-full border-separate border-spacing-0">
            <thead>
              <tr style={{ background: '#0A1628' }}>
                {/* Fix 5: Select-all checkbox aria-label */}
                <th scope="col" className="px-4 py-3.5 w-10 sticky top-0" style={{ background: '#0A1628' }}>
                  <input
                    type="checkbox"
                    className="rounded"
                    checked={areAllOnPageSelected}
                    onChange={handleSelectAllOnPage}
                    aria-label="Select all cases"
                  />
                </th>
                <TH sortKey="debtor.name">Debtor</TH>
                <TH sortKey="loan.accountNumber">Account</TH>
                <TH sortKey="loan.bank">Bank</TH>
                <TH sortKey="loan.currentBalance">O/S Balance</TH>
                <TH sortKey="crmStatus">Status</TH>
                <TH>Contact</TH>
                <TH>Work</TH>
                <TH>Phone</TH>
                {currentUser.role !== Role.OFFICER && <TH sortKey="officer.name">Officer</TH>}
                <TH>DPD</TH>
                <TH sortKey="lastActionDate">Last Activity</TH>
                <TH>Last Note</TH>
                {onQuickLog && currentUser.role === Role.OFFICER && <TH>Quick Log</TH>}
              </tr>
            </thead>
            <tbody>
              {paginatedCases.length > 0 ? paginatedCases.map((c, idx) => {
                const statusClasses = getStatusPillClasses(c.crmStatus);
                const isSelected = selectedCaseIds.includes(c.id);
                const initials = c.debtor.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
                const dpd = getDpd(c);
                const rowBg = isSelected ? 'rgba(242,140,40,0.07)' : idx % 2 === 0 ? 'rgba(13,31,60,0.6)' : 'rgba(6,17,31,0.8)';
                return (
                  <tr
                    key={c.id}
                    onClick={() => window.open(`${window.location.origin}${window.location.pathname}?caseId=${c.id}`, '_blank')}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectCase(c.id); } }}
                    tabIndex={0}
                    role="row"
                    aria-label={c.debtor?.name}
                    className="cursor-pointer transition-all duration-100 group"
                    style={{ background: rowBg, borderLeft: isSelected ? '3px solid #F28C28' : '3px solid transparent' }}
                    onMouseEnter={e => { if (!isSelected) { (e.currentTarget as HTMLElement).style.borderLeftColor = '#F28C28'; (e.currentTarget as HTMLElement).style.background = 'rgba(242,140,40,0.06)'; } }}
                    onMouseLeave={e => { if (!isSelected) { (e.currentTarget as HTMLElement).style.borderLeftColor = 'transparent'; (e.currentTarget as HTMLElement).style.background = rowBg; } }}
                  >
                    {/* Fix 5: per-row checkbox onChange instead of readOnly */}
                    <td className="px-4 py-3 w-10" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }} onClick={e => { e.stopPropagation(); handleToggleSelect(c.id); }}>
                      <input
                        type="checkbox"
                        className="rounded"
                        checked={isSelected}
                        onChange={() => handleToggleSelect(c.id)}
                        aria-label={`Select case ${c.debtor.name}`}
                      />
                    </td>
                    {/* Fix 3: debtor name as keyboard-reachable anchor */}
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 text-white text-[10px] font-black"
                          style={{ background: 'linear-gradient(135deg, #1B2A4A 0%, #2D4470 60%, rgba(242,140,40,0.35) 100%)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.06)' }}>
                          {initials}
                        </div>
                        <div>
                          <div className="text-sm font-semibold leading-tight" style={{ color: 'var(--color-text-primary)' }}>
                            <a
                              href={`${window.location.pathname}?caseId=${c.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'inherit', textDecoration: 'none' }}
                              onClick={e => e.stopPropagation()}
                            >
                              {c.debtor.name}
                            </a>
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.debtor.eid || c.debtor.cnic || '—'} · {getAge(c.debtor.dob)}y</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="font-mono text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>{c.loan.accountNumber}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.loan.cif || c.debtor.passport || '—'}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>{c.loan.bank}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.loan.product}{c.loan.bucket ? ` · ${c.loan.bucket}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="text-sm font-black" style={{ color: '#EF4444' }}>{formatCurrency(c.loan.currentBalance, c.loan.currency)}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Orig: {formatCurrency(c.loan.originalAmount, c.loan.currency)}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <span className={`px-2.5 py-1 text-xs font-bold rounded-full ${statusClasses}`}>{c.crmStatus}</span>
                      {c.subStatus && <div className="text-[10px] mt-0.5 truncate max-w-[80px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.subStatus}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <span className="inline-flex items-center px-2.5 py-1 text-xs font-bold rounded-full"
                        style={c.contactStatus === 'Contact'
                          ? { background: 'rgba(16,185,129,0.15)', color: '#34D399', border: '1px solid rgba(16,185,129,0.25)' }
                          : { background: 'rgba(239,68,68,0.12)', color: '#F87171', border: '1px solid rgba(239,68,68,0.22)' }
                        }
                      >
                        {c.contactStatus === 'Contact' ? 'Contact' : 'Non Contact'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <span className="inline-flex items-center px-2.5 py-1 text-xs font-bold rounded-full"
                        style={c.workStatus === 'Work'
                          ? { background: 'rgba(59,130,246,0.12)', color: '#60A5FA', border: '1px solid rgba(59,130,246,0.22)' }
                          : { background: 'rgba(107,114,128,0.10)', color: '#9CA3AF', border: '1px solid rgba(107,114,128,0.18)' }
                        }
                      >
                        {c.workStatus === 'Work' ? 'Work' : 'Non Work'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="font-mono text-[11px]" style={{ color: 'var(--color-text-primary)' }}>{c.debtor.phones?.[0] || '—'}</div>
                    </td>
                    {currentUser.role !== Role.OFFICER && (
                      <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                        <div className="text-[11px] font-medium" style={{ color: 'var(--color-text-primary)' }}>{c.officer.name}</div>
                        {c.officer.agentCode && <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.officer.agentCode}</div>}
                      </td>
                    )}
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <span className="text-sm font-bold"
                        style={{ color: dpd > 180 ? '#EF4444' : dpd > 90 ? '#F97316' : dpd > 30 ? '#EAB308' : 'var(--color-text-tertiary)' }}>
                        {dpd > 0 ? dpd : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="text-[11px]" style={{ color: 'var(--color-text-primary)' }}>{formatDate(c.lastActionDate)}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.history[0]?.type || '—'}</div>
                    </td>
                    <td className="px-4 py-3 max-w-[180px]" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <div className="text-[11px] truncate" style={{ color: 'var(--color-text-secondary)' }}>{c.history[0]?.notes || '—'}</div>
                    </td>
                    {onQuickLog && currentUser.role === Role.OFFICER && (
                      <td className="px-4 py-3 whitespace-nowrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }} onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          <button onClick={() => onQuickLog(c.id, CRMStatus.NCC, SubStatus.RNR, 'Non Contact', 'Non Work', 'Ring no response')}
                            className="px-1.5 py-0.5 text-[9px] font-bold rounded transition hover:brightness-110"
                            style={{ background: 'rgba(239,68,68,0.15)', color: '#F87171' }}>RNR</button>
                          <button onClick={() => onQuickLog(c.id, CRMStatus.NCC, SubStatus.NOT_CONTACTABLE, 'Non Contact', 'Non Work', 'Not contactable')}
                            className="px-1.5 py-0.5 text-[9px] font-bold rounded transition hover:brightness-110"
                            style={{ background: 'rgba(107,114,128,0.15)', color: '#9CA3AF' }}>NC</button>
                          <button onClick={() => onQuickLog(c.id, CRMStatus.NCC, SubStatus.VMAIL, 'Non Contact', 'Non Work', 'Left voicemail')}
                            className="px-1.5 py-0.5 text-[9px] font-bold rounded transition hover:brightness-110"
                            style={{ background: 'rgba(14,165,233,0.15)', color: '#38BDF8' }}>LVM</button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              }) : cases.length === 0 ? (
                <tr>
                  <td colSpan={isManager ? 13 : (onQuickLog ? 13 : 12)} className="p-8">
                    <EmptyState
                      icon={ICONS.search('w-16 h-16')}
                      title="No Cases Found"
                      description="There are no cases assigned yet."
                      action={<button onClick={handleClearAllFilters} className="px-4 py-2 text-sm font-bold rounded-xl text-white" style={{ background: '#1B2A4A' }}>Clear Filters</button>}
                    />
                  </td>
                </tr>
              ) : (
                <tr>
                  <td colSpan={isManager ? 13 : (onQuickLog ? 13 : 12)} className="p-0">
                    <div
                      style={{ background: 'rgba(13,31,60,0.6)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 16 }}
                      className="mx-4 my-6 p-12 text-center"
                    >
                      <div className="text-6xl mb-4">📋</div>
                      <p className="text-lg font-bold text-white mb-2">No cases match your filters</p>
                      <p className="text-sm" style={{ color: '#64748B' }}>Try adjusting your filters or clearing the search</p>
                      <button
                        onClick={handleClearAllFilters}
                        className="mt-4 px-5 py-2 text-sm font-bold rounded-xl text-white transition-all hover:brightness-110 active:scale-95"
                        style={{ background: 'linear-gradient(135deg, #F28C28, #E07820)' }}
                      >
                        Clear Filters
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ── PAGINATION ── */}
        <div className="flex items-center justify-between px-4 py-3 flex-shrink-0" style={{ borderTop: '1px solid rgba(255,255,255,0.05)', background: '#080F1D' }}>
          <div className="flex items-center gap-4">
            <span className="text-sm" style={{ color: '#94A3B8' }}>
              <strong style={{ color: '#FFFFFF' }}>{filteredCases.length > 0 ? (currentPage - 1) * casesPerPage + 1 : 0}</strong>
              {' – '}
              <strong style={{ color: '#FFFFFF' }}>{Math.min(currentPage * casesPerPage, filteredCases.length)}</strong>
              {' of '}
              <strong style={{ color: '#FFFFFF' }}>{filteredCases.length}</strong>
            </span>
            <div className="flex items-center gap-2">
              <label className="text-xs" style={{ color: '#64748B' }}>Per page:</label>
              <select value={casesPerPage} onChange={e => setCasesPerPage(Number(e.target.value))}
                className="text-xs rounded-lg px-2 py-1"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', color: '#E2E8F0' }}>
                <option value={50}>50</option>
                <option value={70}>70</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}
              className="px-3 py-1.5 text-sm font-semibold rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/5"
              style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', color: '#E2E8F0' }}>
              ← Prev
            </button>
            <span className="text-sm px-2" style={{ color: '#94A3B8' }}>{currentPage} / {totalPages}</span>
            <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0}
              className="px-3 py-1.5 text-sm font-semibold rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/5"
              style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', color: '#E2E8F0' }}>
              Next →
            </button>
          </div>
        </div>
      </div>
    </div>

    {/* ── BULK ACTION FLOATING BAR ── */}
    {selectedCaseIds.length > 0 && (
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 rounded-xl shadow-2xl z-50 flex items-center p-3 gap-3 animate-fade-in-up"
        style={{ background: '#0D1F3C', border: '1px solid #2D4470', backdropFilter: 'blur(12px)' }}>
        <span className="text-sm font-bold text-white px-1">{selectedCaseIds.length} selected</span>
        <div className="w-px h-7 bg-white/10" />
        {/* Fix 2: Wire up bulk quick-log buttons — call onQuickLog for each selected case */}
        <div className="flex items-center gap-1">
          {([
            { label: 'RNR', bg: '#EF4444', crm: CRMStatus.NCC, sub: SubStatus.RNR, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Ring no response' },
            { label: 'SO', bg: '#F28C28', crm: CRMStatus.NCC, sub: SubStatus.SWITCHED_OFF, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Phone switched off' },
            { label: 'NC', bg: '#6B7280', crm: CRMStatus.NCC, sub: SubStatus.NOT_CONTACTABLE, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Not contactable' },
            { label: 'LVM', bg: '#0EA5E9', crm: CRMStatus.NCC, sub: SubStatus.VMAIL, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Left voicemail' },
          ]).map(d => (
            <button key={d.label}
              onClick={() => {
                if (onQuickLog) {
                  selectedCaseIds.forEach(caseId => onQuickLog(caseId, d.crm, d.sub, d.contact, d.work, d.note));
                }
                setSelectedCaseIds([]);
              }}
              className="text-[10px] font-black px-2 py-1 rounded text-white transition hover:brightness-110"
              style={{ background: d.bg }}>
              {d.label}
            </button>
          ))}
        </div>
        {isManager && (
          <>
            <div className="w-px h-7 bg-white/10" />
            <div className="flex items-center gap-2">
              <select value={targetReassignOfficerId} onChange={e => setTargetReassignOfficerId(e.target.value)}
                className="text-xs rounded-lg py-1.5 pl-2 pr-6"
                style={{ background: 'rgba(255,255,255,0.10)', color: '#fff', border: '1px solid rgba(255,255,255,0.15)' }}>
                <option value="" disabled>Reassign to...</option>
                {coordinators?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button onClick={handleBulkReassign} disabled={!targetReassignOfficerId}
                className="text-xs font-bold px-3 py-1.5 rounded-lg text-white disabled:opacity-50 transition"
                style={{ background: '#F28C28' }}>
                Assign
              </button>
            </div>
          </>
        )}
        <button onClick={() => setIsConfirmInactiveOpen(true)}
          className="px-3 py-1.5 text-sm font-semibold rounded-lg transition"
          style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)', color: '#FCA5A5' }}>
          Inactive
        </button>
        <div className="w-px h-7 bg-white/10" />
        <button onClick={() => setSelectedCaseIds([])} className="p-1.5 rounded-lg transition hover:bg-white/10" style={{ color: 'rgba(255,255,255,0.5)' }}>
          {ICONS.close('w-4 h-4')}
        </button>
      </div>
    )}

    {isBulkInactiveModalOpen && (
      <ImportCasesModal
        isOpen={isBulkInactiveModalOpen}
        onClose={() => setIsBulkInactiveModalOpen(false)}
        onImport={handleBulkImport}
        title="Bulk Inactivate Cases"
        instructions="Upload a text or CSV file with one Case ID per line. All found cases will be marked as inactive."
        fileType=".csv, .txt"
      />
    )}
    <ConfirmationModal
      isOpen={isConfirmReassignOpen}
      onClose={() => setIsConfirmReassignOpen(false)}
      onConfirm={confirmBulkReassign}
      title="Confirm Reassignment"
      message={<p>Are you sure you want to reassign <strong>{selectedCaseIds.length}</strong> cases?</p>}
      confirmText="Yes, Reassign"
    />
    <ConfirmationModal
      isOpen={isConfirmInactiveOpen}
      onClose={() => setIsConfirmInactiveOpen(false)}
      onConfirm={confirmBulkInactive}
      title="Confirm Inactivation"
      message={<p>Are you sure you want to mark <strong>{selectedCaseIds.length}</strong> cases as inactive?</p>}
      confirmText="Yes, Mark as Inactive"
      confirmButtonClass="bg-danger hover:bg-red-700 text-white"
    />
    </>
  );
};
