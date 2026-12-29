import React, { useState, useMemo, useCallback } from 'react';
import { EnrichedCase, User, CRMStatus } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { TabBar } from '../shared/TabBar';
import { useFeedback } from '../../src/contexts/FeedbackContext';

interface CustomReportBuilderProps {
  cases: EnrichedCase[];
  coordinators: User[];
  currentUser: User;
}

type DataSource = 'cases' | 'officers' | 'banks' | 'payments' | 'ptps';
type GroupBy = 'none' | 'bank' | 'officer' | 'crmStatus' | 'product' | 'month';
type Aggregation = 'sum' | 'average' | 'count' | 'min' | 'max';

interface ColumnDef {
  key: string;
  label: string;
  numeric?: boolean;
  /** Amount in the loan's own currency. Counts and day figures are numeric but not money. */
  money?: boolean;
  accessor: (c: EnrichedCase) => string | number;
}

interface ReportFilters {
  dateFrom: string;
  dateTo: string;
  crmStatuses: CRMStatus[];
  banks: string[];
  officers: string[];
  balanceMin: string;
  balanceMax: string;
  dpdMin: string;
  dpdMax: string;
}

interface SavedReport {
  id: string;
  name: string;
  createdAt: string;
  lastRun: string;
  selectedColumns: string[];
  filters: ReportFilters;
  dataSources: DataSource[];
  groupBy: GroupBy;
  aggregation: Aggregation;
}

const STORAGE_KEY = 'rv_custom_reports';

const getDPD = (c: EnrichedCase): number => {
  if (!c.loan.lpd) return 0;
  const lpd = new Date(c.loan.lpd);
  const now = new Date();
  return Math.max(0, Math.floor((now.getTime() - lpd.getTime()) / 86400000));
};

const getPTPCount = (c: EnrichedCase): number =>
  c.history.filter(a => a.promisedAmount && a.promisedAmount > 0).length;

const getPTPAmount = (c: EnrichedCase): number =>
  c.history.filter(a => a.promisedAmount).reduce((s, a) => s + (a.promisedAmount || 0), 0);

const getBrokenPTPCount = (c: EnrichedCase): number => {
  return c.history.filter(a => {
    if (!a.promisedDate || !a.promisedAmount) return false;
    const promised = new Date(a.promisedDate);
    return promised < new Date() && c.crmStatus !== CRMStatus.CLOSED;
  }).length;
};

const getTotalPayments = (c: EnrichedCase): number =>
  c.history.filter(a => a.amountPaid).reduce((s, a) => s + (a.amountPaid || 0), 0);

const getPaymentCount = (c: EnrichedCase): number =>
  c.history.filter(a => a.amountPaid && a.amountPaid > 0).length;

const ALL_COLUMNS: ColumnDef[] = [
  { key: 'debtorName', label: 'Debtor name', accessor: c => c.debtor.name },
  { key: 'accountNumber', label: 'Account number', accessor: c => c.loan.accountNumber },
  { key: 'bank', label: 'Bank', accessor: c => c.loan.bank },
  { key: 'product', label: 'Product', accessor: c => c.loan.product },
  { key: 'subProduct', label: 'Sub product', accessor: c => c.loan.subProduct },
  { key: 'outstandingBalance', label: 'Outstanding balance', numeric: true, money: true, accessor: c => c.loan.currentBalance },
  { key: 'originalAmount', label: 'Original amount', numeric: true, money: true, accessor: c => c.loan.originalAmount },
  { key: 'currency', label: 'Currency', accessor: c => c.loan.currency },
  { key: 'crmStatus', label: 'CRM status', accessor: c => c.crmStatus },
  { key: 'subStatus', label: 'Sub status', accessor: c => c.subStatus },
  { key: 'contactStatus', label: 'Contact status', accessor: c => c.contactStatus },
  { key: 'workStatus', label: 'Work status', accessor: c => c.workStatus },
  { key: 'dpd', label: 'DPD', numeric: true, accessor: c => getDPD(c) },
  { key: 'lpd', label: 'LPD', accessor: c => c.loan.lpd || 'N/A' },
  { key: 'creationDate', label: 'Creation date', accessor: c => c.creationDate },
  { key: 'lastContactDate', label: 'Last contact date', accessor: c => c.lastContactDate || 'N/A' },
  { key: 'officerName', label: 'Officer name', accessor: c => c.officer.name },
  { key: 'agentCode', label: 'Agent code', accessor: c => c.officer.agentCode || 'N/A' },
  { key: 'totalPayments', label: 'Total payments', numeric: true, money: true, accessor: c => getTotalPayments(c) },
  { key: 'paymentCount', label: 'Payment count', numeric: true, accessor: c => getPaymentCount(c) },
  { key: 'ptpCount', label: 'PTP count', numeric: true, accessor: c => getPTPCount(c) },
  { key: 'ptpAmount', label: 'PTP amount', numeric: true, money: true, accessor: c => getPTPAmount(c) },
  { key: 'brokenPtpCount', label: 'Broken PTP count', numeric: true, accessor: c => getBrokenPTPCount(c) },
  { key: 'tracingStatus', label: 'Tracing status', accessor: c => c.tracingStatus || 'N/A' },
  { key: 'cyber', label: 'Cyber', accessor: c => c.cyber },
  { key: 'statusCode', label: 'Status code', accessor: c => c.statusCode || 'N/A' },
];

const TEMPLATES: { name: string; columns: string[]; filters?: Partial<ReportFilters> }[] = [
  {
    name: 'Officer payments and PTPs',
    columns: ['officerName', 'crmStatus', 'ptpCount', 'totalPayments', 'paymentCount'],
  },
  {
    name: 'Outstanding by bank',
    columns: ['bank', 'accountNumber', 'outstandingBalance', 'dpd', 'crmStatus'],
  },
  {
    name: 'PTP amounts by debtor',
    columns: ['debtorName', 'accountNumber', 'ptpAmount', 'ptpCount', 'crmStatus', 'officerName'],
  },
  {
    name: 'Balance and DPD by debtor',
    columns: ['debtorName', 'bank', 'outstandingBalance', 'dpd', 'crmStatus', 'officerName'],
  },
  {
    name: 'Last contact by debtor',
    columns: ['debtorName', 'bank', 'lastContactDate', 'crmStatus', 'officerName', 'dpd'],
  },
];

const ITEMS_PER_PAGE = 15;
const GROUP_PREVIEW_ROWS = 10;

type PanelId = 'config' | 'saved';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const TH_CLASS = 'whitespace-nowrap bg-[var(--color-bg-tertiary)] px-3 py-2 text-[12px] font-medium text-text-tertiary';
const SECTION_TITLE_CLASS = 'text-[13px] font-medium text-text-primary';
const FIELD_LABEL_CLASS = 'mb-1 block text-[12px] text-text-secondary';
const FIELD_CLASS = 'h-8 w-full min-w-0 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2 text-[13px] text-text-primary focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';
const CHIP_CLASS = 'rounded border px-2 py-1 text-[12px]';
const CHIP_ON_CLASS = 'border-[var(--color-primary)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary';
const CHIP_OFF_CLASS = 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary';
const ORDER_BUTTON_CLASS = 'text-[12px] text-text-secondary underline-offset-2 hover:text-text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:no-underline';
const PAGE_BUTTON_CLASS = 'h-8 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 text-[12px] text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-40';

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CustomReportBuilder: React.FC<CustomReportBuilderProps> = ({ cases, coordinators }) => {
  const { confirm, showToast } = useFeedback();
  // Only case records are reported on. The field stays in saved reports so older ones still load.
  const [dataSources, setDataSources] = useState<DataSource[]>(['cases']);
  const [selectedColumns, setSelectedColumns] = useState<string[]>(['debtorName', 'accountNumber', 'bank', 'outstandingBalance', 'crmStatus']);
  const [filters, setFilters] = useState<ReportFilters>({
    dateFrom: '', dateTo: '', crmStatuses: [], banks: [], officers: [],
    balanceMin: '', balanceMax: '', dpdMin: '', dpdMax: '',
  });
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [aggregation, setAggregation] = useState<Aggregation>('sum');
  const [sortColumn, setSortColumn] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);
  const [reportName, setReportName] = useState('');
  const [savedReports, setSavedReports] = useState<SavedReport[]>(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
  });
  const [activePanel, setActivePanel] = useState<PanelId>('config');

  const allBanks = useMemo(() => [...new Set(cases.map(c => c.loan.bank))].sort(), [cases]);
  const allStatuses = useMemo(() => Object.values(CRMStatus), []);

  const toggleColumn = (key: string) => {
    setSelectedColumns(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };

  const moveColumn = (index: number, direction: 'up' | 'down') => {
    setSelectedColumns(prev => {
      const arr = [...prev];
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= arr.length) return arr;
      [arr[index], arr[target]] = [arr[target], arr[index]];
      return arr;
    });
  };

  const toggleFilterStatus = (status: CRMStatus) => {
    setFilters(prev => ({
      ...prev,
      crmStatuses: prev.crmStatuses.includes(status)
        ? prev.crmStatuses.filter(s => s !== status)
        : [...prev.crmStatuses, status],
    }));
  };

  const toggleFilterBank = (bank: string) => {
    setFilters(prev => ({
      ...prev,
      banks: prev.banks.includes(bank) ? prev.banks.filter(b => b !== bank) : [...prev.banks, bank],
    }));
  };

  const toggleFilterOfficer = (id: string) => {
    setFilters(prev => ({
      ...prev,
      officers: prev.officers.includes(id) ? prev.officers.filter(o => o !== id) : [...prev.officers, id],
    }));
  };

  const filteredCases = useMemo(() => {
    let result = [...cases];
    if (filters.dateFrom) result = result.filter(c => c.creationDate >= filters.dateFrom);
    if (filters.dateTo) result = result.filter(c => c.creationDate <= filters.dateTo);
    if (filters.crmStatuses.length > 0) result = result.filter(c => filters.crmStatuses.includes(c.crmStatus));
    if (filters.banks.length > 0) result = result.filter(c => filters.banks.includes(c.loan.bank));
    if (filters.officers.length > 0) result = result.filter(c => filters.officers.includes(c.assignedOfficerId));
    if (filters.balanceMin) result = result.filter(c => c.loan.currentBalance >= Number(filters.balanceMin));
    if (filters.balanceMax) result = result.filter(c => c.loan.currentBalance <= Number(filters.balanceMax));
    if (filters.dpdMin) result = result.filter(c => getDPD(c) >= Number(filters.dpdMin));
    if (filters.dpdMax) result = result.filter(c => getDPD(c) <= Number(filters.dpdMax));
    return result;
  }, [cases, filters]);

  const columnDefs = useMemo(() =>
    selectedColumns.map(k => ALL_COLUMNS.find(c => c.key === k)!).filter(Boolean),
    [selectedColumns]
  );

  const sortedData = useMemo(() => {
    const data = [...filteredCases];
    if (!sortColumn) return data;
    const col = ALL_COLUMNS.find(c => c.key === sortColumn);
    if (!col) return data;
    data.sort((a, b) => {
      const va = col.accessor(a);
      const vb = col.accessor(b);
      if (typeof va === 'number' && typeof vb === 'number') return sortDir === 'asc' ? va - vb : vb - va;
      return sortDir === 'asc' ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
    });
    return data;
  }, [filteredCases, sortColumn, sortDir]);

  const groupedData = useMemo(() => {
    if (groupBy === 'none') return null;
    const groups: Record<string, EnrichedCase[]> = {};
    sortedData.forEach(c => {
      let key: string;
      switch (groupBy) {
        case 'bank': key = c.loan.bank; break;
        case 'officer': key = c.officer.name; break;
        case 'crmStatus': key = c.crmStatus; break;
        case 'product': key = c.loan.product; break;
        case 'month': key = c.creationDate ? c.creationDate.substring(0, 7) : 'Unknown'; break;
        default: key = 'All';
      }
      if (!groups[key]) groups[key] = [];
      groups[key].push(c);
    });
    return groups;
  }, [sortedData, groupBy]);

  const computeAgg = useCallback((items: EnrichedCase[], col: ColumnDef): string => {
    if (!col.numeric) return `${items.length} records`;
    // Group money totals are AED equivalent: each case's amount is converted from its loan currency first.
    const vals = items
      .map(i => (col.money ? convertToAED(Number(col.accessor(i)), i.loan?.currency || 'AED') : Number(col.accessor(i))))
      .filter(v => !isNaN(v));
    if (vals.length === 0) return 'N/A';
    const show = (n: number) => (col.money ? formatCurrency(n, 'AED') : Number(n.toFixed(1)).toLocaleString());
    switch (aggregation) {
      case 'sum': return show(vals.reduce((a, b) => a + b, 0));
      case 'average': return show(vals.reduce((a, b) => a + b, 0) / vals.length);
      case 'count': return String(vals.length);
      case 'min': return show(Math.min(...vals));
      case 'max': return show(Math.max(...vals));
      default: return 'N/A';
    }
  }, [aggregation]);

  const totalPages = Math.ceil(sortedData.length / ITEMS_PER_PAGE);
  const pagedData = sortedData.slice(page * ITEMS_PER_PAGE, (page + 1) * ITEMS_PER_PAGE);

  const handleSort = (key: string) => {
    if (sortColumn === key) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(key);
      setSortDir('asc');
    }
    setPage(0);
  };

  const saveReport = () => {
    if (!reportName.trim()) return;
    const report: SavedReport = {
      id: Date.now().toString(),
      name: reportName.trim(),
      createdAt: new Date().toISOString(),
      lastRun: new Date().toISOString(),
      selectedColumns, filters, dataSources, groupBy, aggregation,
    };
    const updated = [...savedReports, report];
    setSavedReports(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setReportName('');
    showToast(`Saved ${report.name} in this browser`);
  };

  const loadReport = (report: SavedReport) => {
    setSelectedColumns(report.selectedColumns);
    setFilters(report.filters);
    setDataSources(report.dataSources);
    setGroupBy(report.groupBy);
    setAggregation(report.aggregation);
    const updated = savedReports.map(r => r.id === report.id ? { ...r, lastRun: new Date().toISOString() } : r);
    setSavedReports(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setActivePanel('config');
    setPage(0);
  };

  const deleteReport = async (target: SavedReport) => {
    const isConfirmed = await confirm({
      title: `Delete ${target.name}?`,
      message: 'The saved report is removed from this browser. This cannot be undone.',
      confirmText: 'Delete',
      isDestructive: true,
    });
    if (!isConfirmed) return;
    const updated = savedReports.filter(r => r.id !== target.id);
    setSavedReports(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  };

  const loadTemplate = (template: typeof TEMPLATES[number]) => {
    setSelectedColumns(template.columns);
    if (template.filters) setFilters(prev => ({ ...prev, ...template.filters }));
    setPage(0);
  };

  const exportCSV = () => {
    const header = columnDefs.map(c => c.label).join(',');
    const rows = sortedData.map(row =>
      columnDefs.map(col => {
        const val = col.accessor(row);
        const str = String(val).replace(/"/g, '""');
        return str.includes(',') || str.includes('"') || str.includes('\n') ? `"${str}"` : str;
      }).join(',')
    );
    const csv = [header, ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `report_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Opens a print view. The colours are fixed because the printed page must not follow the app theme.
  const exportPrint = () => {
    const printWin = window.open('', '_blank');
    if (!printWin) {
      showToast('The browser blocked the print window. Allow pop-ups for this site and try again.', 'error');
      return;
    }
    const cellStyle = 'border:1px solid #999;padding:5px 6px;text-align:left;';
    const tableHTML = `
      <table style="border-collapse:collapse;width:100%;font-family:Arial,sans-serif;font-size:11px;">
        <thead><tr>
          ${columnDefs.map(c => `<th style="${cellStyle}">${escapeHtml(c.label)}</th>`).join('')}
        </tr></thead>
        <tbody>
          ${sortedData.map(row => `<tr>
            ${columnDefs.map(col => {
              const v = col.accessor(row);
              return `<td style="${cellStyle}">${escapeHtml(col.money ? formatCurrency(Number(v), row.loan.currency) : String(v))}</td>`;
            }).join('')}
          </tr>`).join('')}
        </tbody>
      </table>`;
    printWin.document.write(`<!DOCTYPE html><html><head><title>RecoVantage custom report</title></head><body>
      <h1 style="font-family:Arial,sans-serif;font-size:18px;">RecoVantage custom report</h1>
      <p style="font-family:Arial,sans-serif;font-size:12px;">Generated ${escapeHtml(new Date().toLocaleString())}. ${sortedData.length} records.</p>
      ${tableHTML}</body></html>`);
    printWin.document.close();
    printWin.print();
  };

  const hasMoneyColumn = columnDefs.some(col => col.money);

  const renderCell = (col: ColumnDef, row: EnrichedCase) => {
    const val = col.accessor(row);
    return col.money ? formatCurrency(Number(val), row.loan.currency) : String(val);
  };

  const sortMark = (key: string) => (sortColumn === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');
  const ariaSort = (key: string): 'ascending' | 'descending' | 'none' =>
    sortColumn === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';

  const renderHeaderRow = () => (
    <tr>
      {columnDefs.map(col => (
        <th
          key={col.key}
          scope="col"
          aria-sort={ariaSort(col.key)}
          className={`${TH_CLASS} ${col.numeric ? 'text-right' : 'text-left'}`}
        >
          <button type="button" onClick={() => handleSort(col.key)} className="font-medium hover:text-text-primary">
            {col.label}{sortMark(col.key)}
          </button>
        </th>
      ))}
    </tr>
  );

  const renderRow = (row: EnrichedCase) => (
    <tr key={row.id} className="hover:bg-[var(--color-bg-tertiary)]">
      {columnDefs.map(col => (
        <td
          key={col.key}
          className={`max-w-[220px] truncate whitespace-nowrap px-3 py-2 text-text-primary ${col.numeric ? 'text-right font-mono' : ''}`}
        >
          {renderCell(col, row)}
        </td>
      ))}
    </tr>
  );

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="Custom reports"
        meta={
          <>
            <span className="font-mono text-text-primary">{sortedData.length.toLocaleString()}</span> case records match
            <p className="mt-1 text-[12px] text-[var(--color-warning)]">
              Saved in this browser only. Not shared with your team and lost if browser data is cleared.
            </p>
          </>
        }
        actions={
          <>
            <HeaderButton onClick={exportPrint}>Print</HeaderButton>
            <HeaderButton onClick={exportCSV}>Export CSV</HeaderButton>
          </>
        }
      />

      <div className="flex flex-1 flex-col gap-4 py-5 lg:flex-row lg:items-start">
        {/* Configuration */}
        <aside className={`${PANEL_CLASS} lg:w-[320px] lg:shrink-0`}>
          <div className="border-b border-[var(--color-border)] px-4 pt-3">
            <TabBar<PanelId>
              label="Report builder panels"
              active={activePanel}
              onChange={setActivePanel}
              tabs={[
                { id: 'config', label: 'Configure' },
                { id: 'saved', label: 'Saved', count: savedReports.length },
              ]}
            />
          </div>

          {activePanel === 'config' ? (
            <div className="space-y-5 p-4">
              <section>
                <h2 className={SECTION_TITLE_CLASS}>Column sets</h2>
                <p className="mb-2 text-[12px] text-text-tertiary">Each one picks columns only. It does not filter the cases.</p>
                <div className="flex flex-col gap-1">
                  {TEMPLATES.map(t => (
                    <button key={t.name} type="button" onClick={() => loadTemplate(t)} className={`${CHIP_CLASS} ${CHIP_OFF_CLASS} text-left`}>
                      {t.name}
                    </button>
                  ))}
                </div>
              </section>

              <section>
                <h2 className={SECTION_TITLE_CLASS}>
                  Columns <span className="font-mono text-[12px] font-normal text-text-tertiary">{selectedColumns.length} selected</span>
                </h2>
                <div className="mt-2 max-h-[220px] space-y-0.5 overflow-y-auto">
                  {ALL_COLUMNS.map(col => (
                    <label key={col.key} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[13px] text-text-secondary hover:bg-[var(--color-bg-tertiary)]">
                      <input
                        type="checkbox"
                        checked={selectedColumns.includes(col.key)}
                        onChange={() => toggleColumn(col.key)}
                        className="h-3.5 w-3.5 accent-[var(--color-primary)]"
                      />
                      {col.label}
                    </label>
                  ))}
                </div>
              </section>

              {selectedColumns.length > 0 && (
                <section>
                  <h2 className={SECTION_TITLE_CLASS}>Column order</h2>
                  <ul className="mt-2 divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
                    {selectedColumns.map((key, idx) => {
                      const label = ALL_COLUMNS.find(c => c.key === key)?.label ?? key;
                      return (
                        <li key={key} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[13px] text-text-primary">
                          <span className="truncate">{label}</span>
                          <span className="flex shrink-0 gap-2">
                            <button type="button" onClick={() => moveColumn(idx, 'up')} disabled={idx === 0} aria-label={`Move ${label} up`} className={ORDER_BUTTON_CLASS}>Up</button>
                            <button type="button" onClick={() => moveColumn(idx, 'down')} disabled={idx === selectedColumns.length - 1} aria-label={`Move ${label} down`} className={ORDER_BUTTON_CLASS}>Down</button>
                            <button type="button" onClick={() => toggleColumn(key)} aria-label={`Remove ${label}`} className={ORDER_BUTTON_CLASS}>Remove</button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <section>
                <h2 className={SECTION_TITLE_CLASS}>Filters</h2>
                <div className="mt-2 space-y-3">
                  <div>
                    <span className={FIELD_LABEL_CLASS}>Case created between</span>
                    <div className="flex gap-2">
                      <input type="date" aria-label="Created from" value={filters.dateFrom} onChange={e => setFilters(p => ({ ...p, dateFrom: e.target.value }))} className={FIELD_CLASS} />
                      <input type="date" aria-label="Created to" value={filters.dateTo} onChange={e => setFilters(p => ({ ...p, dateTo: e.target.value }))} className={FIELD_CLASS} />
                    </div>
                  </div>
                  <div>
                    <span className={FIELD_LABEL_CLASS}>Balance range, in each loan's own currency</span>
                    <div className="flex gap-2">
                      <input type="number" aria-label="Minimum balance" placeholder="Min" value={filters.balanceMin} onChange={e => setFilters(p => ({ ...p, balanceMin: e.target.value }))} className={FIELD_CLASS} />
                      <input type="number" aria-label="Maximum balance" placeholder="Max" value={filters.balanceMax} onChange={e => setFilters(p => ({ ...p, balanceMax: e.target.value }))} className={FIELD_CLASS} />
                    </div>
                  </div>
                  <div>
                    <span className={FIELD_LABEL_CLASS}>DPD range</span>
                    <div className="flex gap-2">
                      <input type="number" aria-label="Minimum DPD" placeholder="Min" value={filters.dpdMin} onChange={e => setFilters(p => ({ ...p, dpdMin: e.target.value }))} className={FIELD_CLASS} />
                      <input type="number" aria-label="Maximum DPD" placeholder="Max" value={filters.dpdMax} onChange={e => setFilters(p => ({ ...p, dpdMax: e.target.value }))} className={FIELD_CLASS} />
                    </div>
                  </div>
                  <div>
                    <span className={FIELD_LABEL_CLASS}>CRM status</span>
                    <div className="flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
                      {allStatuses.map(s => (
                        <button key={s} type="button" aria-pressed={filters.crmStatuses.includes(s)} onClick={() => toggleFilterStatus(s)} className={`${CHIP_CLASS} ${filters.crmStatuses.includes(s) ? CHIP_ON_CLASS : CHIP_OFF_CLASS}`}>{s}</button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className={FIELD_LABEL_CLASS}>Bank</span>
                    <div className="flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
                      {allBanks.map(b => (
                        <button key={b} type="button" aria-pressed={filters.banks.includes(b)} onClick={() => toggleFilterBank(b)} className={`${CHIP_CLASS} ${filters.banks.includes(b) ? CHIP_ON_CLASS : CHIP_OFF_CLASS}`}>{b}</button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className={FIELD_LABEL_CLASS}>Officer</span>
                    <div className="flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
                      {coordinators.map(o => (
                        <button key={o.id} type="button" aria-pressed={filters.officers.includes(o.id)} onClick={() => toggleFilterOfficer(o.id)} className={`${CHIP_CLASS} ${filters.officers.includes(o.id) ? CHIP_ON_CLASS : CHIP_OFF_CLASS}`}>{o.name}</button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              <section className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className={FIELD_LABEL_CLASS}>Group by</span>
                  <select value={groupBy} onChange={e => { setGroupBy(e.target.value as GroupBy); setPage(0); }} className={FIELD_CLASS}>
                    <option value="none">None</option>
                    <option value="bank">Bank</option>
                    <option value="officer">Officer</option>
                    <option value="crmStatus">CRM status</option>
                    <option value="product">Product</option>
                    <option value="month">Month created</option>
                  </select>
                </label>
                <label className="block">
                  <span className={FIELD_LABEL_CLASS}>Group totals</span>
                  <select value={aggregation} onChange={e => setAggregation(e.target.value as Aggregation)} className={FIELD_CLASS}>
                    <option value="sum">Sum</option>
                    <option value="average">Average</option>
                    <option value="count">Count</option>
                    <option value="min">Min</option>
                    <option value="max">Max</option>
                  </select>
                </label>
              </section>
            </div>
          ) : (
            <div className="p-4">
              {savedReports.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-text-secondary">No saved reports.</p>
              ) : (
                <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
                  {savedReports.map(r => (
                    <li key={r.id} className="flex items-start justify-between gap-2 px-3 py-2.5">
                      <button type="button" onClick={() => loadReport(r)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] font-medium text-text-primary">{r.name}</span>
                        <span className="mt-0.5 block text-[12px] text-text-tertiary">
                          {r.selectedColumns.length} columns, created {new Date(r.createdAt).toLocaleDateString()}
                        </span>
                        <span className="block text-[12px] text-text-tertiary">Last opened {new Date(r.lastRun).toLocaleString()}</span>
                      </button>
                      <button type="button" onClick={() => deleteReport(r)} className={ORDER_BUTTON_CLASS}>Delete</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </aside>

        {/* Preview */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Report name"
              value={reportName}
              onChange={e => setReportName(e.target.value)}
              placeholder="Report name"
              className={`${FIELD_CLASS} max-w-[240px]`}
            />
            <HeaderButton primary onClick={saveReport} disabled={!reportName.trim()}>Save report</HeaderButton>
          </div>

          <div className={`${PANEL_CLASS} overflow-x-auto`}>
            {selectedColumns.length === 0 ? (
              <p className="px-4 py-10 text-center text-[13px] text-text-secondary">Select at least one column to see the report.</p>
            ) : groupBy !== 'none' && groupedData ? (
              sortedData.length === 0 ? (
                <p className="px-4 py-10 text-center text-[13px] text-text-secondary">No cases match the current filters.</p>
              ) : (
                <div className="divide-y divide-[var(--color-border-strong)]">
                  {hasMoneyColumn && aggregation !== 'count' && (
                    <p className="px-3 py-2 text-[12px] text-text-tertiary">
                      Group money totals are AED equivalent, converted from each loan's currency at the app's fixed rates.
                    </p>
                  )}
                  {Object.entries(groupedData).map(([groupKey, items]) => (
                    <div key={groupKey}>
                      <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                        <span className="text-[13px] font-medium text-text-primary">{groupKey}</span>
                        <span className="font-mono text-[12px] text-text-tertiary">{items.length} cases</span>
                      </div>
                      <table className="w-full text-[13px]">
                        <thead>{renderHeaderRow()}</thead>
                        <tbody className="divide-y divide-[var(--color-border)]">
                          {items.slice(0, GROUP_PREVIEW_ROWS).map(renderRow)}
                          {items.length > GROUP_PREVIEW_ROWS && (
                            <tr>
                              <td colSpan={columnDefs.length} className="px-3 py-2 text-[12px] text-text-tertiary">
                                {items.length - GROUP_PREVIEW_ROWS} more rows not shown here. The CSV export has every row.
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)]">
                            {columnDefs.map(col => (
                              <td key={col.key} className={`whitespace-nowrap px-3 py-2 text-[12px] text-text-primary ${col.numeric ? 'text-right font-mono' : 'text-text-tertiary'}`}>
                                {computeAgg(items, col)}
                              </td>
                            ))}
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <>
                <table className="w-full text-[13px]">
                  <thead>{renderHeaderRow()}</thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {pagedData.map(renderRow)}
                    {pagedData.length === 0 && (
                      <tr>
                        <td colSpan={columnDefs.length} className="px-4 py-10 text-center text-text-secondary">No cases match the current filters.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 border-t border-[var(--color-border)] px-3 py-2.5">
                    <button type="button" onClick={() => setPage(0)} disabled={page === 0} className={PAGE_BUTTON_CLASS}>First</button>
                    <button type="button" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} className={PAGE_BUTTON_CLASS}>Previous</button>
                    <span className="px-1 font-mono text-[12px] text-text-secondary">Page {page + 1} of {totalPages}</span>
                    <button type="button" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1} className={PAGE_BUTTON_CLASS}>Next</button>
                    <button type="button" onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1} className={PAGE_BUTTON_CLASS}>Last</button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CustomReportBuilder;
