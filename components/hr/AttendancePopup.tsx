import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { User } from '../../types';
import { hrApi } from '../../src/api/hr.api';
import type { AttendanceLog, AttendanceRecord, LeaveAllowance, LeaveBalance, LeaveRequest, LeaveType } from '../../src/api/hr.api';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import {
  LEAVE_TYPES, STATUS_LABEL, STATUS_PILL, checkInTimeOf, formatDay, formatTime, getErrorMessage, isWorkedStatus,
  toDateInputValue, useServerResource,
} from '../../hooks/useAttendance';
import type { ServerResource } from '../../hooks/useAttendance';

// Attendance and leave live on the server (src/api/hr.api.ts). Nothing here reads or writes localStorage.

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_TITLE_CLASS = 'text-sm font-semibold text-text-primary';
const TH_CLASS = 'px-3 py-2 text-left text-[12px] font-medium text-text-tertiary bg-[var(--color-bg-tertiary)]';
const FIELD_LABEL_CLASS = 'mb-1.5 block text-xs font-medium text-text-secondary';
const FIELD_CLASS = 'w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-3 py-2 text-sm text-text-primary';
const DISMISS_DELAY_MS = 1500;
const RECENT_ROWS = 7;

const getGreeting = (hour: number): string => {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

// ── Shared pieces (also used by AttendancePortal) ────────────────────────────

type InlineErrorProps = { message: string; onRetry: () => void; label: string };

/** Failed load: says what failed and offers a retry. Never replaced by stale or invented data. */
export function InlineError({ message, onRetry, label }: InlineErrorProps) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger)]">
      <span className="min-w-0 flex-1">{label}. {message}</span>
      <button type="button" onClick={onRetry} className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-secondary)] px-2.5 py-1 font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]">
        Retry
      </button>
    </div>
  );
}

export function LoadingLine({ label }: { label: string }) {
  return <p role="status" className="py-3 text-xs text-text-tertiary">{label}</p>;
}

function AllowanceBar({ label, allowance }: { label: string; allowance: LeaveAllowance }) {
  const pct = allowance.total > 0 ? Math.min(100, (allowance.used / allowance.total) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-primary">{label}</span>
        <span className="font-mono text-[11px] text-text-secondary">{allowance.used}/{allowance.total} used</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
        <div className="h-full rounded-full bg-[var(--color-accent)]" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[11px] text-text-tertiary"><span className="font-mono text-text-primary">{allowance.remaining}</span> left</p>
    </div>
  );
}

type LeaveBalancePanelProps = { balance: ServerResource<LeaveBalance>; year: number; monthKey: string };

/** Leave allowance exactly as the server reports it (approved leave only). */
export function LeaveBalancePanel({ balance, year, monthKey }: LeaveBalancePanelProps) {
  const { data, error, reload } = balance;
  const thisMonth = data?.summary.monthlyBreakdown.find(m => m.month === monthKey);
  return (
    <section className={`${PANEL_CLASS} space-y-4 p-5`} aria-label="Leave balance">
      <h3 className={PANEL_TITLE_CLASS}>Leave balance, <span className="font-mono">{year}</span></h3>
      {error && <InlineError label="Leave balance could not be loaded" message={error} onRetry={reload} />}
      {!error && !data && <LoadingLine label="Loading leave balance" />}
      {data && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <AllowanceBar label="Annual leave" allowance={data.annual} />
            <AllowanceBar label="Sick leave" allowance={data.sick} />
            <AllowanceBar label="Personal leave" allowance={data.personal} />
          </div>
          <p className="text-[12px] text-text-secondary">
            Approved leave only.
            {thisMonth && (
              <> This month: <span className={`font-mono ${thisMonth.excess ? 'text-[var(--color-danger)]' : 'text-text-primary'}`}>{thisMonth.days}</span> of <span className="font-mono text-text-primary">{thisMonth.limit}</span> days.</>
            )}
          </p>
          {data.summary.salaryDeductionFlag && (
            <p role="alert" className="text-[12px] text-[var(--color-danger)]">
              Salary deduction days this year: <span className="font-mono">{data.summary.salaryDeductionDays}</span>
              {' '}(unpaid <span className="font-mono">{data.summary.unpaidLeaves}</span>, over allowance <span className="font-mono">{data.summary.excessLeaves}</span>).
            </p>
          )}
        </>
      )}
    </section>
  );
}

type LeaveRequestDialogProps = {
  onClose: () => void;
  onSubmitted?: (request: LeaveRequest) => void;
};

/** Sends a leave request to the server (POST /api/hr/leave). The server computes the day count. */
export function LeaveRequestDialog({ onClose, onSubmitted }: LeaveRequestDialogProps) {
  const { showToast } = useFeedback();
  const fieldId = useId();
  const [leaveType, setLeaveType] = useState<LeaveType>('annual');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<LeaveRequest | null>(null);

  const isRangeValid = !!startDate && !!endDate && endDate >= startDate;
  const canSubmit = isRangeValid && reason.trim().length > 0 && !isSubmitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const { data } = await hrApi.submitLeave({ type: leaveType, startDate, endDate, reason: reason.trim() });
      setSubmitted(data);
      showToast('Leave request submitted');
      onSubmitted?.(data);
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setSubmitError(message);
      showToast(`Leave request was not submitted: ${message}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-[var(--color-scrim)] p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${fieldId}-title`}
        className="w-full max-w-md overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
          <h3 id={`${fieldId}-title`} className={PANEL_TITLE_CLASS}>Apply for leave</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-lg leading-none text-text-tertiary hover:text-text-primary">✕</button>
        </div>

        {submitted ? (
          <div className="space-y-3 p-5">
            <div role="status">
              <p className="text-sm font-medium text-text-primary">Leave request submitted</p>
              <p className="mt-1 text-xs text-text-secondary">
                <span className="font-mono text-text-primary">{submitted.days}</span> {submitted.days === 1 ? 'day' : 'days'},{' '}
                <span className="font-mono">{submitted.startDate}</span> to <span className="font-mono">{submitted.endDate}</span>. Your manager will review the request.
              </p>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-xs">Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-5">
            <div>
              <label htmlFor={`${fieldId}-type`} className={FIELD_LABEL_CLASS}>Leave type</label>
              <select id={`${fieldId}-type`} value={leaveType} onChange={e => setLeaveType(e.target.value as LeaveType)} className={FIELD_CLASS}>
                {LEAVE_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${fieldId}-start`} className={FIELD_LABEL_CLASS}>First day</label>
                <input id={`${fieldId}-start`} type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={FIELD_CLASS} />
              </div>
              <div>
                <label htmlFor={`${fieldId}-end`} className={FIELD_LABEL_CLASS}>Last day</label>
                <input id={`${fieldId}-end`} type="date" value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} className={FIELD_CLASS} />
              </div>
            </div>
            {startDate && endDate && !isRangeValid && (
              <p role="alert" className="text-xs text-[var(--color-danger)]">The last day cannot be before the first day.</p>
            )}
            <div>
              <label htmlFor={`${fieldId}-reason`} className={FIELD_LABEL_CLASS}>Reason</label>
              <textarea id={`${fieldId}-reason`} value={reason} onChange={e => setReason(e.target.value)} rows={3} placeholder="Brief reason for leave" className={`${FIELD_CLASS} resize-none`} />
            </div>
            {submitError && (
              <p role="alert" className="rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger)]">
                The request was not submitted. {submitError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-xs">Cancel</button>
              <button type="submit" disabled={!canSubmit} className="btn-primary px-5 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40">
                {isSubmitting ? 'Submitting' : submitError ? 'Try again' : 'Submit request'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ── Check-in gate ────────────────────────────────────────────────────────────

type AttendancePopupProps = {
  currentUser: User;
  /** Called once the server has recorded the check-in. wasLate is the server's verdict. */
  onCheckIn: (wasLate?: boolean) => void;
};

const loadBalance = (year: number) => hrApi.myLeaveBalance(year).then(res => res.data);
const loadRecentLog = (): Promise<AttendanceLog> => hrApi.myAttendanceLog(1).then(res => res.data);

function AttendancePopup({ currentUser, onCheckIn }: AttendancePopupProps) {
  const { showToast } = useFeedback();
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [record, setRecord] = useState<AttendanceRecord | null>(null);
  const [isLeaveOpen, setIsLeaveOpen] = useState(false);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const year = currentTime.getFullYear();
  const loadYearBalance = useCallback(() => loadBalance(year), [year]);
  const balance = useServerResource(loadYearBalance, 'Leave balance could not be loaded');
  const log = useServerResource(loadRecentLog, 'Attendance history could not be loaded');

  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => () => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
  }, []);

  const handleCheckIn = async () => {
    setIsCheckingIn(true);
    setCheckInError(null);
    try {
      const { data } = await hrApi.checkIn();
      if (!isWorkedStatus(data.status)) {
        // The server returns today's existing row untouched, so an 'absent' or 'leave' row is not a check-in.
        throw new Error(`The server has today marked as ${STATUS_LABEL[data.status].toLowerCase()}, so no check-in was recorded. Ask your manager to correct it.`);
      }
      setRecord(data);
      dismissTimer.current = setTimeout(() => onCheckIn(data.status === 'late'), DISMISS_DELAY_MS);
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setCheckInError(message);
      showToast(`Check-in failed: ${message}`, 'error');
    } finally {
      setIsCheckingIn(false);
    }
  };

  const greeting = getGreeting(currentTime.getHours());
  const timeStr = currentTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  const dateStr = currentTime.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const monthKey = toDateInputValue(currentTime).slice(0, 7);
  const isLate = record?.status === 'late';
  const recentRows = log.data?.records.slice(0, RECENT_ROWS) ?? [];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-bg-primary)] p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
        <div className="border-b border-[var(--color-border)] px-6 pb-5 pt-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-text-tertiary">HR</p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[22px] font-semibold leading-tight tracking-tight text-text-primary">{greeting}, {currentUser.name}</h2>
              <p className="mt-1 text-[13px] text-text-secondary">Check in to start your work day.</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[26px] font-medium leading-tight text-text-primary">{timeStr}</p>
              <p className="text-[12px] text-text-tertiary">{dateStr}</p>
            </div>
          </div>
        </div>

        <div className="space-y-5 px-6 py-5">
          {record ? (
            <div
              role="status"
              className={`rounded-lg px-4 py-3 ${isLate ? 'bg-[var(--color-warning-light)] text-[var(--color-warning)]' : 'bg-[var(--color-success-light)] text-[var(--color-success)]'}`}
            >
              <p className="text-sm font-medium">{isLate ? 'Checked in, recorded as late' : 'Checked in'}</p>
              <p className="mt-0.5 text-xs">Recorded on the server at <span className="font-mono">{formatTime(record.checkIn)}</span>.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleCheckIn}
                disabled={isCheckingIn}
                className="inline-flex h-11 items-center justify-center rounded-md bg-[var(--color-accent)] px-8 text-sm font-medium text-[var(--color-bg-secondary)] hover:bg-[var(--color-accent-dark)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCheckingIn ? 'Recording check-in' : checkInError ? 'Try again' : 'Check in now'}
              </button>
              {checkInError && (
                <p role="alert" className="rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger)]">
                  You are not checked in. {checkInError}
                </p>
              )}
            </div>
          )}

          {record && currentUser.target ? (
            <div className={`${PANEL_CLASS} flex items-center justify-between p-4`}>
              <span className="text-xs text-text-secondary">Monthly collection target</span>
              <span className="font-mono text-sm font-medium text-text-primary">AED {currentUser.target.toLocaleString()}</span>
            </div>
          ) : null}

          <LeaveBalancePanel balance={balance} year={year} monthKey={monthKey} />

          <section className={`${PANEL_CLASS} overflow-hidden`} aria-label="Recent attendance">
            <h3 className={`${PANEL_TITLE_CLASS} border-b border-[var(--color-border)] px-4 py-2.5`}>Recent attendance</h3>
            {log.error && <div className="p-3"><InlineError label="Attendance history could not be loaded" message={log.error} onRetry={log.reload} /></div>}
            {!log.error && !log.data && <div className="px-4"><LoadingLine label="Loading attendance history" /></div>}
            {log.data && recentRows.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-text-tertiary">No attendance recorded yet.</p>
            )}
            {recentRows.length > 0 && (
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th scope="col" className={TH_CLASS}>Date</th>
                    <th scope="col" className={TH_CLASS}>Check-in</th>
                    <th scope="col" className={TH_CLASS}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {recentRows.map(row => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 text-text-secondary">{formatDay(row.date)}</td>
                      <td className="px-3 py-2 font-mono text-text-primary">{checkInTimeOf(row) ?? '—'}</td>
                      <td className="px-3 py-2"><span className={`inline-block px-2 py-0.5 text-[11px] ${STATUS_PILL[row.status]}`}>{STATUS_LABEL[row.status]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <div>
            <button type="button" onClick={() => setIsLeaveOpen(true)} className="btn-secondary px-4 py-2 text-xs">Apply for leave</button>
          </div>
        </div>
      </div>

      {isLeaveOpen && <LeaveRequestDialog onClose={() => setIsLeaveOpen(false)} />}
    </div>
  );
}

export default AttendancePopup;
