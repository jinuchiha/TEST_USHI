import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role, LoginRecord } from '../../types';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ────────────────────────────────────────────────────────────────────
interface DailySummary {
  userId: string;
  userName: string;
  date: string;
  firstSeen?: string;
  lastSeen?: string;
  actions: number;
  cases: number;
  hoursActive: number;
}

interface OfficerActivityLogProps {
  users: User[];
  cases: EnrichedCase[];
  loginHistory: LoginRecord[];
  currentUser: User;
}

// Live status and WFH used to be read from the `rv_presence` localStorage key. That key is written by
// Team floor in one browser only, so on a manager's device it never held other people's presence and
// every officer showed as offline. Those columns were removed instead of showing a status that is not real.

const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const TH_CLASS = 'px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary';

const OfficerActivityLog: React.FC<OfficerActivityLogProps> = ({ users, cases, loginHistory, currentUser }) => {
  const [filterDate, setFilterDate] = useState(new Date().toISOString().split('T')[0]);
  const [filterUserId, setFilterUserId] = useState<string>('all');
  const [filterRole, setFilterRole] = useState<string>('all');
  const [search, setSearch] = useState('');

  // ── Daily summaries: login history + logged case actions ─────────────────
  const summaries = useMemo<DailySummary[]>(() => {
    const targetDate = filterDate;

    return users
      .filter(u => u.role !== Role.ADMIN || currentUser.role === Role.ADMIN || currentUser.role === Role.CEO)
      .map(u => {
        const userLogins = loginHistory
          .filter(l => l.userId === u.id && l.timestamp.startsWith(targetDate))
          .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

        const userActions = cases.flatMap(c =>
          (c.history || []).filter(h => h.officerId === u.id && h.timestamp.startsWith(targetDate))
        );

        const userCaseIds = new Set(userActions.map(a => a.caseId));

        const firstSeen = userLogins[0]?.timestamp;
        const lastAction = [...userActions].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
        const lastSeen = lastAction?.timestamp || userLogins[userLogins.length - 1]?.timestamp;

        let hoursActive = 0;
        if (firstSeen && lastSeen) {
          hoursActive = (new Date(lastSeen).getTime() - new Date(firstSeen).getTime()) / 3600000;
        }

        return {
          userId: u.id,
          userName: u.name,
          date: targetDate,
          firstSeen,
          lastSeen,
          actions: userActions.length,
          cases: userCaseIds.size,
          hoursActive: Math.max(0, Math.round(hoursActive * 10) / 10),
        };
      });
  }, [users, cases, loginHistory, filterDate, currentUser.role]);

  const filtered = useMemo(() => {
    return summaries.filter(s => {
      if (filterUserId !== 'all' && s.userId !== filterUserId) return false;
      if (filterRole !== 'all') {
        const u = users.find(x => x.id === s.userId);
        if (u?.role !== filterRole) return false;
      }
      if (search && !s.userName.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [summaries, filterUserId, filterRole, search, users]);

  const stats = useMemo(() => {
    return {
      totalUsers: summaries.length,
      usersWithActions: summaries.filter(s => s.actions > 0).length,
      totalActions: summaries.reduce((s, x) => s + x.actions, 0),
      totalCases: summaries.reduce((s, x) => s + x.cases, 0),
    };
  }, [summaries]);

  const fmtTime = (iso?: string) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  // ── Per-officer activity timeline (when selected) ────────────────────────
  const [drilldownUserId, setDrilldownUserId] = useState<string | null>(null);
  const drilldownActions = useMemo(() => {
    if (!drilldownUserId) return [];
    return cases.flatMap(c => (c.history || [])
      .filter(h => h.officerId === drilldownUserId && h.timestamp.startsWith(filterDate))
      .map(h => ({ ...h, caseInfo: c })))
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }, [drilldownUserId, cases, filterDate]);

  // Permission check after all hooks (rules of hooks) — Manager + Admin + CEO only
  if (currentUser.role === Role.OFFICER || currentUser.role === Role.FINANCE) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-12 text-center">
        <p className="text-[13px] text-text-secondary">This screen is for managers, admins and the CEO.</p>
      </div>
    );
  }

  const hasLoginRecords = loginHistory.length > 0;

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Officer activity log"
        meta="Actions logged on cases, per person, for the selected day."
        actions={
          <input
            type="date"
            value={filterDate}
            onChange={e => setFilterDate(e.target.value)}
            aria-label="Day"
            className={`${FIELD_CLASS} font-mono`}
          />
        }
      />

      <p className="text-[12px] text-text-tertiary">
        Live online status and WFH are not shown: presence is kept in each person's own browser and is not sent to the server.
        {!hasLoginRecords && ' No login records are loaded, so first login and hours between first login and last action are blank.'}
      </p>

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4`}>
        <KpiCell label="People" value={stats.totalUsers} />
        <KpiCell label="People with actions" value={stats.usersWithActions} />
        <KpiCell label="Actions logged" value={stats.totalActions} />
        <KpiCell label="Cases touched" value={stats.totalCases} sub="Summed per person" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name" aria-label="Search by name" className={`${FIELD_CLASS} min-w-[200px] flex-1`} />
        <select value={filterRole} onChange={e => setFilterRole(e.target.value)} aria-label="Role" className={FIELD_CLASS}>
          <option value="all">All roles</option>
          {Object.values(Role).filter(r => r !== Role.ADMIN || currentUser.role === Role.ADMIN || currentUser.role === Role.CEO).map(r => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select value={filterUserId} onChange={e => setFilterUserId(e.target.value)} aria-label="Person" className={FIELD_CLASS}>
          <option value="all">All people</option>
          {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className={`overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] ${drilldownUserId ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-[var(--color-bg-tertiary)]">
                  <th className={TH_CLASS}>Person</th>
                  <th className={TH_CLASS}>First login</th>
                  <th className={TH_CLASS}>Last action or login</th>
                  <th className={TH_CLASS}>Hours between</th>
                  <th className={TH_CLASS}>Actions</th>
                  <th className={TH_CLASS}>Cases</th>
                  <th className={TH_CLASS}><span className="sr-only">Timeline</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-[13px] text-text-secondary">No one matches these filters.</td></tr>
                ) : filtered.map(s => {
                  const u = users.find(x => x.id === s.userId);
                  const isOpen = drilldownUserId === s.userId;
                  return (
                    <tr key={s.userId} className={`border-t border-[var(--color-border)] ${isOpen ? 'bg-[var(--color-bg-tertiary)]' : ''}`}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-text-primary">{s.userName}</p>
                        <p className="text-[12px] text-text-tertiary">{u?.role || ''}</p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-text-secondary">{fmtTime(s.firstSeen)}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-text-secondary">{fmtTime(s.lastSeen)}</td>
                      <td className="px-4 py-2.5 font-mono text-text-primary">{s.firstSeen && s.lastSeen ? `${s.hoursActive}h` : '—'}</td>
                      <td className="px-4 py-2.5 font-mono text-text-primary">{s.actions}</td>
                      <td className="px-4 py-2.5 font-mono text-text-primary">{s.cases}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" aria-expanded={isOpen} onClick={() => setDrilldownUserId(isOpen ? null : s.userId)} className="text-[13px] text-text-primary hover:underline">
                          {isOpen ? 'Close' : 'Timeline'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {drilldownUserId && (
          <div className="flex max-h-[70vh] flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
            <div className="border-b border-[var(--color-border)] px-4 py-3">
              <p className="text-[14px] font-semibold text-text-primary">Timeline</p>
              <p className="text-[12px] text-text-tertiary">
                {users.find(u => u.id === drilldownUserId)?.name} · <span className="font-mono">{filterDate}</span>
              </p>
            </div>
            <div className="flex-1 divide-y divide-[var(--color-border)] overflow-y-auto">
              {drilldownActions.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-text-tertiary">No actions logged on this day.</p>
              ) : drilldownActions.map(a => (
                <div key={a.id} className="px-4 py-2.5 text-[13px]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-text-primary">{a.type}</span>
                    <span className="font-mono text-[12px] text-text-tertiary">{fmtTime(a.timestamp)}</span>
                  </div>
                  <p className="text-text-secondary">
                    {a.caseInfo.debtor.name} · <span className="font-mono text-[12px]">{a.caseInfo.loan.accountNumber}</span>
                  </p>
                  {a.notes && <p className="mt-0.5 text-[12px] text-text-tertiary">{a.notes.slice(0, 100)}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OfficerActivityLog;
