import React, { useState, useEffect, useMemo } from 'react';
import { EnrichedCase, User } from '../../types';
import { HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

interface HardshipAssessmentProps {
  caseData: EnrichedCase;
  currentUser: User;
}

interface IncomeFields {
  salary: number;
  otherIncome: number;
}

interface ExpenseFields {
  rent: number;
  food: number;
  transport: number;
  utilities: number;
  education: number;
  medical: number;
  otherDebts: number;
}

type EmploymentStatus = 'Employed' | 'Self-Employed' | 'Unemployed' | 'Retired';

interface HardshipData {
  income: IncomeFields;
  expenses: ExpenseFields;
  dependents: number;
  employmentStatus: EmploymentStatus;
  employerName: string;
  selectedTenure: number;
  assessedBy: string;
  assessedAt: string;
}

const TENURE_OPTIONS = [12, 24, 36, 48];

const STORAGE_KEY = (caseId: string) => `rv_hardship_${caseId}`;

const fieldLabel = (key: string): string => {
  const map: Record<string, string> = {
    salary: 'Salary', otherIncome: 'Other income',
    rent: 'Rent / housing', food: 'Food / groceries', transport: 'Transport',
    utilities: 'Utilities', education: 'Education',
    medical: 'Medical / insurance', otherDebts: 'Other debt obligations',
  };
  return map[key] || key;
};

const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const PANEL = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4';
const SECTION_TITLE = 'mb-3 border-b border-[var(--color-border)] pb-2 text-[13px] font-semibold text-text-primary';
const LABEL = 'mb-1 block text-[12px] text-text-tertiary';

const HardshipAssessment: React.FC<HardshipAssessmentProps> = ({ caseData, currentUser }) => {
  const [income, setIncome] = useState<IncomeFields>({ salary: 0, otherIncome: 0 });
  const [expenses, setExpenses] = useState<ExpenseFields>({ rent: 0, food: 0, transport: 0, utilities: 0, education: 0, medical: 0, otherDebts: 0 });
  const [dependents, setDependents] = useState(0);
  const [employmentStatus, setEmploymentStatus] = useState<EmploymentStatus>('Employed');
  const [employerName, setEmployerName] = useState('');
  const [selectedTenure, setSelectedTenure] = useState(24);
  const [saved, setSaved] = useState(false);
  const [previousAssessment, setPreviousAssessment] = useState<HardshipData | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY(caseData.id));
      if (raw) {
        const data: HardshipData = JSON.parse(raw);
        setPreviousAssessment(data);
        setIncome(data.income);
        setExpenses(data.expenses);
        setDependents(data.dependents);
        setEmploymentStatus(data.employmentStatus);
        setEmployerName(data.employerName);
        setSelectedTenure(data.selectedTenure);
      }
    } catch { /* ignore corrupted data */ }
  }, [caseData.id]);

  const totalIncome = useMemo(() => income.salary + income.otherIncome, [income]);
  const totalExpenses = useMemo(() => Object.values(expenses).reduce((s, v) => s + v, 0), [expenses]);
  const disposableIncome = useMemo(() => Math.max(0, totalIncome - totalExpenses), [totalIncome, totalExpenses]);
  const affordableMonthly = useMemo(() => Math.round(disposableIncome * 0.6), [disposableIncome]);
  const outstandingBalance = caseData.loan.currentBalance;

  const handleSave = () => {
    const data: HardshipData = {
      income, expenses, dependents, employmentStatus, employerName, selectedTenure,
      assessedBy: currentUser.name,
      assessedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY(caseData.id), JSON.stringify(data));
    setPreviousAssessment(data);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const currency = caseData.loan.currency || '';
  const money = (value: number) => `${currency} ${value.toLocaleString()}`.trim();
  const hasIncome = totalIncome > 0;

  const renderRow = (key: string, label: string, value: number, onChange: (v: number) => void) => (
    <div key={key} className="mb-2 flex items-center gap-3">
      <label htmlFor={`hardship-${key}`} className="flex-1 text-[13px] text-text-secondary">{label}</label>
      <div className="relative w-44">
        {currency && <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-text-tertiary">{currency}</span>}
        <input
          id={`hardship-${key}`}
          type="number" min={0} value={value || ''} placeholder="0"
          onChange={e => onChange(Number(e.target.value) || 0)}
          className={`${FIELD} w-full text-right font-mono ${currency ? 'pl-11' : ''}`}
        />
      </div>
    </div>
  );

  const totalRow = (label: string, value: number) => (
    <div className="mt-1 flex items-center gap-3 border-t border-[var(--color-border)] pt-2.5">
      <span className="flex-1 text-[13px] font-medium text-text-primary">{label}</span>
      <span className="w-44 pr-2.5 text-right font-mono text-[14px] text-text-primary">{money(value)}</span>
    </div>
  );

  return (
    <div className="mx-auto max-w-[820px] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-text-primary">Financial hardship assessment</h2>
          <p className="mt-0.5 text-[12px] text-text-secondary">
            Account <span className="font-mono">{caseData.loan.accountNumber}</span> · {caseData.debtor.name}
          </p>
          <p className="mt-1 text-[12px] text-[var(--color-warning)]">
            Saved in this browser only. Not shared with your team and lost if browser data is cleared.
          </p>
        </div>
        {previousAssessment && (
          <span className="text-[12px] text-text-tertiary">
            Last assessed {new Date(previousAssessment.assessedAt).toLocaleDateString()} by {previousAssessment.assessedBy}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className={PANEL}>
          <h3 className={SECTION_TITLE}>Monthly income</h3>
          {renderRow('salary', fieldLabel('salary'), income.salary, v => setIncome(p => ({ ...p, salary: v })))}
          {renderRow('otherIncome', fieldLabel('otherIncome'), income.otherIncome, v => setIncome(p => ({ ...p, otherIncome: v })))}
          {totalRow('Total income', totalIncome)}
        </div>
        <div className={PANEL}>
          <h3 className={SECTION_TITLE}>Monthly expenses</h3>
          {(Object.keys(expenses) as (keyof ExpenseFields)[]).map(k => (
            renderRow(k, fieldLabel(k), expenses[k], v => setExpenses(p => ({ ...p, [k]: v })))
          ))}
          {totalRow('Total expenses', totalExpenses)}
        </div>
      </div>

      <div>
        <div className={`${KPI_GRID_CLASS} grid-cols-1 sm:grid-cols-3`}>
          <KpiCell label="Disposable income" value={hasIncome ? money(disposableIncome) : '—'} tone={hasIncome && disposableIncome === 0 ? 'bad' : undefined} />
          <KpiCell label="Affordable monthly (60%)" value={hasIncome ? money(affordableMonthly) : '—'} />
          <KpiCell label="Outstanding balance" value={money(outstandingBalance)} />
        </div>
        <p className="mt-2 text-[12px] text-text-secondary">
          {hasIncome
            ? <>Affordable amount is <span className="font-mono text-text-primary">{money(affordableMonthly)}</span> per month: 60% of disposable income.</>
            : 'Enter the debtor\u2019s income and expenses to see an affordable amount.'}
        </p>
      </div>

      <div className={PANEL}>
        <h3 className={SECTION_TITLE}>Repayment plan options</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TENURE_OPTIONS.map(months => {
            const monthlyPayment = affordableMonthly > 0 ? Math.round(outstandingBalance / months) : 0;
            const isFeasible = affordableMonthly >= monthlyPayment && monthlyPayment > 0;
            const isSelected = selectedTenure === months;
            return (
              <button
                key={months}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedTenure(months)}
                className={`rounded-md border px-3 py-2.5 text-left ${isSelected
                  ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]'
                  : 'border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)]'}`}
              >
                <p className="text-[13px] font-medium text-text-primary"><span className="font-mono">{months}</span> months</p>
                <p className="mt-0.5 font-mono text-[13px] text-text-primary">{monthlyPayment > 0 ? `${money(monthlyPayment)}/mo` : '—'}</p>
                {monthlyPayment > 0 && (
                  <p className={`mt-0.5 text-[12px] ${isFeasible ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}`}>
                    {isFeasible ? 'Within affordable amount' : 'Above affordable amount'}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className={PANEL}>
          <h3 className={SECTION_TITLE}>Employment details</h3>
          <label htmlFor="hardship-employment" className={LABEL}>Employment status</label>
          <select
            id="hardship-employment"
            value={employmentStatus}
            onChange={e => setEmploymentStatus(e.target.value as EmploymentStatus)}
            className={`${FIELD} w-full`}
          >
            <option value="Employed">Employed</option>
            <option value="Self-Employed">Self-employed</option>
            <option value="Unemployed">Unemployed</option>
            <option value="Retired">Retired</option>
          </select>
          {(employmentStatus === 'Employed' || employmentStatus === 'Self-Employed') && (
            <div className="mt-3">
              <label htmlFor="hardship-employer" className={LABEL}>
                {employmentStatus === 'Employed' ? 'Employer name' : 'Business or company name'}
              </label>
              <input
                id="hardship-employer"
                type="text" value={employerName}
                onChange={e => setEmployerName(e.target.value)}
                className={`${FIELD} w-full`}
              />
            </div>
          )}
        </div>
        <div className={PANEL}>
          <h3 className={SECTION_TITLE}>Dependents</h3>
          <label htmlFor="hardship-dependents" className={LABEL}>Number of dependents</label>
          <input
            id="hardship-dependents"
            type="number" min={0} value={dependents || ''} placeholder="0"
            onChange={e => setDependents(Number(e.target.value) || 0)}
            className={`${FIELD} w-full font-mono`}
          />
          <p className="mt-2 text-[12px] text-text-tertiary">
            Spouse, children and other family members who depend on the debtor financially.
          </p>
        </div>
      </div>

      <p className="text-[12px] leading-relaxed text-text-tertiary">
        All figures are declared by the debtor and are not verified. The affordable amount is fixed at 60% of disposable income in this calculator.
      </p>

      <div className="flex items-center justify-end gap-3">
        {saved && <span role="status" className="text-[12px] text-[var(--color-success)]">Saved in this browser</span>}
        <HeaderButton primary onClick={handleSave}>Save assessment</HeaderButton>
      </div>
    </div>
  );
};

export default HardshipAssessment;
