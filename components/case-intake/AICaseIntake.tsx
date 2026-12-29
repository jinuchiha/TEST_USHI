import React, { useState, useMemo } from 'react';
import { User } from '../../types';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { TabBar } from '../shared/TabBar';
import { calculateProbability, emptyIntake, IntakeData, ProbabilityResult } from './probabilityModel';
import { PAKISTAN_PROVINCES } from '../pakistan-tracing/pakistanHelpers';

interface AICaseIntakeProps {
  currentUser: User;
}

const STEPS = ['Loan', 'Demographics', 'Contactability', 'Risk Flags', 'Result'] as const;
type Step = typeof STEPS[number];
const STEP_TABS: { id: Step; label: string }[] = [
  { id: 'Loan', label: '1. Loan' },
  { id: 'Demographics', label: '2. Demographics' },
  { id: 'Contactability', label: '3. Contactability' },
  { id: 'Risk Flags', label: '4. Risk flags' },
  { id: 'Result', label: '5. Result' },
];

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const BOX_CLASS = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3';
const INPUT_CLASS = 'block h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 text-[13px] text-text-primary placeholder:text-text-tertiary';
const STEP_TITLE_CLASS = 'text-[13px] font-medium text-text-primary';
const BAND_LABEL: Record<ProbabilityResult['band'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  kill: 'Write-off candidate',
};

const fmtCurrency = (n: number, c: string) => `${c} ${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

const AICaseIntake: React.FC<AICaseIntakeProps> = ({ currentUser }) => {
  const [data, setData] = useState<IntakeData>(emptyIntake);
  const [step, setStep] = useState<Step>('Loan');

  const update = <K extends keyof IntakeData>(key: K, value: IntakeData[K]) => {
    setData(prev => ({ ...prev, [key]: value }));
  };

  // Rule score from probabilityModel.ts: fixed weights applied to the form. Recalculates on every change.
  const result: ProbabilityResult = useMemo(() => calculateProbability(data), [data]);

  const stepIndex = STEPS.indexOf(step);

  const next = () => { if (stepIndex < STEPS.length - 1) setStep(STEPS[stepIndex + 1]); };
  const prev = () => { if (stepIndex > 0) setStep(STEPS[stepIndex - 1]); };

  const reset = () => { setData(emptyIntake()); setStep('Loan'); };

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Cases"
        title="Case intake estimate"
        meta="Rule-based estimate: fixed weights and fixed bank base rates applied to what you enter. Not a trained model and not measured from your portfolio."
        actions={<HeaderButton onClick={reset}>Reset</HeaderButton>}
      >
        <TabBar<Step> tabs={STEP_TABS} active={step} onChange={setStep} label="Intake steps" />
      </PageHeader>

      <p className="pt-4 text-[12px] text-[var(--color-warning)]">
        Nothing on this screen is saved. The answers and the estimate are lost when you leave the page.
      </p>

      <div className="grid flex-1 grid-cols-1 items-start gap-4 pt-4 lg:grid-cols-3">
        <div className={`${PANEL_CLASS} space-y-4 p-5 lg:col-span-2`}>
          {step === 'Loan' && (
            <>
              <h2 className={STEP_TITLE_CLASS}>Loan and account</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Bank">
                  <input value={data.bank} onChange={e => update('bank', e.target.value)} className={INPUT_CLASS} placeholder="Bank name" />
                </Field>
                <Field label="Product">
                  <select value={data.product} onChange={e => update('product', e.target.value)} className={INPUT_CLASS}>
                    <option>Personal Loan</option>
                    <option>Credit Card</option>
                    <option>Auto Loan</option>
                    <option>Mortgage</option>
                    <option>Business Loan</option>
                    <option>Salary Loan</option>
                  </select>
                </Field>
                <Field label="Original amount">
                  <input type="number" value={data.originalAmount || ''} onChange={e => update('originalAmount', Number(e.target.value))} className={INPUT_CLASS} />
                </Field>
                <Field label="Current balance">
                  <input type="number" value={data.currentBalance || ''} onChange={e => update('currentBalance', Number(e.target.value))} className={INPUT_CLASS} />
                </Field>
                <Field label="Currency">
                  <select value={data.currency} onChange={e => update('currency', e.target.value)} className={INPUT_CLASS}>
                    {['AED', 'SAR', 'KWD', 'BHD', 'QAR', 'OMR'].map(c => <option key={c}>{c}</option>)}
                  </select>
                </Field>
                <Field label="Days past due">
                  <input type="number" value={data.dpd || ''} onChange={e => update('dpd', Number(e.target.value))} className={INPUT_CLASS}  />
                </Field>
                <Field label="In recovery (years)">
                  <input type="number" step="0.5" value={data.caseAgeYears || ''} onChange={e => update('caseAgeYears', Number(e.target.value))} className={INPUT_CLASS} placeholder="0 = newly received" />
                </Field>
                <Field label="Already recovered (before us)">
                  <input type="number" value={data.priorRecovered || ''} onChange={e => update('priorRecovered', Number(e.target.value))} className={INPUT_CLASS}  />
                </Field>
              </div>
            </>
          )}

          {step === 'Demographics' && (
            <>
              <h2 className={STEP_TITLE_CLASS}>Debtor demographics</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Age group">
                  <select value={data.ageGroup} onChange={e => update('ageGroup', e.target.value as IntakeData['ageGroup'])} className={INPUT_CLASS}>
                    <option value="unknown">Unknown</option>
                    <option value="under_30">Under 30</option>
                    <option value="30_45">30-45</option>
                    <option value="45_60">45-60</option>
                    <option value="over_60">Over 60</option>
                  </select>
                </Field>
                <Field label="Employment type">
                  <select value={data.employmentType} onChange={e => update('employmentType', e.target.value as IntakeData['employmentType'])} className={INPUT_CLASS}>
                    <option value="unknown">Unknown</option>
                    <option value="salaried">Salaried</option>
                    <option value="business">Business owner</option>
                    <option value="unemployed">Unemployed</option>
                    <option value="retired">Retired</option>
                    <option value="student">Student</option>
                  </select>
                </Field>
                <Field label="Monthly income (PKR)">
                  <select value={data.monthlyIncome} onChange={e => update('monthlyIncome', e.target.value as IntakeData['monthlyIncome'])} className={INPUT_CLASS}>
                    <option value="unknown">Unknown</option>
                    <option value="under_50k">Under 50k</option>
                    <option value="50_100k">50k - 100k</option>
                    <option value="100_200k">100k - 200k</option>
                    <option value="200_500k">200k - 500k</option>
                    <option value="over_500k">Over 500k</option>
                  </select>
                </Field>
                <Field label="City">
                  <input value={data.city} onChange={e => update('city', e.target.value)} className={INPUT_CLASS}  />
                </Field>
                <Field label="Province">
                  <select value={data.province} onChange={e => update('province', e.target.value)} className={INPUT_CLASS}>
                    <option value="">Select</option>
                    {PAKISTAN_PROVINCES.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </Field>
                <div className="sm:col-span-2 grid grid-cols-2 gap-2 mt-2">
                  <Toggle label="Has property in name" value={data.hasProperty} onChange={v => update('hasProperty', v)} />
                  <Toggle label="Active loans elsewhere" value={data.hasOtherActiveLoans} onChange={v => update('hasOtherActiveLoans', v)} />
                  <Toggle label="Family contact known" value={data.hasFamilyContact} onChange={v => update('hasFamilyContact', v)} />
                  <Toggle label="Employer info known" value={data.hasEmployerInfo} onChange={v => update('hasEmployerInfo', v)} />
                </div>
              </div>
            </>
          )}

          {step === 'Contactability' && (
            <>
              <h2 className={STEP_TITLE_CLASS}>Contactability</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Toggle label="Valid Pakistani mobile" value={data.hasValidPkPhone} onChange={v => update('hasValidPkPhone', v)} />
                <Toggle label="WhatsApp active" value={data.whatsappActive} onChange={v => update('whatsappActive', v)} />
                <Toggle label="CNIC valid" value={data.cnicValid} onChange={v => update('cnicValid', v)} />
                <Toggle label="Address verified" value={data.addressVerified} onChange={v => update('addressVerified', v)} />
                <Toggle label="Reached before (anyone)" value={data.reachedBefore} onChange={v => update('reachedBefore', v)} />
                <Field label="Last call disposition">
                  <select value={data.dispositionLast} onChange={e => update('dispositionLast', e.target.value as IntakeData['dispositionLast'])} className={INPUT_CLASS}>
                    <option value="never">Never contacted</option>
                    <option value="answered">Answered (neutral)</option>
                    <option value="ptp">Promise to pay</option>
                    <option value="no_answer">No answer</option>
                    <option value="busy">Busy</option>
                    <option value="switched_off">Switched off / unreachable</option>
                    <option value="refused">Refused to pay</option>
                  </select>
                </Field>
              </div>
            </>
          )}

          {step === 'Risk Flags' && (
            <>
              <h2 className={STEP_TITLE_CLASS}>Risk flags (each one lowers the score)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Toggle label="Cyber or fraud flag" value={data.cyberFlag} onChange={v => update('cyberFlag', v)} danger />
                <Toggle label="Deceased" value={data.deceasedFlag} onChange={v => update('deceasedFlag', v)} danger />
                <Toggle label="Out of Pakistan" value={data.outOfCountry} onChange={v => update('outOfCountry', v)} danger />
                <Toggle label="Active dispute" value={data.disputeFiled} onChange={v => update('disputeFiled', v)} danger />
                <Toggle label="Bankruptcy filed" value={data.bankruptcyFiled} onChange={v => update('bankruptcyFiled', v)} danger />
                <Toggle label="Criminal case open" value={data.criminalCase} onChange={v => update('criminalCase', v)} danger />
              </div>
              <p className="mt-2 text-[12px] text-text-tertiary">A cyber, deceased or bankruptcy flag returns a write-off recommendation whatever the other answers are.</p>
            </>
          )}

          {step === 'Result' && (
            <ResultPanel data={data} result={result} />
          )}

          <div className="flex justify-between border-t border-[var(--color-border)] pt-4">
            <HeaderButton onClick={prev} disabled={stepIndex === 0}>Back</HeaderButton>
            {step !== 'Result' ? (
              <HeaderButton primary onClick={next}>Next</HeaderButton>
            ) : (
              <HeaderButton onClick={reset}>New case</HeaderButton>
            )}
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-4">
          <section className={`${PANEL_CLASS} space-y-3 p-5`} aria-label="Rule-based recovery score">
            <div className="text-center">
              <p className="text-[12px] text-text-tertiary">Rule-based recovery score</p>
              <div className="relative mx-auto mt-3 h-32 w-32">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
                  <circle cx="50" cy="50" r="40" fill="none" strokeWidth="8" style={{ stroke: 'var(--color-bg-tertiary)' }} />
                  <circle
                    cx="50" cy="50" r="40" fill="none"
                    strokeWidth="8"
                    strokeDasharray={`${result.probability * 2.51} 251`}
                    style={{ stroke: 'var(--color-primary)' }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <p className="font-mono text-3xl font-medium text-text-primary">{result.probability}</p>
                  <p className="text-[11px] text-text-tertiary">out of 100</p>
                </div>
              </div>
              <p className={`mt-2 text-[13px] font-medium ${result.band === 'kill' ? 'text-[var(--color-danger)]' : 'text-text-primary'}`}>{BAND_LABEL[result.band]}</p>
              <p className="text-[12px] text-text-tertiary">Form completeness: {result.confidence}</p>
            </div>

            <dl className="space-y-2 border-t border-[var(--color-border)] pt-3 text-[12px]">
              <div className="flex justify-between gap-3">
                <dt className="text-text-secondary">Rule estimate of recovery</dt>
                <dd className="font-mono text-text-primary">{fmtCurrency(result.expectedRecoveryAmount, data.currency)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-text-secondary">Suggested settlement share</dt>
                <dd className="font-mono text-text-primary">{result.recommendedSettlementPercent}%</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-text-secondary">Suggested effort</dt>
                <dd className="font-mono text-text-primary">{result.recommendedTimeframeDays} days</dd>
              </div>
            </dl>
            <p className="text-[11px] text-text-tertiary">
              The estimate is balance times score times settlement share. The share and the days are fixed per score band.
            </p>

            {result.warnings.length > 0 && (
              <ul className="space-y-0.5 border-t border-[var(--color-border)] pt-3">
                {result.warnings.map((w, i) => (
                  <li key={i} className="text-[12px] text-[var(--color-danger)]">{w}</li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${PANEL_CLASS} p-3`} aria-label="Largest factors">
            <p className="mb-2 text-[12px] font-medium text-text-tertiary">Largest factors (points added or removed)</p>
            {result.factors.length === 0 ? (
              <p className="text-[12px] text-text-secondary">No factors yet.</p>
            ) : (
              <div className="space-y-1.5">
                {result.factors.slice(0, 6).map((f, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="truncate text-text-secondary">{f.label}</span>
                    <span className="font-mono text-text-primary">{f.positive ? '+' : ''}{f.impact}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

// ── Result panel (final step) ────────────────────────────────────────────────
const ResultPanel: React.FC<{ data: IntakeData; result: ProbabilityResult }> = ({ result }) => (
  <div className="space-y-4">
    <div className="py-2">
      <p className="text-[12px] text-text-tertiary">Rule-based recovery score</p>
      <p className={`mt-1 font-mono text-4xl font-medium ${result.band === 'kill' ? 'text-[var(--color-danger)]' : 'text-text-primary'}`}>
        {result.probability}<span className="text-[15px] text-text-tertiary"> / 100</span>
      </p>
      <p className="mt-1 text-[13px] font-medium text-text-primary">{BAND_LABEL[result.band]}</p>
    </div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className={BOX_CLASS}>
        <p className="text-[12px] text-text-tertiary">Suggested strategy</p>
        <p className="mt-1 text-[13px] leading-relaxed text-text-primary">{result.recommendedStrategy}</p>
      </div>
      <div className={BOX_CLASS}>
        <p className="text-[12px] text-text-tertiary">Officer profile</p>
        <p className="mt-1 text-[13px] text-text-primary">{result.officerProfileMatch}</p>
      </div>
    </div>

    <div className={BOX_CLASS}>
      <p className="mb-2 text-[12px] text-text-tertiary">First actions</p>
      <ol className="list-decimal space-y-1 pl-5 text-[13px] text-text-primary">
        {result.topActions.map((a, i) => <li key={i}>{a}</li>)}
      </ol>
    </div>

    <div className={BOX_CLASS}>
      <p className="mb-2 text-[12px] text-text-tertiary">All factors ({result.factors.length}), points added or removed</p>
      <div className="max-h-[300px] divide-y divide-[var(--color-border)] overflow-y-auto">
        {result.factors.map((f, i) => (
          <div key={i} className="flex items-start justify-between gap-3 py-1.5 text-[12px]">
            <div className="flex-1">
              <p className="font-medium text-text-primary">{f.label}</p>
              <p className="text-text-tertiary">{f.reason}</p>
            </div>
            <span className="flex-shrink-0 font-mono text-text-primary">{f.positive ? '+' : ''}{f.impact}</span>
          </div>
        ))}
      </div>
    </div>
  </div>
);

// ── Form helpers ─────────────────────────────────────────────────────────────
const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="mb-1 block text-[12px] font-medium text-text-secondary">{label}</span>
    {children}
  </label>
);

const Toggle: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void; danger?: boolean }> = ({ label, value, onChange, danger }) => {
  const onClass = danger
    ? 'border-[var(--color-danger)] bg-[var(--color-danger-light)] text-[var(--color-danger)]'
    : 'border-[var(--color-primary)] bg-[var(--color-bg-tertiary)] text-text-primary';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={`flex w-full items-center justify-between gap-2 rounded-md border p-2.5 text-left text-[13px] ${
        value ? onClass : 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)]'
      }`}
    >
      <span>{label}</span>
      <span className="text-[12px]">{value ? 'Yes' : 'No'}</span>
    </button>
  );
};

export default AICaseIntake;
