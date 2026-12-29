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
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { TabBar, type TabItem } from '../shared/TabBar';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { useFeedback } from '../../src/contexts/FeedbackContext';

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
  <div className="mb-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-4">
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
  const { showToast } = useFeedback();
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
            showToast('Select a coordinator to assign the cases to.', 'error');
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

  const contactShare = tileTotal > 0 ? `${Math.round(tileContact / tileTotal * 100)}% of cases` : undefined;
  const workShare = tileTotal > 0 ? `${Math.round(tileWork / tileTotal * 100)}% of cases` : undefined;

  const tabs: TabItem<OfficerTab>[] = [
    { id: 'all', label: 'All cases', count: allCasesCount },
    { id: 'thisMonth', label: 'This month', count: thisMonthCount },
    ...(isOfficer ? [{ id: 'newAssigned' as const, label: 'New assigned', count: newAssignedCount }] : []),
    { id: 'paid', label: 'Paid / closed', count: paidCount },
    { id: 'duplicates', label: 'Duplicates', count: duplicatesCount, isAlert: true },
  ];

  const getSortIndicator = (key: SortableKey) => {
    if (sortConfig?.key !== key) return <span className="ml-1 opacity-20">↕</span>;
    return <span className="ml-1 text-[var(--color-accent)]">{sortConfig.direction === 'ascending' ? '▲' : '▼'}</span>;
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
        className={`sticky top-0 z-10 select-none border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-4 py-2.5 text-left text-xs font-medium text-text-secondary ${sortKey ? 'cursor-pointer hover:text-text-primary' : ''} ${className}`}
        onClick={sortKey ? () => requestSort(sortKey) : undefined}
      >
        {children}{sortKey && getSortIndicator(sortKey)}
      </th>
    );
  };

  return (
    <>
    <div className="flex h-full flex-col">
      <PageHeader
        eyebrow="Recovery"
        title="Cases"
        meta={<SummarySourceBadge isLoading={tilesPending} isEstimate={tilesEstimate} />}
        actions={
          <>
            <HeaderButton onClick={handleExport}>{ICONS.export('w-4 h-4')} Export</HeaderButton>
            {(currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
              <HeaderButton onClick={() => setIsBulkInactiveModalOpen(true)}>{ICONS.upload('w-4 h-4')} Bulk inactivate</HeaderButton>
            )}
            {currentUser.role === Role.ADMIN && (
              <HeaderButton onClick={onImportCases}>Import</HeaderButton>
            )}
            {(currentUser.role === Role.OFFICER || currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
              <HeaderButton primary onClick={onAddCase}>Add case</HeaderButton>
            )}
          </>
        }
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-4`}>
          <KpiCell label="Total cases" value={tileTotal.toLocaleString()} sub="active portfolio" pending={tilesPending} />
          <KpiCell label="Contact" value={tileContact.toLocaleString()} sub={contactShare} pending={tilesPending} />
          <KpiCell label="Work" value={tileWork.toLocaleString()} sub={workShare} pending={tilesPending} />
          <KpiCell label="Outstanding" value={formatCurrency(tileOs, 'AED')} pending={tilesPending} />
        </div>
        <TabBar<OfficerTab> label="Case lists" tabs={tabs} active={activeTab} onChange={handleTabChange} />
      </PageHeader>

      {/* ── CONTENT PANEL ── */}
      <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">

        {/* Search + filter toolbar */}
        <div className="flex flex-shrink-0 items-center gap-2 border-b border-[var(--color-border)] px-3 py-2.5">
          <div className="relative min-w-0 flex-1">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-text-tertiary">
              {ICONS.search('h-4 w-4')}
            </div>
            <input
              type="text"
              aria-label="Search cases"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search name, account, passport, notes..."
              className="block h-9 w-full rounded-md pl-9 pr-2.5 text-[13px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setIsFilterOpen(!isFilterOpen)}
            aria-expanded={isFilterOpen}
            className={`inline-flex h-9 flex-shrink-0 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium text-text-primary ${
              isFilterOpen
                ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] hover:bg-[var(--color-bg-tertiary)]'
            }`}
          >
            {ICONS.filter('w-4 h-4')} Filters
            {activeFilterCount > 0 && (
              <span className="rounded-sm bg-[var(--color-bg-tertiary)] px-1 font-mono text-[11px] text-text-secondary">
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
              <tr>
                {/* Fix 5: Select-all checkbox aria-label */}
                <th scope="col" className="sticky top-0 z-10 w-10 border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-4 py-2.5">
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
              {paginatedCases.length > 0 ? paginatedCases.map(c => {
                const statusClasses = getStatusPillClasses(c.crmStatus);
                const isSelected = selectedCaseIds.includes(c.id);
                const initials = c.debtor.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
                const dpd = getDpd(c);
                return (
                  <tr
                    key={c.id}
                    onClick={() => window.open(`${window.location.origin}${window.location.pathname}?caseId=${c.id}`, '_blank')}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectCase(c.id); } }}
                    tabIndex={0}
                    role="row"
                    aria-label={c.debtor?.name}
                    className={`cursor-pointer ${isSelected ? 'bg-[var(--color-accent-glow)]' : 'hover:bg-[var(--color-bg-tertiary)]'}`}
                  >
                    {/* Fix 5: per-row checkbox onChange instead of readOnly */}
                    <td className="px-4 py-3 w-10 border-b border-[var(--color-border)]" onClick={e => { e.stopPropagation(); handleToggleSelect(c.id); }}>
                      <input
                        type="checkbox"
                        className="rounded"
                        checked={isSelected}
                        onChange={() => handleToggleSelect(c.id)}
                        aria-label={`Select case ${c.debtor.name}`}
                      />
                    </td>
                    {/* Fix 3: debtor name as keyboard-reachable anchor */}
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-[var(--color-bg-tertiary)] text-[11px] font-medium text-text-secondary">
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
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <div className="font-mono text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>{c.loan.accountNumber}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.loan.cif || c.debtor.passport || '—'}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <div className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>{c.loan.bank}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.loan.product}{c.loan.bucket ? ` · ${c.loan.bucket}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <div className="font-mono text-[13px] font-medium text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Orig: {formatCurrency(c.loan.originalAmount, c.loan.currency)}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <span className={`px-2.5 py-1 text-xs font-bold rounded-full ${statusClasses}`}>{c.crmStatus}</span>
                      {c.subStatus && <div className="text-[10px] mt-0.5 truncate max-w-[80px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.subStatus}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <span className={`inline-flex items-center rounded-sm px-1.5 py-0.5 text-[11px] font-medium ${
                        c.contactStatus === 'Contact'
                          ? 'bg-[var(--color-success-light)] text-[var(--color-success)]'
                          : 'bg-[var(--color-danger-light)] text-[var(--color-danger)]'
                      }`}>
                        {c.contactStatus === 'Contact' ? 'Contact' : 'Non Contact'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <span className={`inline-flex items-center rounded-sm px-1.5 py-0.5 text-[11px] font-medium ${
                        c.workStatus === 'Work'
                          ? 'bg-[var(--color-info-light)] text-[var(--color-info)]'
                          : 'bg-[var(--color-bg-tertiary)] text-text-secondary'
                      }`}>
                        {c.workStatus === 'Work' ? 'Work' : 'Non Work'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <div className="font-mono text-[11px]" style={{ color: 'var(--color-text-primary)' }}>{c.debtor.phones?.[0] || '—'}</div>
                    </td>
                    {currentUser.role !== Role.OFFICER && (
                      <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                        <div className="text-[11px] font-medium" style={{ color: 'var(--color-text-primary)' }}>{c.officer.name}</div>
                        {c.officer.agentCode && <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.officer.agentCode}</div>}
                      </td>
                    )}
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <span className={`font-mono text-[13px] font-medium ${dpd > 180 ? 'text-[var(--color-danger)]' : dpd > 90 ? 'text-[var(--color-warning)]' : dpd > 30 ? 'text-text-primary' : 'text-text-tertiary'}`}>
                        {dpd > 0 ? dpd : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]">
                      <div className="text-[11px]" style={{ color: 'var(--color-text-primary)' }}>{formatDate(c.lastActionDate)}</div>
                      <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{c.history[0]?.type || '—'}</div>
                    </td>
                    <td className="px-4 py-3 max-w-[180px] border-b border-[var(--color-border)]">
                      <div className="text-[11px] truncate" style={{ color: 'var(--color-text-secondary)' }}>{c.history[0]?.notes || '—'}</div>
                    </td>
                    {onQuickLog && currentUser.role === Role.OFFICER && (
                      <td className="px-4 py-3 whitespace-nowrap border-b border-[var(--color-border)]" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          <button onClick={() => onQuickLog(c.id, CRMStatus.NCC, SubStatus.RNR, 'Non Contact', 'Non Work', 'Ring no response')}
                            className="rounded-sm border border-[var(--color-border-strong)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">RNR</button>
                          <button onClick={() => onQuickLog(c.id, CRMStatus.NCC, SubStatus.NOT_CONTACTABLE, 'Non Contact', 'Non Work', 'Not contactable')}
                            className="rounded-sm border border-[var(--color-border-strong)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">NC</button>
                          <button onClick={() => onQuickLog(c.id, CRMStatus.NCC, SubStatus.VMAIL, 'Non Contact', 'Non Work', 'Left voicemail')}
                            className="rounded-sm border border-[var(--color-border-strong)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">LVM</button>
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
                      title="No cases found"
                      description="There are no cases assigned yet."
                      action={<HeaderButton onClick={handleClearAllFilters}>Clear filters</HeaderButton>}
                    />
                  </td>
                </tr>
              ) : (
                <tr>
                  <td colSpan={isManager ? 13 : (onQuickLog ? 13 : 12)} className="p-0">
                    <div className="px-4 py-12 text-center">
                      <p className="text-[15px] font-medium text-text-primary">No cases match these filters</p>
                      <p className="mt-1 text-[13px] text-text-secondary">Change the filters or clear the search.</p>
                      <HeaderButton className="mt-4" onClick={handleClearAllFilters}>Clear filters</HeaderButton>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ── PAGINATION ── */}
        <div className="flex flex-shrink-0 items-center justify-between border-t border-[var(--color-border)] px-3 py-2.5">
          <div className="flex items-center gap-4">
            <span className="font-mono text-[12px] text-text-secondary">
              {filteredCases.length > 0 ? (currentPage - 1) * casesPerPage + 1 : 0}
              {' – '}
              {Math.min(currentPage * casesPerPage, filteredCases.length)}
              {' of '}
              <span className="text-text-primary">{filteredCases.length}</span>
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="cases-per-page" className="text-[12px] text-text-tertiary">Per page</label>
              <select id="cases-per-page" value={casesPerPage} onChange={e => setCasesPerPage(Number(e.target.value))}
                className="h-8 rounded-md px-2 text-[12px]">
                <option value={50}>50</option>
                <option value={70}>70</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
          <div className={`items-center gap-2 ${totalPages > 1 ? 'flex' : 'hidden'}`}>
            <HeaderButton className="!h-8" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>
              ← Prev
            </HeaderButton>
            <span className="px-1 font-mono text-[12px] text-text-secondary">{currentPage} / {totalPages}</span>
            <HeaderButton className="!h-8" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0}>
              Next →
            </HeaderButton>
          </div>
        </div>
      </div>
    </div>

    {/* ── BULK ACTION FLOATING BAR ── */}
    {selectedCaseIds.length > 0 && (
      <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] p-2.5 shadow-floating animate-fade-in-up">
        <span className="px-1 text-[13px] font-medium text-text-primary"><span className="font-mono">{selectedCaseIds.length}</span> selected</span>
        <div className="h-6 w-px bg-[var(--color-border)]" />
        {/* Fix 2: Wire up bulk quick-log buttons — call onQuickLog for each selected case */}
        <div className="flex items-center gap-1">
          {([
            { label: 'RNR', crm: CRMStatus.NCC, sub: SubStatus.RNR, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Ring no response' },
            { label: 'SO', crm: CRMStatus.NCC, sub: SubStatus.SWITCHED_OFF, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Phone switched off' },
            { label: 'NC', crm: CRMStatus.NCC, sub: SubStatus.NOT_CONTACTABLE, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Not contactable' },
            { label: 'LVM', crm: CRMStatus.NCC, sub: SubStatus.VMAIL, contact: 'Non Contact' as const, work: 'Non Work' as const, note: 'Left voicemail' },
          ]).map(d => (
            <button key={d.label} type="button" title={d.note}
              onClick={() => {
                if (onQuickLog) {
                  selectedCaseIds.forEach(caseId => onQuickLog(caseId, d.crm, d.sub, d.contact, d.work, d.note));
                }
                setSelectedCaseIds([]);
              }}
              className="rounded-sm border border-[var(--color-border-strong)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">
              {d.label}
            </button>
          ))}
        </div>
        {isManager && (
          <>
            <div className="h-6 w-px bg-[var(--color-border)]" />
            <div className="flex items-center gap-2">
              <select value={targetReassignOfficerId} onChange={e => setTargetReassignOfficerId(e.target.value)}
                aria-label="Reassign selected cases to"
                className="h-8 rounded-md px-2 text-[12px]">
                <option value="" disabled>Reassign to...</option>
                {coordinators?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <HeaderButton primary className="!h-8" onClick={handleBulkReassign} disabled={!targetReassignOfficerId}>
                Assign
              </HeaderButton>
            </div>
          </>
        )}
        <button type="button" onClick={() => setIsConfirmInactiveOpen(true)}
          className="inline-flex h-8 items-center rounded-md border border-[var(--color-danger)] px-3 text-[13px] font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-light)]">
          Inactive
        </button>
        <div className="h-6 w-px bg-[var(--color-border)]" />
        <button type="button" aria-label="Clear selection" onClick={() => setSelectedCaseIds([])} className="rounded-md p-1.5 text-text-tertiary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">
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
