import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { User, EnrichedCase, CRMStatus } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Props {
  currentUser: User;
  /** Live cases from the server (App state). The screen shows nothing until these arrive. */
  cases: EnrichedCase[];
}

type TaskPriority = 'Critical' | 'High' | 'Medium' | 'Low';

interface DailyTask {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  caseId: string;
  debtorName: string;
  completed: boolean;
  category: 'ptp' | 'callback' | 'new_case' | 'stale' | 'email' | 'follow_up';
}

interface DailyStats {
  casesWorked: number;
  callsMade: number;
  ptpsSet: number;
  amountCollected: number;
}

interface StreakDay {
  date: string;
  label: string;
  met: boolean;
  /** False when nothing at all was recorded that day: an unrecorded day is not a missed day. */
  hasRecord: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const getTodayKey = (): string => new Date().toISOString().split('T')[0];

const getDayOfWeek = (dateStr: string): string => {
  const d = new Date(dateStr + 'T00:00:00');
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
};

const formatDate = (dateStr: string): string => {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

const daysBetween = (dateA: string, dateB: string): number => {
  const a = new Date(dateA).getTime();
  const b = new Date(dateB).getTime();
  return Math.floor(Math.abs(a - b) / (1000 * 60 * 60 * 24));
};

const getDateNDaysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
};

const getWeekDates = (): string[] => {
  const today = new Date();
  const dayOfWeek = today.getDay();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((dayOfWeek + 6) % 7));
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    dates.push(d.toISOString().split('T')[0]);
  }
  return dates;
};

const loadCallbacks = (officerId: string): any[] => {
  try {
    const s = localStorage.getItem('rv_callbacks');
    const all = s ? JSON.parse(s) : [];
    return all.filter((cb: any) => cb.officerId === officerId);
  } catch {
    return [];
  }
};

const loadDailyStats = (date: string, officerId: string): DailyStats => {
  try {
    const s = localStorage.getItem(`rv_daily_stats_${date}_${officerId}`);
    if (s) return JSON.parse(s);
  } catch { /* empty */ }
  return { casesWorked: 0, callsMade: 0, ptpsSet: 0, amountCollected: 0 };
};

const saveDailyStats = (date: string, officerId: string, stats: DailyStats) => {
  try {
    localStorage.setItem(`rv_daily_stats_${date}_${officerId}`, JSON.stringify(stats));
  } catch { /* empty */ }
};

// ─── Task Generation ──────────────────────────────────────────────────────────

const generateDailyTasks = (officerId: string, cases: EnrichedCase[]): DailyTask[] => {
  const callbacks = loadCallbacks(officerId);
  const today = getTodayKey();
  const tasks: DailyTask[] = [];
  let taskId = 1;

  // 1. PTP cases — promises due today or overdue
  const ptpCases = cases.filter(c =>
    c.crmStatus === CRMStatus.PTP && c.history.some(h => h.promisedDate)
  );
  for (const c of ptpCases.slice(0, 3)) {
    const ptpAction = c.history.find(h => h.promisedDate);
    const promisedDate = ptpAction?.promisedDate?.split('T')[0] || '';
    const isOverdue = promisedDate <= today;
    tasks.push({
      id: `task-${today}-${taskId++}`,
      title: `Follow up with ${c.debtor.name}`,
      description: isOverdue
        ? `PTP of ${formatCurrency(ptpAction?.promisedAmount || 0, c.loan.currency)} was due ${promisedDate} — confirm payment`
        : `PTP of ${formatCurrency(ptpAction?.promisedAmount || 0, c.loan.currency)} due today — confirm payment`,
      priority: isOverdue ? 'Critical' : 'High',
      caseId: c.id,
      debtorName: c.debtor.name,
      completed: false,
      category: 'ptp',
    });
  }

  // 2. Callbacks scheduled
  const todayCallbacks = callbacks.filter((cb: any) => {
    const cbDate = cb.callbackTime?.split('T')[0] || '';
    return cbDate <= today;
  });
  for (const cb of todayCallbacks.slice(0, 2)) {
    tasks.push({
      id: `task-${today}-${taskId++}`,
      title: `Call back ${cb.debtorName}`,
      description: cb.note || 'Scheduled callback — follow up on previous conversation',
      priority: 'High',
      caseId: cb.caseId,
      debtorName: cb.debtorName,
      completed: false,
      category: 'callback',
    });
  }

  // 3. New / Re-assigned cases
  const newCases = cases.filter(c =>
    c.statusCode === 'NEW' || c.statusCode === 'RE-ASSIGN' || c.statusCode === 'FRESHCASE'
  );
  for (const c of newCases.slice(0, 2)) {
    tasks.push({
      id: `task-${today}-${taskId++}`,
      title: `Attempt new case: ${c.debtor.name}`,
      description: `${c.loan.bank} — ${c.loan.product} — O/S ${formatCurrency(c.loan.currentBalance, c.loan.currency)}`,
      priority: 'Medium',
      caseId: c.id,
      debtorName: c.debtor.name,
      completed: false,
      category: 'new_case',
    });
  }

  // 4. Stale cases — no contact for 3+ days (excluding closed/withdrawn)
  const staleCases = cases.filter(c => {
    if (c.crmStatus === CRMStatus.CLOSED || c.crmStatus === CRMStatus.WITHDRAWN || c.crmStatus === CRMStatus.NIP) return false;
    const lastContact = c.lastContactDate?.split('T')[0] || c.creationDate?.split('T')[0] || '';
    return daysBetween(lastContact, today) >= 3;
  });
  for (const c of staleCases.slice(0, 2)) {
    const daysSince = daysBetween(c.lastContactDate?.split('T')[0] || today, today);
    tasks.push({
      id: `task-${today}-${taskId++}`,
      title: `Update stale case: ${c.debtor.name}`,
      description: `No contact for ${daysSince} days — ${c.loan.bank}, status: ${c.crmStatus}`,
      priority: daysSince >= 7 ? 'High' : 'Medium',
      caseId: c.id,
      debtorName: c.debtor.name,
      completed: false,
      category: 'stale',
    });
  }

  // 5. High DPD cases needing email/liability notice
  const highDpdCases = cases.filter(c => {
    if (c.crmStatus === CRMStatus.CLOSED || c.crmStatus === CRMStatus.WITHDRAWN) return false;
    const lpd = c.loan.lpd;
    if (!lpd) return false;
    return daysBetween(lpd, today) >= 90;
  });
  for (const c of highDpdCases.slice(0, 2)) {
    tasks.push({
      id: `task-${today}-${taskId++}`,
      title: `Send liability email for ${c.debtor.name}`,
      description: `High DPD case — ${c.loan.bank}, O/S ${formatCurrency(c.loan.currentBalance, c.loan.currency)}`,
      priority: 'Medium',
      caseId: c.id,
      debtorName: c.debtor.name,
      completed: false,
      category: 'email',
    });
  }

  // 6. General follow-ups from next follow-up dates
  const followUpCases = cases.filter(c => {
    if (c.crmStatus === CRMStatus.CLOSED || c.crmStatus === CRMStatus.WITHDRAWN) return false;
    const lastAction = c.history[0];
    if (!lastAction?.nextFollowUp) return false;
    const fuDate = lastAction.nextFollowUp.split('T')[0];
    return fuDate <= today;
  });
  for (const c of followUpCases.slice(0, 2)) {
    tasks.push({
      id: `task-${today}-${taskId++}`,
      title: `Follow up: ${c.debtor.name}`,
      description: `Scheduled follow-up — ${c.loan.bank}, ${c.crmStatus}`,
      priority: 'Medium',
      caseId: c.id,
      debtorName: c.debtor.name,
      completed: false,
      category: 'follow_up',
    });
  }

  // Deduplicate by caseId, keeping highest priority
  const priorityOrder: Record<TaskPriority, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  const seen = new Map<string, DailyTask>();
  for (const t of tasks.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority])) {
    if (!seen.has(t.caseId)) {
      seen.set(t.caseId, t);
    }
  }

  const deduped = Array.from(seen.values());

  // Ensure we have at least 8 tasks; pad with general work items
  if (deduped.length < 8) {
    const remainingCases = cases.filter(c =>
      c.crmStatus !== CRMStatus.CLOSED &&
      c.crmStatus !== CRMStatus.WITHDRAWN &&
      c.crmStatus !== CRMStatus.NIP &&
      !seen.has(c.id)
    );
    for (const c of remainingCases.slice(0, 12 - deduped.length)) {
      deduped.push({
        id: `task-${today}-${taskId++}`,
        title: `Work case: ${c.debtor.name}`,
        description: `${c.loan.bank} — ${c.crmStatus} — O/S ${formatCurrency(c.loan.currentBalance, c.loan.currency)}`,
        priority: 'Low',
        caseId: c.id,
        debtorName: c.debtor.name,
        completed: false,
        category: 'follow_up',
      });
    }
  }

  // Sort: Critical > High > Medium > Low
  return deduped
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority])
    .slice(0, 12);
};

// ─── Productivity Score Calculation ───────────────────────────────────────────

const calculateProductivityScore = (
  completedTasks: number,
  totalTasks: number,
  stats: DailyStats
): number => {
  const taskScore = totalTasks > 0 ? (completedTasks / totalTasks) * 40 : 0;
  const callScore = Math.min(stats.callsMade / 10, 1) * 20;     // target: 10 calls
  const caseScore = Math.min(stats.casesWorked / 8, 1) * 20;    // target: 8 cases
  const collectScore = Math.min(stats.amountCollected / 5000, 1) * 20; // target: 5000
  return Math.round(taskScore + callScore + caseScore + collectScore);
};

// ─── SVG Icons (inline, no emoji) ─────────────────────────────────────────────

const CheckIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
  </svg>
);

// ─── Shared classes ───────────────────────────────────────────────────────────

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_TITLE_CLASS = 'text-[15px] font-semibold text-text-primary';
const BAR_TRACK_CLASS = 'h-1.5 w-full overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]';

// ─── Circular Progress Ring ───────────────────────────────────────────────────

const CircularProgress: React.FC<{ score: number; size?: number }> = ({ score, size = 120 }) => {
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2} cy={size / 2} r={radius}
          stroke="var(--color-bg-tertiary)" strokeWidth={strokeWidth} fill="none"
        />
        <circle
          cx={size / 2} cy={size / 2} r={radius}
          stroke="var(--color-primary)" strokeWidth={strokeWidth} fill="none"
          strokeDasharray={circumference} strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-[26px] font-medium leading-none text-text-primary">{score}</span>
        <span className="mt-1 text-[12px] text-text-tertiary">of 100</span>
      </div>
    </div>
  );
};

// ─── Priority Badge ───────────────────────────────────────────────────────────

/** Only Critical (an overdue promise) carries a state colour. The rest are plain labels. */
const PriorityBadge: React.FC<{ priority: TaskPriority }> = ({ priority }) => {
  const tone = priority === 'Critical'
    ? 'bg-[var(--color-danger-light)] text-[var(--color-danger)]'
    : 'bg-[var(--color-bg-tertiary)] text-text-secondary';
  return (
    <span className={`inline-flex items-center rounded-sm px-1.5 py-0.5 text-[12px] ${tone}`}>
      {priority}
    </span>
  );
};

// ─── Category Label ───────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<DailyTask['category'], string> = {
  ptp: 'PTP follow-up',
  callback: 'Callback',
  new_case: 'New case',
  stale: 'Stale case',
  email: 'Email notice',
  follow_up: 'Follow-up',
};

const CategoryLabel: React.FC<{ category: DailyTask['category'] }> = ({ category }) => (
  <span className="text-[12px] text-text-tertiary">{CATEGORY_LABELS[category] || CATEGORY_LABELS.follow_up}</span>
);

/** Change against yesterday, as plain text under a KPI figure. */
const trendText = (current: number, previous: number, isCurrency = false): string => {
  const delta = current - previous;
  if (delta === 0) return 'No change from yesterday';
  const size = isCurrency ? formatCurrency(Math.abs(delta), 'AED') : String(Math.abs(delta));
  return `${delta > 0 ? '+' : '-'}${size} vs yesterday`;
};

// ═══════════════════════════════════════════════════════════════════════════════
// Main Component
// ═══════════════════════════════════════════════════════════════════════════════

const ProductivityDashboard: React.FC<Props> = ({ currentUser, cases: allCases }) => {
  const myCases = useMemo(() => allCases.filter(c => c.assignedOfficerId === currentUser.id), [allCases, currentUser.id]);
  const today = getTodayKey();
  const storageKey = `rv_daily_tasks_v3_${today}_${currentUser.id}`; // v3 holds completed case ids only

  // ─── State ────────────────────────────────────────────────────────────────

  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [dailyStats, setDailyStats] = useState<DailyStats>({ casesWorked: 0, callsMade: 0, ptpsSet: 0, amountCollected: 0 });
  const [yesterdayStats, setYesterdayStats] = useState<DailyStats>({ casesWorked: 0, callsMade: 0, ptpsSet: 0, amountCollected: 0 });
  const [yesterdayScore, setYesterdayScore] = useState(0);

  // ─── Initialize / Load ────────────────────────────────────────────────────

  useEffect(() => {
    if (myCases.length === 0) return; // cases not loaded (or none assigned): build nothing, store nothing
    // Tasks are rebuilt from live cases every time. Only the ids of completed cases are stored,
    // so no debtor name or amount is left in the browser after the session.
    let completedCaseIds: string[] = [];
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(stored)) completedCaseIds = stored.filter((id): id is string => typeof id === 'string');
    } catch { /* unreadable storage: start with nothing ticked */ }
    setTasks(generateDailyTasks(currentUser.id, myCases).map(task => ({ ...task, completed: completedCaseIds.includes(task.caseId) })));

    // Derive today's stats from case data
    const cases = myCases;
    const todayCases = cases.filter(c => {
      const lastAction = c.history[0];
      return lastAction && lastAction.timestamp.split('T')[0] === today;
    });
    const ptps = todayCases.filter(c => c.crmStatus === CRMStatus.PTP);
    const collected = todayCases.reduce((sum, c) => {
      const payments = c.history.filter(h => h.type === 'Payment Received' && h.timestamp.split('T')[0] === today);
      return sum + payments.reduce((s, p) => s + (p.amountPaid || 0), 0);
    }, 0);

    const stats: DailyStats = {
      casesWorked: todayCases.length,
      callsMade: todayCases.reduce((n, c) => n + c.history.filter(h => h.type === 'Soft Call' && h.timestamp.split('T')[0] === today).length, 0),
      ptpsSet: ptps.length,
      amountCollected: collected,
    };
    setDailyStats(stats);
    saveDailyStats(today, currentUser.id, stats);

    // Load yesterday's stats for comparison
    const yesterday = getDateNDaysAgo(1);
    const yStats = loadDailyStats(yesterday, currentUser.id);
    // No invented baseline: if nothing was recorded yesterday, yesterday is zero.
    setYesterdayStats(yStats);
    // Yesterday's task completion is not recorded, so score yesterday on recorded activity only.
    setYesterdayScore(calculateProductivityScore(0, 10, yStats));
  }, [currentUser.id, today, storageKey, myCases]);

  // ─── Task Toggle ──────────────────────────────────────────────────────────

  const toggleTask = useCallback((taskId: string) => {
    setTasks(prev => {
      const updated = prev.map(t =>
        t.id === taskId ? { ...t, completed: !t.completed } : t
      );
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated.filter(t => t.completed).map(t => t.caseId)));
      } catch { /* empty */ }

      return updated;
    });
  }, [storageKey, today, currentUser.id]);

  // ─── Computed ─────────────────────────────────────────────────────────────

  const completedCount = useMemo(() => tasks.filter(t => t.completed).length, [tasks]);
  const totalCount = tasks.length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const productivityScore = useMemo(
    () => calculateProductivityScore(completedCount, totalCount, dailyStats),
    [completedCount, totalCount, dailyStats]
  );
  const scoreDelta = productivityScore - yesterdayScore;

  // ─── Weekly Streak ────────────────────────────────────────────────────────

  const weekStreak = useMemo((): StreakDay[] => {
    const dates = getWeekDates();
    return dates.map(date => {
      const stats = loadDailyStats(date, currentUser.id);
      // Consider target met if at least 4 cases worked or 50%+ tasks done
      const met = stats.casesWorked >= 4 || (date === today && totalCount > 0 && completedCount >= Math.ceil(totalCount * 0.5));
      return {
        date,
        label: getDayOfWeek(date),
        met: date <= today ? met : false,
        hasRecord: stats.casesWorked > 0 || stats.callsMade > 0 || stats.ptpsSet > 0 || stats.amountCollected > 0,
      };
    });
  }, [currentUser.id, today, completedCount, totalCount]);

  const currentStreak = useMemo(() => {
    let streak = 0;
    // Count backwards from today
    for (let i = 0; i < 30; i++) {
      const date = getDateNDaysAgo(i);
      const stats = loadDailyStats(date, currentUser.id);
      const met = stats.casesWorked >= 4 || (date === today && totalCount > 0 && completedCount >= Math.ceil(totalCount * 0.5));
      if (met) {
        streak++;
      } else if (i > 0) {
        break; // skip today if not met yet, but break on past days
      }
    }
    return streak;
  }, [currentUser.id, today, completedCount, totalCount]);

  const bestStreak = useMemo(() => {
    try {
      const stored = localStorage.getItem(`rv_best_streak_${currentUser.id}`);
      const prev = stored ? parseInt(stored, 10) : 0;
      if (currentStreak > prev) {
        localStorage.setItem(`rv_best_streak_${currentUser.id}`, String(currentStreak));
        return currentStreak;
      }
      return prev;
    } catch {
      return currentStreak;
    }
  }, [currentStreak, currentUser.id]);

  // ─── Score Breakdown ──────────────────────────────────────────────────────

  const scoreBreakdown = [
    { label: 'Tasks completed', pct: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0, weight: '40%' },
    { label: 'Calls made', pct: Math.min(Math.round((dailyStats.callsMade / 10) * 100), 100), weight: '20%' },
    { label: 'Cases worked', pct: Math.min(Math.round((dailyStats.casesWorked / 8) * 100), 100), weight: '20%' },
    { label: 'Collections', pct: Math.min(Math.round((dailyStats.amountCollected / 5000) * 100), 100), weight: '20%' },
  ];

  const scoreDeltaText = scoreDelta > 0
    ? `+${scoreDelta} vs yesterday`
    : scoreDelta < 0
      ? `${scoreDelta} vs yesterday`
      : 'Same as yesterday';

  // ═══ Render ═══════════════════════════════════════════════════════════════

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader eyebrow="Productivity" title="My tasks" meta={formatDate(today)}>
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-4`}>
          <KpiCell label="Cases worked" value={dailyStats.casesWorked} sub={trendText(dailyStats.casesWorked, yesterdayStats.casesWorked)} />
          <KpiCell label="Calls made" value={dailyStats.callsMade} sub={trendText(dailyStats.callsMade, yesterdayStats.callsMade)} />
          <KpiCell label="PTPs set" value={dailyStats.ptpsSet} sub={trendText(dailyStats.ptpsSet, yesterdayStats.ptpsSet)} />
          <KpiCell
            label="Collected"
            value={formatCurrency(dailyStats.amountCollected, 'AED')}
            sub={trendText(dailyStats.amountCollected, yesterdayStats.amountCollected, true)}
          />
        </div>
      </PageHeader>

      <div className="grid flex-1 grid-cols-1 content-start gap-5 pt-5 lg:grid-cols-3">

        {/* ─── Daily Task Board (spans 2 cols) ────────────────────────── */}
        <section className={`${PANEL_CLASS} lg:col-span-2`} aria-labelledby="task-board-title">
          {/* Progress Header */}
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 id="task-board-title" className={PANEL_TITLE_CLASS}>Today&rsquo;s tasks</h2>
              <span className="text-[13px] text-text-secondary">
                <span className="font-mono text-text-primary">{completedCount}/{totalCount}</span> completed
              </span>
            </div>
            <div className={BAR_TRACK_CLASS}>
              <div
                className={`h-full ${progressPercent === 100 ? 'bg-[var(--color-success)]' : 'bg-[var(--color-primary)]'}`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            {progressPercent === 100 && (
              <p className="mt-1.5 text-[12px] text-[var(--color-success)]">All tasks completed.</p>
            )}
          </div>

          {/* Task List */}
          <ul className="divide-y divide-[var(--color-border)]">
            {tasks.map(task => (
              <li
                key={task.id}
                className={`flex items-start gap-3 px-4 py-3 hover:bg-[var(--color-bg-tertiary)] ${task.completed ? 'opacity-55' : ''}`}
              >
                {/* Checkbox */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={task.completed}
                  aria-label={task.title}
                  onClick={() => toggleTask(task.id)}
                  className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-sm border ${
                    task.completed
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-bg-secondary)]'
                      : 'border-[var(--color-border-strong)] bg-[var(--color-bg-input)] hover:border-[var(--color-accent)]'
                  }`}
                >
                  {task.completed && <CheckIcon />}
                </button>

                {/* Content */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-[14px] leading-tight ${
                      task.completed ? 'text-text-tertiary line-through' : 'font-medium text-text-primary'
                    }`}>
                      {task.title}
                    </span>
                    <PriorityBadge priority={task.priority} />
                  </div>
                  <p className={`mt-0.5 text-[13px] leading-relaxed ${
                    task.completed ? 'text-text-tertiary' : 'text-text-secondary'
                  }`}>
                    {task.description}
                  </p>
                  <div className="mt-1 flex items-center gap-3">
                    <CategoryLabel category={task.category} />
                    <span className="font-mono text-[12px] text-text-tertiary">{task.caseId}</span>
                  </div>
                </div>
              </li>
            ))}

            {tasks.length === 0 && (
              <li className="px-4 py-10 text-center text-[13px] text-text-secondary">
                No tasks today. No active cases were found.
              </li>
            )}
          </ul>
        </section>

        {/* ─── Right Column: Score + Streak ───────────────────────────── */}
        <div className="space-y-5">

          {/* Productivity Score Card */}
          <section className={`${PANEL_CLASS} p-4`} aria-labelledby="score-title">
            <h2 id="score-title" className={`${PANEL_TITLE_CLASS} mb-4`}>Productivity score</h2>
            <div className="flex flex-col items-center gap-2">
              <CircularProgress score={productivityScore} />
              <p className="text-[12px] text-text-tertiary">{scoreDeltaText}</p>
            </div>

            {/* Score Breakdown */}
            <div className="mt-4 space-y-2.5">
              {scoreBreakdown.map(item => (
                <div key={item.label}>
                  <div className="mb-1 flex items-center justify-between text-[12px]">
                    <span className="text-text-secondary">{item.label}</span>
                    <span className="text-text-tertiary">
                      <span className="font-mono text-text-primary">{item.pct}%</span> · weight {item.weight}
                    </span>
                  </div>
                  <div className={BAR_TRACK_CLASS}>
                    <div className="h-full bg-[var(--color-primary)]" style={{ width: `${item.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Weekly Streak Tracker */}
          <section className={`${PANEL_CLASS} p-4`} aria-labelledby="streak-title">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 id="streak-title" className={PANEL_TITLE_CLASS}>This week</h2>
              <span className="text-[12px] text-text-tertiary">
                Streak <span className="font-mono text-text-primary">{currentStreak}d</span>
              </span>
            </div>

            {/* Day boxes */}
            <div className="mb-3 grid grid-cols-7 gap-1.5">
              {weekStreak.map(day => {
                const isToday = day.date === today;
                const isFuture = day.date > today || (!day.met && !day.hasRecord && day.date !== today);
                const boxTone = isFuture
                  ? 'border-[var(--color-border)] text-text-tertiary'
                  : day.met
                    ? 'border-transparent bg-[var(--color-success-light)] text-[var(--color-success)]'
                    : isToday
                      ? 'border-[var(--color-accent)] text-text-secondary'
                      : 'border-transparent bg-[var(--color-danger-light)] text-[var(--color-danger)]';
                return (
                  <div key={day.date} className="flex flex-col items-center gap-1">
                    <span className={`text-[11px] ${isToday ? 'font-medium text-text-primary' : 'text-text-tertiary'}`}>
                      {day.label}
                    </span>
                    <div className={`flex h-8 w-8 items-center justify-center rounded-md border text-[12px] ${boxTone}`}>
                      {isFuture ? '' : day.met ? (
                        <CheckIcon />
                      ) : isToday ? (
                        <span>...</span>
                      ) : (
                        <span>X</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Streak Stats */}
            <div className="grid grid-cols-2 divide-x divide-[var(--color-border)] border-t border-[var(--color-border)] pt-3">
              <div className="text-center">
                <p className="font-mono text-[19px] font-medium text-text-primary">{currentStreak}</p>
                <p className="text-[12px] text-text-tertiary">Current</p>
              </div>
              <div className="text-center">
                <p className="font-mono text-[19px] font-medium text-text-primary">{bestStreak}</p>
                <p className="text-[12px] text-text-tertiary">Best</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default ProductivityDashboard;
