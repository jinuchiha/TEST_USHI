import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { EnrichedCase, User } from '../../types';
import { banks } from '../../constants';
import { convertToAED, formatCurrency, getAge, formatAxisNumber } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar } from '../shared/TabBar';

interface PortfolioAgingReportProps {
  allCases: EnrichedCase[];
  coordinators: User[];
}

const DEBTOR_AGE_BUCKETS = {
    '18-25': (age: number) => age >= 18 && age <= 25,
    '26-35': (age: number) => age > 25 && age <= 35,
    '36-45': (age: number) => age > 35 && age <= 45,
    '46-55': (age: number) => age > 45 && age <= 55,
    '56+': (age: number) => age > 55,
    'Unknown': (age: number) => isNaN(age) || age < 18,
};

const WOD_AGING_BUCKETS = {
    '0-90 days': (age: number) => age <= 90,
    '91-180 days': (age: number) => age > 90 && age <= 180,
    '181-365 days': (age: number) => age > 180 && age <= 365,
    'Over 1 year': (age: number) => age > 365,
};

type AnalysisType = 'debtorAge' | 'wodAge';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS = 'h-9 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 text-[13px] text-text-primary focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';
const TH_CLASS = 'px-4 py-2 text-[12px] font-medium text-text-tertiary bg-[var(--color-bg-tertiary)]';
const TD_CLASS = 'px-4 py-2 whitespace-nowrap text-[13px] text-text-primary';
const NUM_CLASS = `${TD_CLASS} text-right font-mono`;

const share = (part: number, total: number): string => (total > 0 ? `${((part / total) * 100).toFixed(2)}%` : '—');

const CustomTooltipContent = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-3 py-2 text-[12px]">
          <p className="mb-1 text-[13px] text-text-primary">{label}</p>
          <p className="text-text-secondary">Outstanding: <span className="font-mono text-text-primary">{formatCurrency(payload[0].value, 'AED')}</span></p>
          <p className="text-text-secondary">Cases: <span className="font-mono text-text-primary">{payload[0].payload.cases.toLocaleString()}</span></p>
        </div>
      );
    }
    return null;
};

const PortfolioAgingReport: React.FC<PortfolioAgingReportProps> = ({ allCases, coordinators }) => {
    const [selectedCoordinatorId, setSelectedCoordinatorId] = useState('all');
    const [selectedBank, setSelectedBank] = useState('all');
    const [analysisType, setAnalysisType] = useState<AnalysisType>('debtorAge');

    const reportData = useMemo(() => {
        let filteredCases = allCases;
        if (selectedCoordinatorId !== 'all') {
            filteredCases = filteredCases.filter(c => c.assignedOfficerId === selectedCoordinatorId);
        }
        if (selectedBank !== 'all') {
            filteredCases = filteredCases.filter(c => c.loan.bank === selectedBank);
        }

        const today = new Date();
        let chartData: { name: string, cases: number, amount: number }[] = [];
        let totalCases = 0;
        let totalAmount = 0;
        let averageAgeNum = 0;
        let reportTitle = '';

        if (analysisType === 'debtorAge') {
            reportTitle = 'Outstanding amount by debtor age';
            const buckets = Object.keys(DEBTOR_AGE_BUCKETS).reduce((acc, key) => {
                acc[key] = { name: key, cases: 0, amount: 0 };
                return acc;
            }, {} as Record<string, { name: string, cases: number, amount: number }>);
            
            let totalAgeSum = 0;
            let casesWithAge = 0;

            for (const c of filteredCases) {
                const age = getAge(c.debtor.dob);
                const ageNum = typeof age === 'number' ? age : NaN;
                
                const bucketKey = Object.keys(DEBTOR_AGE_BUCKETS).find(key => DEBTOR_AGE_BUCKETS[key as keyof typeof DEBTOR_AGE_BUCKETS](ageNum));
                if (bucketKey) {
                    buckets[bucketKey].cases += 1;
                    buckets[bucketKey].amount += convertToAED(c.loan.currentBalance, c.loan.currency);
                    if (!isNaN(ageNum) && ageNum > 0) {
                      totalAgeSum += ageNum;
                      casesWithAge++;
                    }
                }
            }
            chartData = Object.values(buckets);
            totalCases = filteredCases.length;
            totalAmount = chartData.reduce((sum, b) => sum + b.amount, 0);
            averageAgeNum = casesWithAge > 0 ? totalAgeSum / casesWithAge : 0;
        } else { // wodAge
            reportTitle = 'Outstanding amount by time since write-off';
            const wodCases = filteredCases.filter(c => c.loan.wod);
            const buckets = Object.keys(WOD_AGING_BUCKETS).reduce((acc, key) => {
                acc[key] = { name: key, cases: 0, amount: 0 };
                return acc;
            }, {} as Record<string, { name: string, cases: number, amount: number }>);

            let totalWodAgeSum = 0;

            for (const c of wodCases) {
                const wodDate = new Date(c.loan.wod!);
                const ageInDays = (today.getTime() - wodDate.getTime()) / (1000 * 3600 * 24);
                
                const bucketKey = Object.keys(WOD_AGING_BUCKETS).find(key => WOD_AGING_BUCKETS[key as keyof typeof WOD_AGING_BUCKETS](ageInDays));
                if (bucketKey) {
                    buckets[bucketKey].cases += 1;
                    buckets[bucketKey].amount += convertToAED(c.loan.currentBalance, c.loan.currency);
                    totalWodAgeSum += ageInDays;
                }
            }
            chartData = Object.values(buckets);
            totalCases = wodCases.length;
            totalAmount = chartData.reduce((sum, b) => sum + b.amount, 0);
            averageAgeNum = totalCases > 0 ? totalWodAgeSum / totalCases : 0;
        }

        const wodFilteredCases = allCases.filter(c => c.loan.wod);
        const wodTotalAmount = wodFilteredCases.reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);

        return { 
            chartData,
            totalCases,
            totalAmount,
            wodCaseCount: wodFilteredCases.length,
            wodTotalAmount,
            averageAge: averageAgeNum > 0 ? `${averageAgeNum.toFixed(0)} ${analysisType === 'debtorAge' ? 'years' : 'days'}` : '—',
            reportTitle
        };

    }, [allCases, selectedCoordinatorId, selectedBank, analysisType]);

    const isDebtorAge = analysisType === 'debtorAge';
    const hasCases = reportData.totalCases > 0;
    const emptySentence = isDebtorAge ? 'No cases match these filters.' : 'No cases with a write-off date match these filters.';

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="Portfolio demographics"
        meta="Outstanding balance by debtor age and by time since write-off. Amounts converted to AED."
        actions={
          <>
            <select aria-label="Coordinator" value={selectedCoordinatorId} onChange={e => setSelectedCoordinatorId(e.target.value)} className={FIELD_CLASS}>
                <option value="all">All coordinators</option>
                {coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Bank" value={selectedBank} onChange={e => setSelectedBank(e.target.value)} className={FIELD_CLASS}>
                <option value="all">All banks</option>
                {banks.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </>
        }
      >
        <TabBar<AnalysisType>
          label="Analysis"
          active={analysisType}
          onChange={setAnalysisType}
          tabs={[
            { id: 'debtorAge', label: 'Debtor age' },
            { id: 'wodAge', label: 'Time since write-off' },
          ]}
        />
      </PageHeader>

      <div className="flex-1 space-y-5 py-5">
        <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-5`}>
          <KpiCell label="Outstanding" value={formatCurrency(reportData.totalAmount, 'AED')} sub={isDebtorAge ? 'Filtered cases' : 'Filtered written-off cases'} />
          <KpiCell label="Cases" value={reportData.totalCases.toLocaleString()} sub={isDebtorAge ? 'Filtered cases' : 'Filtered written-off cases'} />
          <KpiCell
            label={isDebtorAge ? 'Average debtor age' : 'Average time since write-off'}
            value={reportData.averageAge}
            sub={isDebtorAge ? 'Cases with a date of birth' : undefined}
          />
          <KpiCell label="Written-off cases" value={reportData.wodCaseCount.toLocaleString()} sub="Whole portfolio, filters not applied" />
          <KpiCell label="Written-off outstanding" value={formatCurrency(reportData.wodTotalAmount, 'AED')} sub="Whole portfolio, filters not applied" />
        </div>

        <section className={PANEL_CLASS} aria-labelledby="demographics-chart-title">
          <h2 id="demographics-chart-title" className="border-b border-[var(--color-border)] px-4 py-3 text-[13px] font-medium text-text-primary">{reportData.reportTitle}</h2>
          {hasCases ? (
            <div className="p-4" style={{ width: '100%', height: 300 }}>
              <ResponsiveContainer>
                <BarChart data={reportData.chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                  <XAxis dataKey="name" stroke="var(--color-text-secondary)" className="text-xs" />
                  <YAxis stroke="var(--color-text-secondary)" className="text-xs" tickFormatter={formatAxisNumber} />
                  <Tooltip content={<CustomTooltipContent />} cursor={{ fill: 'var(--color-bg-tertiary)' }} />
                  <Bar dataKey="amount" name="Outstanding amount" fill="var(--color-primary)" barSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="px-4 py-8 text-center text-[13px] text-text-secondary">{emptySentence}</p>
          )}
        </section>

        {hasCases && (
          <section className={`${PANEL_CLASS} overflow-x-auto`}>
            <table className="min-w-full">
              <thead>
                <tr>
                  <th scope="col" className={`${TH_CLASS} text-left`}>{isDebtorAge ? 'Debtor age' : 'Time since write-off'}</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Cases</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Share of cases</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Outstanding (AED)</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Share of outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {reportData.chartData.map(bucket => (
                  <tr key={bucket.name}>
                    <td className={TD_CLASS}>{bucket.name}</td>
                    <td className={NUM_CLASS}>{bucket.cases.toLocaleString()}</td>
                    <td className={NUM_CLASS}>{share(bucket.cases, reportData.totalCases)}</td>
                    <td className={NUM_CLASS}>{formatCurrency(bucket.amount, 'AED')}</td>
                    <td className={NUM_CLASS}>{share(bucket.amount, reportData.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium">
                  <td className={TD_CLASS}>Total</td>
                  <td className={NUM_CLASS}>{reportData.totalCases.toLocaleString()}</td>
                  <td className={NUM_CLASS}>{share(reportData.totalCases, reportData.totalCases)}</td>
                  <td className={NUM_CLASS}>{formatCurrency(reportData.totalAmount, 'AED')}</td>
                  <td className={NUM_CLASS}>{share(reportData.totalAmount, reportData.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </section>
        )}
      </div>
    </div>
  );
};

export default PortfolioAgingReport;
