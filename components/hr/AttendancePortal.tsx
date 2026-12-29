import React, { useCallback, useEffect, useState } from 'react';
import { User, Role } from '../../types';
import { hrApi } from '../../src/api/hr.api';
import type { AttendanceRecord, LeaveRequest, LeaveStatus } from '../../src/api/hr.api';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar } from '../shared/TabBar';
import type { TabItem } from '../shared/TabBar';
import {
  LEAVE_TYPES, STATUS_LABEL, STATUS_PILL, checkInTimeOf, formatDay, formatHours, formatTime, getErrorMessage,
  isWorkedStatus, toDateInputValue, useServerResource,
} from '../../hooks/useAttendance';
import { InlineError, LeaveBalancePanel, LeaveRequestDialog, LoadingLine } from './AttendancePopup';

// Attendance and leave live on the server (src/api/hr.api.ts). Nothing here reads or writes localStorage.

type Props = {
  currentUser: User;
  allUsers?: User[];
};

type TabId = 'mine' | 'leave' | 'team';
type LeaveFilter = LeaveStatus | 'all';

const PAGE_SIZE = 30; // server page size for /attendance/my-log
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_TITLE_CLASS = 'text-sm font-semibold text-text-primary';
const TH_CLASS = 'px-3 py-2.5 text-left text-[12px] font-medium text-text-tertiary bg-[var(--color-bg-tertiary)]';
const TD_CLASS = 'px-3 py-2.5';
const FIELD_LABEL_CLASS = 'mb-1 block text-xs font-medium text-text-secondary';
const FIELD_CLASS = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2 py-1.5 text-xs text-text-primary';
const EMPTY_CLASS = 'px-4 py-10 text-center text-sm text-text-tertiary';

const LEAVE_STATUS_PILL: Record<LeaveStatus, string> = {
  pending: 'pill-warning',
  approved: 'pill-success',
  rejected: 'pill-danger',
};
const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const leaveTypeLabel = (type: string) => LEAVE_TYPES.find(t => t.id === type)?.label ?? type;

const loadStatus = () => hrApi.myCheckInStatus().then(res => res.data);
const loadSnapshot = () => hrApi.todaySnapshot().then(res => res.data);

function StatusPill({ status }: { status: AttendanceRecord['status'] }) {
  return <span className={`inline-block px-2 py-0.5 text-[11px] ${STATUS_PILL[status]}`}>{STATUS_LABEL[status]}</span>;
}

function RecordsTable({ records, emptyText }: { records: AttendanceRecord[]; emptyText: string }) {
  if (records.length === 0) return <p className={EMPTY_CLASS}>{emptyText}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr>
            <th scope="col" className={TH_CLASS}>Date</th>
            <th scope="col" className={TH_CLASS}>Status</th>
            <th scope="col" className={TH_CLASS}>Check-in</th>
            <th scope="col" className={TH_CLASS}>Check-out</th>
            <th scope="col" className={`${TH_CLASS} !text-right`}>Hours</th>
            <th scope="col" className={`${TH_CLASS} !text-right`}>Overtime</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-border)]">
          {records.map(r => (
            <tr key={r.id}>
              <td className={`${TD_CLASS} whitespace-nowrap text-text-primary`}>
                {formatDay(r.date)} <span className="ml-1 font-mono text-[11px] text-text-tertiary">{r.date}</span>
              </td>
              <td className={TD_CLASS}><StatusPill status={r.status} /></td>
              <td className={`${TD_CLASS} font-mono text-text-primary`}>{checkInTimeOf(r) ?? '—'}</td>
              <td className={`${TD_CLASS} font-mono text-text-primary`}>{isWorkedStatus(r.status) && r.checkOut ? formatTime(r.checkOut) : '—'}</td>
              <td className={`${TD_CLASS} text-right font-mono text-text-primary`}>{formatHours(r.hoursWorked)}</td>
              <td className={`${TD_CLASS} text-right font-mono text-text-primary`}>{formatHours(r.overtimeHours)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── My attendance ────────────────────────────────────────────────────────────

function MyAttendance({ currentUser }: { currentUser: User }) {
  const { showToast } = useFeedback();
  const [now, setNow] = useState(() => new Date());
  const [page, setPage] = useState(1);
  const [pendingAction, setPendingAction] = useState<'in' | 'out' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const status = useServerResource(loadStatus, "Today's attendance could not be loaded");
  const loadLog = useCallback(() => hrApi.myAttendanceLog(page).then(res => res.data), [page]);
  const log = useServerResource(loadLog, 'Attendance history could not be loaded');

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const record = status.data?.record ?? null;
  const isCheckedIn = !!status.data?.checkedIn && !!record;
  const hasCheckedOut = isCheckedIn && !!record?.checkOut;
  const { setData: setStatus } = status;
  const { reload: reloadLog } = log;

  const runAction = async (kind: 'in' | 'out') => {
    setPendingAction(kind);
    setActionError(null);
    try {
      const { data } = kind === 'in' ? await hrApi.checkIn() : await hrApi.checkOut();
      if (kind === 'in' && !isWorkedStatus(data.status)) {
        throw new Error(`The server has today marked as ${STATUS_LABEL[data.status].toLowerCase()}, so no check-in was recorded. Ask your manager to correct it.`);
      }
      setStatus({ checkedIn: true, record: data });
      showToast(kind === 'in' ? 'Checked in' : 'Checked out');
      reloadLog();
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      const label = kind === 'in' ? 'Check-in failed' : 'Check-out failed';
      setActionError(`${label}. ${message}`);
      showToast(`${label}: ${message}`, 'error');
    } finally {
      setPendingAction(null);
    }
  };

  const elapsedMins = record && isCheckedIn && !hasCheckedOut
    ? Math.max(0, Math.round((now.getTime() - new Date(record.checkIn).getTime()) / 60000))
    : 0;
  const summary = log.data?.summary;
  const records = log.data?.records ?? [];

  return (
    <div className="space-y-5">
      <section className={`${PANEL_CLASS} p-5`} aria-label="Today">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[30px] font-medium leading-tight text-text-primary">
              {now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              {' · '}<span className="font-medium text-text-primary">{currentUser.name}</span>
              {currentUser.agentCode && <span className="ml-2 font-mono text-text-tertiary">{currentUser.agentCode}</span>}
            </p>
          </div>

          <div className="min-w-[220px] flex-1 sm:max-w-sm">
            {status.error && <InlineError label="Today's attendance could not be loaded" message={status.error} onRetry={status.reload} />}
            {!status.error && !status.data && <LoadingLine label="Loading today's attendance" />}
            {status.data && !isCheckedIn && (
              <div className="space-y-2">
                <p className="text-xs text-text-secondary">
                  {record ? <>Today is marked as <StatusPill status={record.status} /></> : 'You have not checked in today.'}
                </p>
                <button type="button" onClick={() => runAction('in')} disabled={pendingAction !== null} className="btn-primary px-6 py-2 text-sm disabled:opacity-50">
                  {pendingAction === 'in' ? 'Recording check-in' : 'Check in'}
                </button>
              </div>
            )}
            {isCheckedIn && record && (
              <div className="space-y-2">
                <p className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                  <StatusPill status={record.status} />
                  <span>In <span className="font-mono text-text-primary">{formatTime(record.checkIn)}</span></span>
                  {record.checkOut && <span>Out <span className="font-mono text-text-primary">{formatTime(record.checkOut)}</span></span>}
                </p>
                {hasCheckedOut ? (
                  <p className="text-xs text-text-secondary">Hours worked <span className="font-mono text-text-primary">{formatHours(record.hoursWorked)}</span></p>
                ) : (
                  <>
                    <p className="text-xs text-text-secondary">
                      On duty <span className="font-mono text-text-primary">{Math.floor(elapsedMins / 60)}h {elapsedMins % 60}m</span>
                    </p>
                    <button type="button" onClick={() => runAction('out')} disabled={pendingAction !== null} className="btn-secondary px-6 py-2 text-sm disabled:opacity-50">
                      {pendingAction === 'out' ? 'Recording check-out' : 'Check out'}
                    </button>
                  </>
                )}
              </div>
            )}
            {actionError && <p role="alert" className="mt-2 rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger)]">{actionError}</p>}
          </div>
        </div>
      </section>

      {summary && (
        <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-4`}>
          <KpiCell label="Days present (all time)" value={summary.totalPresent} />
          <KpiCell label="Of which late" value={summary.totalLate} tone={summary.totalLate > 0 ? 'warn' : undefined} />
          <KpiCell label="Days absent" value={summary.totalAbsent} tone={summary.totalAbsent > 0 ? 'bad' : undefined} />
          <KpiCell label="Hours worked" value={summary.totalHours > 0 ? `${summary.totalHours}h` : '—'} />
        </div>
      )}

      <section className={`${PANEL_CLASS} overflow-hidden`} aria-label="My attendance history">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5">
          <h3 className={PANEL_TITLE_CLASS}>My attendance history</h3>
          <div className="flex items-center gap-2 text-xs text-text-secondary">
            <button type="button" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-40">Newer</button>
            <span>Page <span className="font-mono text-text-primary">{page}</span></span>
            <button type="button" onClick={() => setPage(p => p + 1)} disabled={records.length < PAGE_SIZE} className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-40">Older</button>
          </div>
        </div>
        {log.error && <div className="p-3"><InlineError label="Attendance history could not be loaded" message={log.error} onRetry={log.reload} /></div>}
        {!log.error && !log.data && <div className="px-4"><LoadingLine label="Loading attendance history" /></div>}
        {log.data && <RecordsTable records={records} emptyText={page === 1 ? 'No attendance recorded yet.' : 'No older records.'} />}
      </section>
    </div>
  );
}

// ── Leave ────────────────────────────────────────────────────────────────────

type LeaveRequestsProps = { canDecide: boolean; viewerId: string; refreshKey: number; onDecided: () => void };

function LeaveRequests({ canDecide, viewerId, refreshKey, onDecided }: LeaveRequestsProps) {
  const { showToast, confirm } = useFeedback();
  const [filter, setFilter] = useState<LeaveFilter>('pending');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const loadRequests = useCallback(() => hrApi.listLeave(filter === 'all' ? undefined : filter).then(res => res.data), [filter]);
  const requests = useServerResource(loadRequests, 'Leave requests could not be loaded');
  const { reload } = requests;

  // A request submitted from this page bumps refreshKey: fetch the list again.
  useEffect(() => {
    if (refreshKey > 0) reload();
  }, [refreshKey, reload]);

  const decide = async (request: LeaveRequest, approved: boolean) => {
    const who = request.user?.name ?? 'this employee';
    const isConfirmed = await confirm({
      title: approved ? 'Approve leave request' : 'Reject leave request',
      message: `${who}: ${leaveTypeLabel(request.type)} leave, ${request.startDate} to ${request.endDate} (${request.days} ${request.days === 1 ? 'day' : 'days'}).`,
      confirmText: approved ? 'Approve' : 'Reject',
      isDestructive: !approved,
    });
    if (!isConfirmed) return;
    setDecidingId(request.id);
    try {
      await hrApi.approveLeave(request.id, approved);
      showToast(approved ? 'Leave approved' : 'Leave rejected');
      reload();
      onDecided();
    } catch (err: unknown) {
      showToast(`Decision was not saved: ${getErrorMessage(err)}`, 'error');
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <section className={`${PANEL_CLASS} overflow-hidden`} aria-label="Leave requests">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-2.5">
        <h3 className={PANEL_TITLE_CLASS}>Team leave requests</h3>
        <label className="flex items-center gap-2 text-xs text-text-secondary">
          Status
          <select value={filter} onChange={e => setFilter(e.target.value as LeaveFilter)} className={FIELD_CLASS}>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>
      {requests.error && <div className="p-3"><InlineError label="Leave requests could not be loaded" message={requests.error} onRetry={requests.reload} /></div>}
      {!requests.error && !requests.data && <div className="px-4"><LoadingLine label="Loading leave requests" /></div>}
      {requests.data && requests.data.length === 0 && (
        <p className={EMPTY_CLASS}>{filter === 'all' ? 'No leave requests.' : `No ${filter} leave requests.`}</p>
      )}
      {requests.data && requests.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th scope="col" className={TH_CLASS}>Employee</th>
                <th scope="col" className={TH_CLASS}>Type</th>
                <th scope="col" className={TH_CLASS}>Dates</th>
                <th scope="col" className={`${TH_CLASS} !text-right`}>Days</th>
                <th scope="col" className={`${TH_CLASS} min-w-[180px]`}>Reason</th>
                <th scope="col" className={TH_CLASS}>Status</th>
                {canDecide && <th scope="col" className={TH_CLASS}>Decision</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {requests.data.map(r => (
                <tr key={r.id}>
                  <td className={`${TD_CLASS} font-medium text-text-primary`}>{r.user?.name ?? '—'}</td>
                  <td className={`${TD_CLASS} text-text-secondary`}>{leaveTypeLabel(r.type)}</td>
                  <td className={`${TD_CLASS} whitespace-nowrap font-mono text-text-primary`}>{r.startDate} to {r.endDate}</td>
                  <td className={`${TD_CLASS} text-right font-mono text-text-primary`}>{r.days}</td>
                  <td className={`${TD_CLASS} text-text-secondary`}>{r.reason}</td>
                  <td className={TD_CLASS}><span className={`inline-block px-2 py-0.5 text-[11px] ${LEAVE_STATUS_PILL[r.status]}`}>{LEAVE_STATUS_LABEL[r.status]}</span></td>
                  {canDecide && (
                    <td className={`${TD_CLASS} whitespace-nowrap`}>
                      {r.status === 'pending' && r.userId === viewerId ? (
                        <span className="text-text-tertiary">Your own request</span>
                      ) : r.status === 'pending' ? (
                        <span className="flex gap-2">
                          <button type="button" disabled={decidingId !== null} onClick={() => decide(r, true)} aria-label={`Approve leave for ${r.user?.name ?? 'employee'}`} className="btn-primary px-2.5 py-1 text-[11px] disabled:opacity-40">Approve</button>
                          <button type="button" disabled={decidingId !== null} onClick={() => decide(r, false)} aria-label={`Reject leave for ${r.user?.name ?? 'employee'}`} className="btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40">Reject</button>
                        </span>
                      ) : <span className="text-text-tertiary">—</span>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Team (manager, admin, CEO) ───────────────────────────────────────────────

function TeamToday() {
  const snapshot = useServerResource(loadSnapshot, "Today's team attendance could not be loaded");
  const { data } = snapshot;
  return (
    <section className="space-y-3" aria-label="Team today">
      {snapshot.error && <InlineError label="Today's team attendance could not be loaded" message={snapshot.error} onRetry={snapshot.reload} />}
      {!snapshot.error && !data && <LoadingLine label="Loading today's team attendance" />}
      {data && (
        <>
          <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-5`}>
            <KpiCell label="Active employees" value={data.totalEmployees} />
            <KpiCell label="Present today" value={data.present} />
            <KpiCell label="Of which late" value={data.late} tone={data.late > 0 ? 'warn' : undefined} />
            <KpiCell label="On leave" value={data.onLeave} />
            <KpiCell label="Not checked in" value={data.absent} tone={data.absent > 0 ? 'bad' : undefined} />
          </div>
          <div className={`${PANEL_CLASS} overflow-hidden`}>
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5">
              <h3 className={PANEL_TITLE_CLASS}>Today</h3>
              <button type="button" onClick={snapshot.reload} className="btn-secondary px-2.5 py-1 text-xs">Refresh</button>
            </div>
            {data.employees.length === 0 ? <p className={EMPTY_CLASS}>No active employees.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th scope="col" className={TH_CLASS}>Employee</th>
                      <th scope="col" className={TH_CLASS}>Role</th>
                      <th scope="col" className={TH_CLASS}>Status</th>
                      <th scope="col" className={TH_CLASS}>Check-in</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {data.employees.map(e => (
                      <tr key={e.id}>
                        <td className={`${TD_CLASS} font-medium text-text-primary`}>{e.name}</td>
                        <td className={`${TD_CLASS} text-text-secondary`}>{e.role}</td>
                        <td className={TD_CLASS}><StatusPill status={e.status} /></td>
                        <td className={`${TD_CLASS} font-mono text-text-primary`}>{e.checkIn && isWorkedStatus(e.status) ? formatTime(e.checkIn) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function EmployeeMonth({ userId, month }: { userId: string; month: string }) {
  const [year, monthNumber] = month.split('-').map(Number);
  const loadMonth = useCallback(() => hrApi.monthlyAttendance(userId, year, monthNumber).then(res => res.data), [userId, year, monthNumber]);
  const monthly = useServerResource(loadMonth, 'Monthly attendance could not be loaded');
  const s = monthly.data?.summary;
  return (
    <>
      {monthly.error && <div className="p-3"><InlineError label="Monthly attendance could not be loaded" message={monthly.error} onRetry={monthly.reload} /></div>}
      {!monthly.error && !monthly.data && <div className="px-4"><LoadingLine label="Loading monthly attendance" /></div>}
      {monthly.data && s && (
        <>
          <div className={`${KPI_GRID_CLASS} grid-cols-2 rounded-none border-x-0 sm:grid-cols-3 lg:grid-cols-6`}>
            <KpiCell label="Working days" value={s.workingDays} />
            <KpiCell label="Present" value={s.presentDays} sub={`${s.attendancePct}% of working days`} />
            <KpiCell label="Of which late" value={s.lateDays} tone={s.lateDays > 0 ? 'warn' : undefined} />
            <KpiCell label="On leave" value={s.leaveDays} />
            <KpiCell label="Hours" value={s.totalHours > 0 ? `${s.totalHours}h` : '—'} />
            <KpiCell label="Overtime" value={s.totalOvertime > 0 ? `${s.totalOvertime}h` : '—'} />
          </div>
          <RecordsTable records={monthly.data.records} emptyText="No attendance recorded for this month." />
        </>
      )}
    </>
  );
}

function TeamMonthly({ users }: { users: User[] }) {
  const [userId, setUserId] = useState('');
  const [month, setMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7));
  return (
    <section className={`${PANEL_CLASS} overflow-hidden`} aria-label="Monthly attendance by employee">
      <div className="flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <h3 className={`${PANEL_TITLE_CLASS} mr-auto`}>Monthly attendance by employee</h3>
        <label className="text-xs">
          <span className={FIELD_LABEL_CLASS}>Employee</span>
          <select value={userId} onChange={e => setUserId(e.target.value)} className={FIELD_CLASS}>
            <option value="">Choose an employee</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <label className="text-xs">
          <span className={FIELD_LABEL_CLASS}>Month</span>
          <input type="month" value={month} onChange={e => setMonth(e.target.value)} className={FIELD_CLASS} />
        </label>
      </div>
      {userId && /^\d{4}-\d{2}$/.test(month)
        ? <EmployeeMonth userId={userId} month={month} />
        : <p className={EMPTY_CLASS}>Choose an employee and a month.</p>}
    </section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

function AttendancePortal({ currentUser, allUsers = [] }: Props) {
  // Mirrors the server guards: Manager/CEO read team data (Admin counts as Manager); only Manager/Admin decide leave.
  const role = currentUser.role as Role;
  const canViewTeam = [Role.MANAGER, Role.ADMIN, Role.CEO].includes(role);
  const canDecideLeave = [Role.MANAGER, Role.ADMIN].includes(role);

  const [activeTab, setActiveTab] = useState<TabId>('mine');
  const [isLeaveOpen, setIsLeaveOpen] = useState(false);
  const [leaveRefreshKey, setLeaveRefreshKey] = useState(0);

  const year = new Date().getFullYear();
  const monthKey = toDateInputValue(new Date()).slice(0, 7);
  const loadBalance = useCallback(() => hrApi.myLeaveBalance(year).then(res => res.data), [year]);
  const balance = useServerResource(loadBalance, 'Leave balance could not be loaded', activeTab === 'leave');
  const { reload: reloadBalance } = balance;

  const tabs: TabItem<TabId>[] = [
    { id: 'mine', label: 'My attendance' },
    { id: 'leave', label: 'Leave' },
    ...(canViewTeam ? [{ id: 'team' as const, label: 'Team' }] : []),
  ];

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="HR"
        title="Attendance"
        actions={<HeaderButton onClick={() => setIsLeaveOpen(true)}>Apply for leave</HeaderButton>}
      >
        <TabBar<TabId> tabs={tabs} active={activeTab} onChange={setActiveTab} label="Attendance sections" />
      </PageHeader>

      <div className="flex-1 space-y-5 pt-5">
        {activeTab === 'mine' && <MyAttendance currentUser={currentUser} />}

        {activeTab === 'leave' && (
          <>
            <LeaveBalancePanel balance={balance} year={year} monthKey={monthKey} />
            {canViewTeam
              ? <LeaveRequests canDecide={canDecideLeave} viewerId={currentUser.id} refreshKey={leaveRefreshKey} onDecided={reloadBalance} />
              : <p className="text-[12px] text-text-tertiary">Your own requests cannot be listed here yet. Your manager sees and decides them; approved leave appears in the balance above and in your attendance history.</p>}
          </>
        )}

        {activeTab === 'team' && canViewTeam && (
          <>
            <TeamToday />
            <TeamMonthly users={allUsers} />
          </>
        )}
      </div>

      {isLeaveOpen && (
        <LeaveRequestDialog
          onClose={() => setIsLeaveOpen(false)}
          onSubmitted={() => setLeaveRefreshKey(k => k + 1)}
        />
      )}
    </div>
  );
}

export default AttendancePortal;
