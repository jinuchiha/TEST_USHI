import React, { useState, useMemo } from 'react';
import { EnrichedCase } from '../../types';
import { formatCurrency } from '../../utils';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  caseData: EnrichedCase;
  onSave: (plan: PaymentPlan) => void;
}

export interface PaymentPlan {
  totalAmount: number;
  installments: number;
  frequency: 'weekly' | 'biweekly' | 'monthly';
  startDate: string;
  installmentAmount: number;
  schedule: Array<{ date: string; amount: number; status: 'upcoming' | 'paid' | 'overdue' }>;
}

const PaymentPlanWizard: React.FC<Props> = ({ isOpen, onClose, caseData, onSave }) => {
  const [step, setStep] = useState(1);
  const [totalAmount, setTotalAmount] = useState(String(caseData.loan?.currentBalance || 0));
  const [installments, setInstallments] = useState('6');
  const [frequency, setFrequency] = useState<'weekly' | 'biweekly' | 'monthly'>('monthly');
  const [startDate, setStartDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]);
  const [discount, setDiscount] = useState('0');

  const plan = useMemo((): PaymentPlan => {
    const amt = parseFloat(totalAmount) * (1 - parseFloat(discount) / 100);
    const inst = parseInt(installments) || 1;
    const perInst = Math.ceil(amt / inst * 100) / 100;
    const schedule: PaymentPlan['schedule'] = [];

    for (let i = 0; i < inst; i++) {
      const d = new Date(startDate);
      if (frequency === 'monthly') {
        const targetMonth = d.getMonth() + i;
        const targetDay = d.getDate();
        d.setDate(1);
        d.setMonth(targetMonth);
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        d.setDate(Math.min(targetDay, lastDay));
      } else {
        const freqDays = frequency === 'weekly' ? 7 : 14;
        d.setDate(d.getDate() + i * freqDays);
      }
      schedule.push({
        date: d.toISOString().split('T')[0],
        amount: i === inst - 1 ? Math.round((amt - perInst * (inst - 1)) * 100) / 100 : perInst,
        status: 'upcoming',
      });
    }

    return { totalAmount: amt, installments: inst, frequency, startDate, installmentAmount: perInst, schedule };
  }, [totalAmount, installments, frequency, startDate, discount]);

  if (!isOpen) return null;

  const dateLabel = (value: string) => new Date(value).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  const LABEL_CLASS = 'text-xs font-medium text-text-secondary';
  const FIELD_CLASS = 'mt-1 w-full rounded-md px-3 py-2 text-sm';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--color-border)] p-4">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">Payment plan</h2>
            <p className="text-xs text-text-secondary">{caseData.debtor.name} — {caseData.loan?.accountNumber}</p>
          </div>
          <div className="flex items-center gap-2">
            {[1, 2, 3].map(s => (
              <span
                key={s}
                className={`flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs ${
                  step >= s
                    ? 'bg-[var(--color-primary)] text-[var(--color-bg-secondary)]'
                    : 'bg-[var(--color-bg-tertiary)] text-text-tertiary'
                }`}
              >
                {s}
              </span>
            ))}
          </div>
        </div>

        <div className="p-5">
          {step === 1 && (
            <div className="space-y-4 animate-fade-in">
              <h3 className="text-sm font-semibold text-text-primary">Step 1: amount and terms</h3>
              <div>
                <label className={LABEL_CLASS}>Outstanding balance</label>
                <p className="font-mono text-lg font-medium text-text-primary">{formatCurrency(caseData.loan?.currentBalance || 0, caseData.loan?.currency || 'AED')}</p>
              </div>
              <div>
                <label className={LABEL_CLASS}>Settlement discount (%)</label>
                <input type="number" value={discount} onChange={e => setDiscount(e.target.value)} min="0" max="50" className={FIELD_CLASS} />
              </div>
              <div>
                <label className={LABEL_CLASS}>Plan amount (AED)</label>
                <input type="number" value={totalAmount} onChange={e => setTotalAmount(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
                {parseFloat(discount) > 0 && (
                  <p className="mt-1 text-xs text-text-secondary">After {discount}% discount: <span className="font-mono text-text-primary">{formatCurrency(parseFloat(totalAmount) * (1 - parseFloat(discount) / 100), 'AED')}</span></p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Installments</label>
                  <select value={installments} onChange={e => setInstallments(e.target.value)} className={FIELD_CLASS}>
                    {[2, 3, 4, 6, 8, 10, 12, 18, 24].map(n => <option key={n} value={n}>{n} installments</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Frequency</label>
                  <select value={frequency} onChange={e => setFrequency(e.target.value as any)} className={FIELD_CLASS}>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Bi-weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS}>Start date</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={FIELD_CLASS} />
              </div>
              <button onClick={() => setStep(2)} className="btn-primary w-full py-2.5 text-sm">Next: review schedule</button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 animate-fade-in">
              <h3 className="text-sm font-semibold text-text-primary">Step 2: payment schedule</h3>
              <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)]">
                {[
                  { label: 'Per installment', value: formatCurrency(plan.installmentAmount, 'AED') },
                  { label: 'Installments', value: plan.installments },
                  { label: 'Total', value: formatCurrency(plan.totalAmount, 'AED') },
                ].map(cell => (
                  <div key={cell.label} className="bg-[var(--color-bg-secondary)] px-3 py-2.5">
                    <p className="text-[12px] text-text-tertiary">{cell.label}</p>
                    <p className="mt-0.5 truncate font-mono text-[15px] font-medium text-text-primary">{cell.value}</p>
                  </div>
                ))}
              </div>
              <div className="max-h-[200px] divide-y divide-[var(--color-border)] overflow-y-auto rounded-lg border border-[var(--color-border)]">
                {plan.schedule.map((s, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="w-6 font-mono text-text-tertiary">{i + 1}.</span>
                    <span className="text-text-primary">{dateLabel(s.date)}</span>
                    <span className="font-mono text-text-primary">{formatCurrency(s.amount, 'AED')}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <button onClick={() => setStep(1)} className="btn-secondary flex-1 py-2 text-sm">Back</button>
                <button onClick={() => setStep(3)} className="btn-primary flex-1 py-2 text-sm">Next: confirm</button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 animate-fade-in">
              <h3 className="text-sm font-semibold text-text-primary">Step 3: confirm and activate</h3>
              <p className="text-xs text-text-secondary">This will create a {plan.installments}-installment payment plan of {formatCurrency(plan.installmentAmount, 'AED')} {frequency} starting {dateLabel(startDate)}.</p>
              <p className="text-xs text-text-tertiary">Reminders are not sent automatically. Follow up before each due date.</p>
              <div className="flex gap-2">
                <button onClick={() => setStep(2)} className="btn-secondary flex-1 py-2 text-sm">Back</button>
                <button onClick={() => { onSave(plan); onClose(); }} className="btn-primary flex-1 py-2.5 text-sm">Activate payment plan</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PaymentPlanWizard;
