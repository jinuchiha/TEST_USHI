


import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense, lazy } from 'react';
import { CASES, COORDINATORS, DEBTORS, LOANS, SIDEBAR_NAV_ITEMS, UNASSIGNED_USER, USERS, ICONS } from './constants';
import { User, EnrichedCase, Debtor, Loan, Case, Role, HelpRequest, Notification, Action, ActionType, CRMStatus, SubStatus, UpdateCaseResult, NotificationReply, LoginRecord, LogPaymentSubmitData, AllocationLogEntry, NavItem } from './types';
import Login from './components/auth/Login';
import Layout from './components/shared/Layout';
import PlaceholderView from './components/placeholder/PlaceholderView';
import CaseDetailView from './components/cases/CaseDetailView';
import AddCaseModal from './components/cases/AddCaseModal';
import ImportCasesModal from './components/cases/ImportCasesModal';
import NipWorkflowModal from './components/cases/NipWorkflowModal';
import LogPaymentModal from './components/cases/LogPaymentModal';
import SendNotificationModal from './components/shared/SendNotificationModal';
import AiInsightsPanel from './components/ai/AiInsightsPanel';
import TracingPanel from './components/cases/tracing/TracingPanel';
import AiCopilot from './components/ai/AiCopilot';
import AttendancePopup from './components/hr/AttendancePopup';
import { getStatusPillClasses, getSubStatusPillClasses, formatCurrency } from './utils';
import { useAuth } from './src/contexts/AuthContext';
import { apiClient, casesApi, usersApi, notificationsApi, helpRequestsApi, allocationsApi, actionsApi, debtorsApi, loansApi, importApi } from './src/api';
import { useRealtimeSync } from './hooks/useRealtimeSync';
// Lazy-loaded view components — only loaded when navigated to
const OfficerDashboard = lazy(() => import('./components/dashboard/OfficerDashboard').then(m => ({ default: m.OfficerDashboard })));
const AgentDashboard = lazy(() => import('./components/dashboard/AgentDashboard'));
const ManagerDashboard = lazy(() => import('./components/dashboard/ManagerDashboard'));
const CEODashboard = lazy(() => import('./components/dashboard/CEODashboard'));
const FinanceDashboard = lazy(() => import('./components/dashboard/FinanceDashboard'));
const OfficerSummaryDashboard = lazy(() => import('./components/dashboard/OfficerSummaryDashboard'));
const CEOAdvancedDashboard = lazy(() => import('./components/dashboard/advanced/CEOAdvancedDashboard'));
const PortfolioIntelligence = lazy(() => import('./components/dashboard/advanced/PortfolioIntelligence'));
const PortfolioAgingDashboard = lazy(() => import('./components/dashboard/advanced/PortfolioAgingDashboard'));
const TeamAllocationView = lazy(() => import('./components/cases/TeamAllocationView'));
const NewAllocationsView = lazy(() => import('./components/cases/NewAllocationsView'));
const WithdrawnCasesView = lazy(() => import('./components/cases/WithdrawnCasesView'));
const PendingWithdrawalsView = lazy(() => import('./components/cases/PendingWithdrawalsView'));
const CaseSearchView = lazy(() => import('./components/cases/CaseSearchView'));
const KanbanBoard = lazy(() => import('./components/cases/KanbanBoard'));
const WorkQueue = lazy(() => import('./components/cases/WorkQueue'));
const DuplicatesReview = lazy(() => import('./components/cases/DuplicatesReview'));
const UserManagementView = lazy(() => import('./components/users/UserManagementView'));
const DailySummaryReport = lazy(() => import('./components/reports/DailySummaryReport'));
const PaymentsView = lazy(() => import('./components/payments/PaymentsView'));
const HelpRequestsView = lazy(() => import('./components/admin/HelpRequestsView'));
const AdminAuditView = lazy(() => import('./components/admin/AdminAuditView'));
const NotificationCenterView = lazy(() => import('./components/admin/NotificationCenterView'));
const AnnualForecastReport = lazy(() => import('./components/reports/AnnualForecastReport'));
const RecoveryFunnelReport = lazy(() => import('./components/reports/RecoveryFunnelReport'));
const StatusMatrixReport = lazy(() => import('./components/reports/StatusMatrixReport'));
const AllocationReportView = lazy(() => import('./components/reports/AllocationReportView'));
const SummaryWiseReport = lazy(() => import('./components/reports/SummaryWiseReport'));
const PromiseDashboard = lazy(() => import('./components/reports/PromiseDashboard'));
const CommissionCalculator = lazy(() => import('./components/reports/CommissionCalculator'));
const CustomReportBuilder = lazy(() => import('./components/reports/CustomReportBuilder'));
const AiPortfolioDashboard = lazy(() => import('./components/ai/AiPortfolioDashboard'));
const ForecastChart = lazy(() => import('./components/ai/ForecastChart'));
const HRDashboard = lazy(() => import('./components/hr/HRDashboard'));
const AttendancePortal = lazy(() => import('./components/hr/AttendancePortal'));
const ProductivityDashboard = lazy(() => import('./components/productivity/ProductivityDashboard'));
const LegalModule = lazy(() => import('./components/legal/LegalModule'));
const ChequeTracker = lazy(() => import('./components/gulf/ChequeTracker'));
const BankDraftTracker = lazy(() => import('./components/gulf/BankDraftTracker'));
const LiabilityEmail = lazy(() => import('./components/gulf/LiabilityEmail'));
const CallDispositionLogger = lazy(() => import('./components/interactions/CallDispositionLogger'));
const InteractionsView = lazy(() => import('./components/interactions/InteractionsView'));
const WorkflowAutomation = lazy(() => import('./components/automation/WorkflowAutomation'));
const DebtorPortal = lazy(() => import('./components/debtor-portal/DebtorPortal'));
const PaymentPlanWizard = lazy(() => import('./components/cases/PaymentPlanWizard'));
const FieldVisitModule = lazy(() => import('./components/visits/FieldVisitModule'));
const TeamFloor = lazy(() => import('./components/team-floor/TeamFloor'));
const VintageAnalyzer = lazy(() => import('./components/ai-analyzer/VintageAnalyzer'));
const PakistanSkipTracing = lazy(() => import('./components/pakistan-tracing/PakistanSkipTracing'));
const RecoveryCoach = lazy(() => import('./components/ai-coach/RecoveryCoach'));
const OfficerActivityLog = lazy(() => import('./components/activity-log/OfficerActivityLog'));
const BulkComms = lazy(() => import('./components/bulk-comms/BulkComms'));
const RecallEngine = lazy(() => import('./components/recall-engine/RecallEngine'));
const DuplicateDetector = lazy(() => import('./components/duplicate-detect/DuplicateDetector'));
const AICaseIntake = lazy(() => import('./components/case-intake/AICaseIntake'));
const NegotiationSim = lazy(() => import('./components/negotiation-sim/NegotiationSim'));
const BankIntelligence = lazy(() => import('./components/bank-intel/BankIntelligence'));
const VoiceCallStudio = lazy(() => import('./components/voice/VoiceCallStudio'));
const ExecutiveDashboard = lazy(() => import('./components/exec-dashboard/ExecutiveDashboard'));
const OfficerXP = lazy(() => import('./components/officer-xp/OfficerXP'));
const FamilyNetwork = lazy(() => import('./components/family-network/FamilyNetwork'));
const CrystalBall = lazy(() => import('./components/crystal-ball/CrystalBall'));
const ImportCenter = lazy(() => import('./components/import/ImportCenter'));
const ReconciliationView = lazy(() => import('./components/payments/ReconciliationView'));
const ComplianceTrailView = lazy(() => import('./components/admin/ComplianceTrailView'));
const DailyFocus = lazy(() => import('./components/daily-focus/DailyFocus'));


const ROLE_HOME_VIEW: Partial<Record<Role, string>> = {
  [Role.MANAGER]: 'dashboard-manager',
  [Role.ADMIN]: 'dashboard-manager', // Admin == Manager merged
  [Role.CEO]: 'dashboard-ceo',
  [Role.FINANCE]: 'dashboard-accountant',
};
const homeViewFor = (role: Role) => ROLE_HOME_VIEW[role] ?? 'dashboard-officer';

/** Views a role may open from a URL: its home view plus every sidebar entry (and child) granted to it. */
function isViewAllowed(view: string, role: Role): boolean {
  if (view === homeViewFor(role)) return true;
  const walk = (items: NavItem[]): boolean =>
    items.some(i => (i.view === view && (!i.roles || i.roles.includes(role))) || (i.children ? walk(i.children) : false));
  return walk(SIDEBAR_NAV_ITEMS);
}

/** URL for the current screen: ?caseId=… for a case, ?view=… otherwise (old ?caseId links keep working). */
function urlFor(view: string, caseId: string | null): string {
  const params = new URLSearchParams();
  if (view === 'case-detail' && caseId) params.set('caseId', caseId);
  else if (view && view !== 'dashboard') params.set('view', view);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ''}`;
}

const CASES_PAGE_SIZE = 1000;
const CASES_PARALLEL_PAGES = 3;

/**
 * Load every case the user may see, page by page (server scopes officers to their own cases).
 * ponytail: the whole portfolio still lives in browser memory for the dashboards; past ~50k cases
 * move dashboards to server aggregates and lists to server-side paging.
 */
async function fetchAllCases(): Promise<{ data: any[]; meta: { total: number } }> {
  const first = await casesApi.getAll({ page: 1, limit: CASES_PAGE_SIZE });
  const total: number = first.meta?.total ?? first.data?.length ?? 0;
  const pages = Math.ceil(total / CASES_PAGE_SIZE);
  const rest: any[][] = [];
  for (let p = 2; p <= pages; p += CASES_PARALLEL_PAGES) {
    const batch = Array.from({ length: Math.min(CASES_PARALLEL_PAGES, pages - p + 1) }, (_, i) =>
      casesApi.getAll({ page: p + i, limit: CASES_PAGE_SIZE }).then((r: any) => r.data ?? []),
    );
    rest.push(...(await Promise.all(batch)));
  }
  // Rows can shift between page requests if cases are added meanwhile; de-duplicate by id.
  const byId = new Map<string, any>();
  for (const c of [first.data ?? [], ...rest].flat()) byId.set(c.id, c);
  return { data: Array.from(byId.values()), meta: { total } };
}

const IDLE_TIMEOUT_MS = 600000; // 10 minutes — officers are on calls for 5-10 min
const IDLE_WARNING_MS = 480000; // 8 minutes — warn 2 minutes before logout

const App: React.FC = () => {
    const { currentUser, isLoading: authLoading, isAuthenticated, login: apiLogin, logout: authLogout } = useAuth();
    const [theme, setTheme] = useState<'light' | 'dark'>('light');
    const [hasCheckedIn, setHasCheckedIn] = useState(false);
    const [checkingIn, setCheckingIn] = useState(false);
    const [showIdleWarning, setShowIdleWarning] = useState(false);

  const [activeView, setActiveView] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('caseId') ? 'case-detail' : params.get('view') || 'dashboard';
  });
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('caseId') || null;
  });
  const [totalCasesCount, setTotalCasesCount] = useState<number>(0);
  const [navFilters, setNavFilters] = useState<any>({});
  const [dailyReportDate, setDailyReportDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  
  const [casesLoaded, setCasesLoaded] = useState(false);
  const [users, setUsers] = useState<User[]>(USERS);
  const [debtors, setDebtors] = useState<Debtor[]>(DEBTORS);
  const [loans, setLoans] = useState<Loan[]>(LOANS);
  const [cases, setCases] = useState<Case[]>(CASES);
  
  // Global toast notification system
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    // A new toast restarts the timer, so an older timeout cannot hide it early. Errors stay longer to be read.
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), type === 'error' ? 6000 : 2500);
  }, []);
  /** Optimistic updates roll back via onFail, and the user always sees that the server rejected the change. */
  const reportFailure = useCallback((what: string, onFail?: () => void) => (err: unknown) => {
    console.error(`${what} failed`, err);
    onFail?.();
    const reason = err instanceof Error && err.message ? ` — ${err.message}` : '';
    showToast(`${what} failed${reason}`, 'error');
  }, [showToast]);

  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [isAddCaseModalOpen, setIsAddCaseModalOpen] = useState(false);
  const [isImportCasesModalOpen, setIsImportCasesModalOpen] = useState(false);
  const [isSendNotificationModalOpen, setIsSendNotificationModalOpen] = useState(false);
  const [prevCaseView, setPrevCaseView] = useState<string>('cases');

  // Admin/Help state
  const [helpRequests, setHelpRequests] = useState<HelpRequest[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginRecord[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [allocationLog, setAllocationLog] = useState<AllocationLogEntry[]>([]);
  
  const [modalState, setModalState] = useState<{
        type: 'NIP' | 'PAID' | null;
        caseData: EnrichedCase | null;
        initialNotes?: string;
        initialStatuses?: { crmStatus: CRMStatus, subStatus: SubStatus, contactStatus: 'Contact' | 'Non Contact', workStatus: 'Work' | 'Non Work' };
    }>({ type: null, caseData: null });

  const { isConnected: isLive, broadcast } = useRealtimeSync({
    useApi: true,
    userId: currentUser?.id,
    onEvent: (event) => {
        if (event.type === 'case:updated') {
            setCases(prev => prev.map(c =>
                c.id === event.caseId
                    ? { ...c, crmStatus: event.crmStatus as CRMStatus, subStatus: event.subStatus as SubStatus }
                    : c
            ));
        } else if (event.type === 'notification:new') {
            const n: Notification = {
                id: event.id,
                senderId: event.senderId,
                senderName: event.senderName,
                recipientId: event.recipientId,
                message: event.message,
                timestamp: new Date().toISOString(),
                status: 'unread',
                priority: event.priority as 'Normal' | 'Urgent',
                isTask: false,
            };
            setNotifications(prev => {
                if (prev.some(x => x.id === n.id)) return prev;
                return [n, ...prev];
            });
        }
    },
  });


  const coordinators = useMemo(() => users.filter(u => u.role === Role.OFFICER && u.id !== UNASSIGNED_USER.id), [users]);

  const clearFilters = useCallback(() => setNavFilters({}), []);

  const debtorMap = useMemo(() => new Map(debtors.map(d => [d.id, d])), [debtors]);
  const loanMap = useMemo(() => new Map(loans.map(l => [l.id, l])), [loans]);
  const userMap = useMemo(() => new Map(users.map(u => [u.id, u])), [users]);

  const enrichedCases: EnrichedCase[] = useMemo(() => {
    return cases
        .map(c => {
            const debtor = debtorMap.get(c.debtorId);
            const loan = loanMap.get(c.loanId);

            if (!debtor || !loan) {
                return null;
            }

            const officer = userMap.get(c.assignedOfficerId) || UNASSIGNED_USER;
            const sortedHistory = [...c.history].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

            return {
                ...c,
                debtor,
                loan,
                officer,
                history: sortedHistory,
                lastActionDate: sortedHistory.length > 0 ? sortedHistory[0].timestamp : c.creationDate,
            };
        })
        .filter((c): c is EnrichedCase => c !== null);
  }, [cases, debtorMap, loanMap, userMap]);

  const selectedCaseData = useMemo(() => {
    if (!selectedCaseId) return null;
    return enrichedCases.find(c => c.id === selectedCaseId) || null;
  }, [selectedCaseId, enrichedCases]);

  // Next/Previous case navigation
  const navigateCase = useCallback((direction: 'next' | 'prev') => {
    if (!selectedCaseId) return;
    const visibleCases = enrichedCases.filter(c => c.assignedOfficerId === currentUser?.id || currentUser?.role !== Role.OFFICER);
    const currentIndex = visibleCases.findIndex(c => c.id === selectedCaseId);
    if (currentIndex === -1) return;
    const newIndex = direction === 'next' ? Math.min(currentIndex + 1, visibleCases.length - 1) : Math.max(currentIndex - 1, 0);
    if (newIndex !== currentIndex) setSelectedCaseId(visibleCases[newIndex].id);
  }, [selectedCaseId, enrichedCases, currentUser]);
  

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // ── Idle timeout: warn at 8 min, auto-logout at 10 min ──
  useEffect(() => {
    if (!currentUser) return;
    let warningTimer: ReturnType<typeof setTimeout>;
    let logoutTimer: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      clearTimeout(warningTimer);
      clearTimeout(logoutTimer);
      setShowIdleWarning(false);

      warningTimer = setTimeout(() => {
        setShowIdleWarning(true);
      }, IDLE_WARNING_MS);

      logoutTimer = setTimeout(() => {
        apiClient.post('/api/hr/sessions/end', { reason: 'idle_logout' }).catch(() => {});
        setShowIdleWarning(false);
        handleLogout();
      }, IDLE_TIMEOUT_MS);
    };

    const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(e => window.addEventListener(e, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(warningTimer);
      clearTimeout(logoutTimer);
      events.forEach(e => window.removeEventListener(e, resetTimer));
    };
  }, [currentUser?.id]);

  // ── URL ⇄ screen sync: every screen has a URL, Back/Forward work, links can be shared ──
  const isApplyingPopRef = useRef(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    const fromPop = isApplyingPopRef.current;
    isApplyingPopRef.current = false;
    const next = urlFor(activeView, selectedCaseId);
    const current = window.location.pathname + window.location.search;
    if (fromPop || next === current) return;
    // Landing on the bare app URL is not a navigation worth a Back step.
    if (window.location.search === '') window.history.replaceState(null, '', next);
    else window.history.pushState(null, '', next);
  }, [activeView, selectedCaseId, isAuthenticated]);

  useEffect(() => {
    if (!currentUser) return;
    const role = currentUser.role;
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      const caseId = params.get('caseId');
      const view = params.get('view');
      isApplyingPopRef.current = true;
      if (caseId) {
        setSelectedCaseId(caseId);
        setActiveView('case-detail');
      } else {
        setSelectedCaseId(null);
        setActiveView(view && isViewAllowed(view, role) ? view : homeViewFor(role));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [currentUser]);

  // ── Keyboard shortcuts for case modal ──
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeView !== 'case-detail') return;
      // Don't intercept when typing in input/textarea/select
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setActiveView(prevCaseView);
        setSelectedCaseId(null);
      } else if (e.key === 'ArrowLeft') {
        navigateCase('prev');
      } else if (e.key === 'ArrowRight') {
        navigateCase('next');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeView, navigateCase, prevCaseView]);

  // ── Check-in enforcement: on login ──
  useEffect(() => {
    if (!isAuthenticated || !currentUser) return;

    apiClient.get<any>('/api/hr/attendance/check-in-status')
      .then(res => {
        if (res.data?.checkedIn) {
          setHasCheckedIn(true);
        }
      })
      .catch(() => setHasCheckedIn(true));
    apiClient.post('/api/hr/sessions/start', {}).catch(() => {});
  }, [isAuthenticated, currentUser?.id]);

  useEffect(() => {
    if (isAuthenticated && currentUser) {
      // Load users
      usersApi.getAll().then(res => setUsers(res.data)).catch(reportFailure('Loading team members'));

      // Load cases with enriched data (the API returns joined data)
      fetchAllCases().then(res => {
        if (res.data) {
          // Map API cases to local format
          const apiCases: Case[] = res.data.map((c: any) => ({
            id: c.id,
            debtorId: c.debtorId,
            loanId: c.loanId,
            assignedOfficerId: c.assignedOfficerId,
            crmStatus: c.crmStatus,
            subStatus: c.subStatus || '',
            creationDate: c.creationDate,
            lastContactDate: c.lastContactDate || c.creationDate,
            contactStatus: c.contactStatus,
            workStatus: c.workStatus,
            tracingStatus: c.tracingStatus || '',
            statusCode: c.statusCode || '',
            cyber: c.cyber || 'No',
            history: (c.history || []).map((h: any) => ({
              ...h,
              timestamp: h.createdAt || h.timestamp,
            })),
            auditLog: (c.auditLog || []).map((a: any) => ({
              ...a,
              timestamp: a.createdAt || a.timestamp,
            })),
          }));
          setCases(apiCases);
          setTotalCasesCount(res.meta?.total || apiCases.length);

          // Extract unique debtors and loans from enriched cases
          const debtorMap = new Map<string, Debtor>();
          const loanMap = new Map<string, Loan>();
          res.data.forEach((c: any) => {
            if (c.debtor && !debtorMap.has(c.debtor.id)) {
              debtorMap.set(c.debtor.id, {
                ...c.debtor,
                tracingHistory: c.debtor.tracingHistory || [],
              });
            }
            if (c.loan && !loanMap.has(c.loan.id)) {
              loanMap.set(c.loan.id, c.loan);
            }
          });
          const debtorArr = Array.from(debtorMap.values());
          const loanArr = Array.from(loanMap.values());
          setDebtors(debtorArr);
          setLoans(loanArr);

          // Cache for offline fallback
          try {
            localStorage.setItem('rv_api_cases', JSON.stringify(apiCases));
            localStorage.setItem('rv_api_debtors', JSON.stringify(debtorArr));
            localStorage.setItem('rv_api_loans', JSON.stringify(loanArr));
            localStorage.setItem('rv_api_cache_ts', Date.now().toString());
          } catch {}
        }
        setCasesLoaded(true);
      }).catch(() => {
        // Offline fallback — use cached data if < 24 hours old
        try {
          const cached = localStorage.getItem('rv_api_cases');
          const cachedTs = localStorage.getItem('rv_api_cache_ts');
          if (cached && cachedTs) {
            const ageHours = (Date.now() - Number(cachedTs)) / 3600000;
            if (ageHours < 24) {
              const parsedCases: Case[] = JSON.parse(cached);
              setCases(parsedCases);
              setTotalCasesCount(parsedCases.length);
              const rawDebtors = localStorage.getItem('rv_api_debtors');
              const rawLoans = localStorage.getItem('rv_api_loans');
              if (rawDebtors) setDebtors(JSON.parse(rawDebtors));
              if (rawLoans) setLoans(JSON.parse(rawLoans));
              showToast('Showing cached data (offline mode)', 'info');
            }
          }
        } catch {}
        setCasesLoaded(true);
      });

      // Load notifications
      notificationsApi.getAll().then(res => {
        if (res.data) setNotifications(res.data.map((n: any) => ({ ...n, timestamp: n.createdAt || n.timestamp })));
      }).catch(console.error); // background refresh: a failed read keeps the current list, no toast spam

      // Respect ?caseId=… and ?view=… deep links; a view the role may not open falls back to its home.
      const bootParams = new URLSearchParams(window.location.search);
      const urlView = bootParams.get('view');
      if (!bootParams.get('caseId') && !(urlView && isViewAllowed(urlView, currentUser.role))) {
        setActiveView(homeViewFor(currentUser.role));
      }
    }
  }, [isAuthenticated, currentUser?.id, dataRefreshKey]);

  const handleLogin = (_email: string, _password?: string): boolean => {
    // Login is handled directly by the Login component via useAuth().login
    return false;
  };

  const handleCheckOut = useCallback(() => {
    if (!currentUser) return;
    try {
      const records = JSON.parse(localStorage.getItem('rv_attendance_v2') || '[]');
      const todayStr = new Date().toISOString().split('T')[0];
      const idx = records.findIndex((r: any) => r.officerId === currentUser.id && r.date === todayStr);
      if (idx >= 0 && records[idx].sessions?.length > 0) {
        const lastSession = records[idx].sessions[records[idx].sessions.length - 1];
        if (!lastSession.checkOut) {
          lastSession.checkOut = new Date().toISOString();
          // Calculate total hours
          const totalMs = records[idx].sessions.reduce((sum: number, s: any) => {
            if (s.checkIn && s.checkOut) {
              return sum + (new Date(s.checkOut).getTime() - new Date(s.checkIn).getTime());
            }
            return sum;
          }, 0);
          records[idx].totalHours = Math.round((totalMs / 3600000) * 100) / 100;
          localStorage.setItem('rv_attendance_v2', JSON.stringify(records));
        }
      }
    } catch (err) {
      console.error('handleCheckOut: localStorage error', err);
    }
  }, [currentUser]);

  const handleLogout = useCallback(() => {
    if (currentUser?.role === Role.OFFICER) {
      handleCheckOut();
    }
    setHasCheckedIn(false);
    authLogout();
    setActiveView('dashboard');
  }, [authLogout, currentUser, handleCheckOut]);

  const handleUpdateCase = (caseId: string, newAction: Omit<Action, 'id'>): UpdateCaseResult => {
      let loanIdToUpdate: string | undefined;
      let amountPaidForLoan: number | undefined;

      setCases(prevCases => {
          const newCases = [...prevCases];
          const caseIndex = newCases.findIndex(c => c.id === caseId);
          if (caseIndex === -1) return prevCases;

          const updatedCase = { ...newCases[caseIndex] };
          updatedCase.history = [...updatedCase.history, { ...newAction, id: `action-${Date.now()}` }];
          updatedCase.lastContactDate = newAction.timestamp;

          if (newAction.type === ActionType.PAYMENT_RECEIVED && newAction.amountPaid) {
              loanIdToUpdate = updatedCase.loanId;
              amountPaidForLoan = newAction.amountPaid;
          }

          newCases[caseIndex] = updatedCase;
          return newCases;
      });

      if (loanIdToUpdate !== undefined && amountPaidForLoan !== undefined) {
          const loanId = loanIdToUpdate;
          const amountPaid = amountPaidForLoan;
          setLoans(prevLoans => {
              const loanIndex = prevLoans.findIndex(l => l.id === loanId);
              if (loanIndex === -1) return prevLoans;
              const updatedLoans = [...prevLoans];
              updatedLoans[loanIndex] = { ...updatedLoans[loanIndex], currentBalance: updatedLoans[loanIndex].currentBalance - amountPaid };
              return updatedLoans;
          });
      }

      return { success: true };
  };

  const handleStatusChange = (caseId: string, statuses: { crmStatus: CRMStatus, subStatus: SubStatus, contactStatus: 'Contact' | 'Non Contact', workStatus: 'Work' | 'Non Work' }, notes: string, ptpDetails?: { promisedAmount?: number; promisedDate?: string }): UpdateCaseResult => {
    if (!currentUser) return { success: false };

    // This is now the handler for non-special statuses
    if (statuses.crmStatus === CRMStatus.NIP || statuses.crmStatus === CRMStatus.CLOSED || statuses.subStatus === SubStatus.PAID || statuses.subStatus === SubStatus.PAID_CLOSED || statuses.subStatus === SubStatus.PARTIAL_PAYMENT) {
        console.error("Special statuses should be handled by their dedicated workflows.");
        return { success: false };
    }

    const originalCase = cases.find(c => c.id === caseId);
    const originalStatus = originalCase ? {
        crmStatus: originalCase.crmStatus,
        subStatus: originalCase.subStatus,
        contactStatus: originalCase.contactStatus,
        workStatus: originalCase.workStatus,
    } : null;

    casesApi.updateStatus(caseId, {
        crmStatus: statuses.crmStatus,
        subStatus: statuses.subStatus,
        contactStatus: statuses.contactStatus,
        workStatus: statuses.workStatus,
        notes,
        promisedAmount: ptpDetails?.promisedAmount,
        promisedDate: ptpDetails?.promisedDate,
      }).catch((err) => {
        showToast('Status update failed — please try again', 'error');
        if (originalStatus) {
            setCases(prev => prev.map(c => c.id === caseId ? { ...c, ...originalStatus } : c));
        }
        console.error(err);
      });

    setCases(prevCases => {
        const newCases = [...prevCases];
        const caseIndex = newCases.findIndex(c => c.id === caseId);
        if (caseIndex === -1) return prevCases;
        
        const oldCase = newCases[caseIndex];
        const updatedCase = { ...oldCase };
        
        const hasStatusChanged = 
            updatedCase.crmStatus !== statuses.crmStatus || 
            updatedCase.subStatus !== statuses.subStatus ||
            updatedCase.contactStatus !== statuses.contactStatus ||
            updatedCase.workStatus !== statuses.workStatus;

        if (hasStatusChanged) {
            updatedCase.crmStatus = statuses.crmStatus;
            updatedCase.subStatus = statuses.subStatus;
            updatedCase.contactStatus = statuses.contactStatus;
            updatedCase.workStatus = statuses.workStatus;

            updatedCase.auditLog = [...updatedCase.auditLog, {
                id: `log-${Date.now()}`,
                caseId: caseId,
                timestamp: new Date().toISOString(),
                userId: currentUser.id,
                details: `Status changed to ${statuses.crmStatus}/${statuses.subStatus}. Contact: ${statuses.contactStatus}, Work: ${statuses.workStatus}. Note: ${notes}`
            }];
        }
        
        if ((notes && notes.trim()) || ptpDetails) {
            const newActionType = hasStatusChanged ? ActionType.STATUS_UPDATE : ActionType.SOFT_CALL;
            const newAction: Action = {
                id: `action-${Date.now()}`,
                caseId: caseId,
                type: newActionType,
                timestamp: new Date().toISOString(),
                officerId: currentUser.id,
                notes: notes,
                nextFollowUp: null,
                ...ptpDetails
            };
            updatedCase.history.unshift(newAction);
            updatedCase.lastContactDate = new Date().toISOString();
        }

        newCases[caseIndex] = updatedCase;
        return newCases;
    });
    showToast(`Action saved: ${statuses.crmStatus}/${statuses.subStatus}`, 'success');
    // Broadcast to other tabs / connected clients
    broadcast({
      type: 'case:updated',
      caseId,
      crmStatus: statuses.crmStatus,
      subStatus: statuses.subStatus,
      officerId: currentUser.id,
      officerName: currentUser.name,
    });
    return { success: true };
  }
  
    const handleInitiateNip = (caseData: EnrichedCase, notes: string) => {
        setModalState({ type: 'NIP', caseData, initialNotes: notes });
    };

    const handleInitiatePaid = (caseData: EnrichedCase, statuses: any, notes: string) => {
        setModalState({ type: 'PAID', caseData, initialStatuses: statuses, initialNotes: notes });
    };

    const handleCloseWorkflowModals = () => {
        setModalState({ type: null, caseData: null });
    };

    const handleNipSubmit = (caseId: string, reason: 'not_in_portal' | 'paid_closed', notes: string) => {
        if (reason === 'not_in_portal') {
            setCases(prev => prev.map(c => {
                if (c.id === caseId) {
                    return {
                        ...c,
                        crmStatus: CRMStatus.WITHDRAWN,
                        subStatus: SubStatus.NOT_IN_PORTAL,
                        auditLog: [...c.auditLog, {
                            id: `log-${Date.now()}`,
                            caseId: c.id,
                            timestamp: new Date().toISOString(),
                            userId: currentUser!.id,
                            details: `Case marked as NIP (Not in Portal) by ${currentUser!.name}. Notes: ${notes}`
                        }]
                    };
                }
                return c;
            }));
            handleCloseWorkflowModals();
        } else { // 'paid_closed'
            if (!modalState.caseData) return;
            handleInitiatePaid(modalState.caseData, modalState.initialStatuses, notes);
        }
    };

    const handlePaymentSubmit = (caseId: string, data: LogPaymentSubmitData) => {
        if (!currentUser) return;

        const initialStatuses = modalState.initialStatuses;
        const userId = currentUser.id;
        const tempActionId = `action-${Date.now()}`;
        const snapshot = cases.find(c => c.id === caseId);
        if (!snapshot) return;
        if (!loanMap.get(snapshot.loanId)) {
            showToast('Loan not found for this case — cannot log payment.', 'error');
            return;
        }

        setCases(prevCases => {
            const newCases = [...prevCases];
            const caseIndex = newCases.findIndex(c => c.id === caseId);
            if (caseIndex === -1) return prevCases;

            const oldCase = newCases[caseIndex];
            const oldLoan = loanMap.get(oldCase.loanId);
            if (!oldLoan) return prevCases;

            const newAction: Action = {
                id: tempActionId,
                caseId: caseId,
                type: ActionType.PAYMENT_RECEIVED,
                timestamp: new Date().toISOString(),
                attributionDate: new Date().toISOString(),
                officerId: userId,
                notes: data.notes,
                nextFollowUp: null,
                amountPaid: data.amountPaid,
                outstandingBalanceBeforePayment: oldLoan.currentBalance,
                paymentType: data.paymentType,
                confirmationMethod: data.confirmationMethod,
                receipt: data.receipt,
                settlementLetter: data.settlementLetter,
            };

            const isPartialPayment = data.finalSubStatus === SubStatus.PARTIAL_PAYMENT;
            const isClosingPayment = !isPartialPayment;

            const updatedCase = {
                ...oldCase,
                crmStatus: isClosingPayment ? CRMStatus.CLOSED : (initialStatuses?.crmStatus || oldCase.crmStatus),
                subStatus: isClosingPayment ? data.finalSubStatus : SubStatus.FOLLOW_UP,
                history: [newAction, ...oldCase.history],
                auditLog: [...oldCase.auditLog, {
                    id: `log-${Date.now()}`,
                    caseId: caseId,
                    timestamp: new Date().toISOString(),
                    userId: userId,
                    details: isPartialPayment
                        ? `Partial payment of ${formatCurrency(data.amountPaid, oldLoan.currency)} logged. Case status set to ${(initialStatuses?.crmStatus || oldCase.crmStatus)}/Follow Up.`
                        : `Payment of ${formatCurrency(data.amountPaid, oldLoan.currency)} logged. Case status set to CLOSED/${data.finalSubStatus}.`
                }]
            };

            newCases[caseIndex] = updatedCase;
            return newCases;
        });

        // The loan balance is NOT reduced here: it only changes when Finance verifies the payment
        // against the bank (verify endpoint / Payment Reconciliation), which returns the new balance.
        actionsApi.logPaymentFrom(caseId, data)
            .then(res => {
                const serverId = res?.data?.id;
                if (serverId) {
                    setCases(prev => prev.map(c => c.id !== caseId ? c : {
                        ...c,
                        history: c.history.map(h => (h.id === tempActionId ? { ...h, id: serverId } : h)),
                    }));
                }
                showToast('Payment logged — balance updates after Finance verifies', 'info');
            })
            .catch(reportFailure('Logging the payment', () => {
                setCases(prev => prev.map(c => (c.id === caseId ? snapshot : c)));
            }));

        handleCloseWorkflowModals();
    };

    const handleVerifyPayment = (caseId: string, actionId: string) => {
        if (!currentUser || currentUser.role !== Role.FINANCE) return;

        const snapshot = cases.find(c => c.id === caseId);
        actionsApi.verifyPayment(actionId)
            .then(res => {
                // Verification is when the balance moves; take the server's figure (clamped at 0, never double-counted).
                const loanBalance = res?.data?.loanBalance;
                const loanId = snapshot?.loanId;
                if (loanId && typeof loanBalance === 'number' && Number.isFinite(loanBalance)) {
                    setLoans(prev => prev.map(l => (l.id === loanId ? { ...l, currentBalance: loanBalance } : l)));
                }
            })
            .catch(reportFailure('Payment verification', () => {
                if (snapshot) setCases(prev => prev.map(c => (c.id === caseId ? snapshot : c)));
            }));

        setCases(prevCases => {
            const newCases = [...prevCases];
            const caseIndex = newCases.findIndex(c => c.id === caseId);
            if (caseIndex === -1) return prevCases;

            const updatedCase = { ...newCases[caseIndex] };
            const historyIndex = updatedCase.history.findIndex(h => h.id === actionId);
            if (historyIndex === -1) return prevCases;

            const updatedHistory = [...updatedCase.history];
            const paymentAction = updatedHistory[historyIndex];

            updatedHistory[historyIndex] = {
                ...paymentAction,
                paymentVerifiedByFinanceAt: new Date().toISOString()
            };

            updatedCase.history = updatedHistory;
            updatedCase.auditLog = [...updatedCase.auditLog, {
                id: `log-verify-${Date.now()}`,
                caseId: caseId,
                timestamp: new Date().toISOString(),
                userId: currentUser.id,
                details: `Payment of ${formatCurrency(paymentAction.amountPaid || 0, loans.find(l => l.id === updatedCase.loanId)?.currency || 'AED')} (Action ID: ${actionId}) verified by ${currentUser.name}.`
            }];
            
            newCases[caseIndex] = updatedCase;
            return newCases;
        });
    };

  const handleUpdateCaseDetails = (caseId: string, debtorDetails: Partial<Debtor>, loanDetails: Partial<Loan>) => {
    const caseToUpdate = cases.find(c => c.id === caseId);
    if (!caseToUpdate) return;

    const prevDebtor = debtors.find(d => d.id === caseToUpdate.debtorId);
    const prevLoan = loans.find(l => l.id === caseToUpdate.loanId);
    if (Object.keys(debtorDetails).length > 0) {
      debtorsApi.update(caseToUpdate.debtorId, debtorDetails).catch(reportFailure('Saving debtor details', () => {
        if (prevDebtor) setDebtors(prev => prev.map(d => (d.id === prevDebtor.id ? prevDebtor : d)));
      }));
    }
    if (Object.keys(loanDetails).length > 0) {
      loansApi.update(caseToUpdate.loanId, loanDetails).catch(reportFailure('Saving loan details', () => {
        if (prevLoan) setLoans(prev => prev.map(l => (l.id === prevLoan.id ? prevLoan : l)));
      }));
    }

    setDebtors(prev => prev.map(d => d.id === caseToUpdate.debtorId ? {...d, ...debtorDetails} : d));
    setLoans(prev => prev.map(l => l.id === caseToUpdate.loanId ? {...l, ...loanDetails} : l));
  };


  const handleReassign = (caseIds: string[], newOfficerId: string) => {
    if (!currentUser) return;
    if (currentUser.role !== Role.MANAGER && currentUser.role !== Role.ADMIN && currentUser.role !== Role.CEO) {
      showToast('Only Manager / Admin / CEO can reassign cases.', 'error');
      return;
    }
    const newOfficer = users.find(u => u.id === newOfficerId);
    if (!newOfficer) return;

    const firstCase = cases.find(c => c.id === caseIds[0]);
    const isInitialAssignment = firstCase && (firstCase.assignedOfficerId === UNASSIGNED_USER.id || firstCase.statusCode === 'UNASSIGNED');

    const idSet = new Set(caseIds);
    const snapshots = new Map(cases.filter(c => idSet.has(c.id)).map(c => [c.id, c]));
    casesApi.bulkReassign(caseIds, newOfficerId).catch(reportFailure(`Reassigning ${caseIds.length} case(s)`, () => {
      setCases(prev => prev.map(c => snapshots.get(c.id) ?? c));
      setAllocationLog(prev => prev.filter(entry => !(entry.recipientId === newOfficerId && entry.caseIds === caseIds)));
    }));
    allocationsApi.allocate({
      recipientId: newOfficerId,
      caseIds,
      type: isInitialAssignment ? 'Initial Assignment' : 'Re-Assignment',
    }).catch(reportFailure('Recording the allocation log'));

    // Update local state immediately (optimistic)
    setCases(prev => prev.map(c => {
        if (caseIds.includes(c.id)) {
            return {
                ...c,
                assignedOfficerId: newOfficerId,
                statusCode: 'RE-ASSIGN',
                auditLog: [...c.auditLog, {
                    id: `log-${Date.now()}`,
                    caseId: c.id,
                    timestamp: new Date().toISOString(),
                    userId: currentUser.id,
                    details: `Case reassigned to ${newOfficer.name} by ${currentUser.name}.`
                }]
            };
        }
        return c;
    }));
     const newLogEntry: AllocationLogEntry = {
        id: `alloc-${Date.now()}`,
        timestamp: new Date().toISOString(),
        allocatorId: currentUser.id,
        recipientId: newOfficerId,
        caseIds: caseIds,
        count: caseIds.length,
        type: isInitialAssignment ? 'Initial Assignment' : 'Re-Assignment'
    };
    setAllocationLog(prev => [newLogEntry, ...prev]);
  };

  const handleReactivateCase = (caseId: string, newOfficerId: string) => {
    if (!currentUser) return;
    setCases(prev => prev.map(c => {
        if (c.id === caseId) {
            return {
                ...c,
                crmStatus: CRMStatus.CB,
                subStatus: SubStatus.NONE,
                assignedOfficerId: newOfficerId,
                statusCode: 'Inactive to Active',
            }
        }
        return c;
    }));
    const newLogEntry: AllocationLogEntry = {
        id: `alloc-reactivate-${Date.now()}`,
        timestamp: new Date().toISOString(),
        allocatorId: currentUser.id,
        recipientId: newOfficerId,
        caseIds: [caseId],
        count: 1,
        type: 'Re-Activation',
    };
    setAllocationLog(prev => [newLogEntry, ...prev]);
  };

  const handleBulkReactivate = (caseIds: string[], newOfficerId: string) => {
    if (!currentUser) return;
    setCases(prev => prev.map(c => {
        if (caseIds.includes(c.id) && c.crmStatus === CRMStatus.WITHDRAWN) {
             return {
                ...c,
                crmStatus: CRMStatus.CB,
                subStatus: SubStatus.NONE,
                assignedOfficerId: newOfficerId,
                statusCode: 'Inactive to Active',
            }
        }
        return c;
    }));
    const newLogEntry: AllocationLogEntry = {
        id: `alloc-bulk-reactivate-${Date.now()}`,
        timestamp: new Date().toISOString(),
        allocatorId: currentUser.id,
        recipientId: newOfficerId,
        caseIds: caseIds,
        count: caseIds.length,
        type: 'Re-Activation',
    };
    setAllocationLog(prev => [newLogEntry, ...prev]);
  };

  const handleBulkInactive = (caseIds: string[]) => {
    setCases(prev => prev.map(c => {
        if (caseIds.includes(c.id)) {
            return { ...c, crmStatus: CRMStatus.WITHDRAWN, subStatus: SubStatus.BANK_RECALL };
        }
        return c;
    }));
  };

  const handleConfirmWithdrawal = (caseId: string) => {
    if (!currentUser) return;
    if (currentUser.role !== Role.MANAGER && currentUser.role !== Role.ADMIN && currentUser.role !== Role.CEO) {
      showToast('Only Manager / Admin / CEO can confirm withdrawals.', 'error');
      return;
    }
    setCases(prev => prev.map(c => c.id === caseId ? {
      ...c,
      crmStatus: CRMStatus.WITHDRAWN,
      subStatus: SubStatus.BANK_RECALL,
      auditLog: [...c.auditLog, {
        id: `log-${Date.now()}`,
        caseId,
        timestamp: new Date().toISOString(),
        userId: currentUser.id,
        details: `Withdrawal confirmed by ${currentUser.name} (${currentUser.role}).`,
      }],
    } : c));
  }
  
  const handleImportCases = async (file: File, officerId?: string) => {
    try {
      const res = await importApi.importCases(file, officerId);
      if (!res.data?.imported && res.data?.imported !== 0) {
        showToast('Import completed but response format unexpected', 'info');
        setDataRefreshKey(k => k + 1);
        return;
      }
      const { imported, skipped } = res.data;
      showToast(`Import complete — ${imported} cases imported, ${skipped} skipped.`, 'success');
      setDataRefreshKey(k => k + 1);
      setIsImportCasesModalOpen(false);
    } catch (err) {
      showToast('Import failed. Please check the file format and try again.', 'error');
      console.error('Import error:', err);
    }
  };

  const handleAddCase = (data: { debtor: Omit<Debtor, 'id'>, loan: Omit<Loan, 'id' | 'debtorId'>, caseInfo: { assignedOfficerId: string } }): boolean => {
    const newDebtorId = `debtor-${Date.now()}`;
    const newLoanId = `loan-${Date.now()}`;
    const newCaseId = `case-${Date.now()}`;

    const newDebtor: Debtor = { ...data.debtor, id: newDebtorId };
    const newLoan: Loan = { ...data.loan, id: newLoanId, debtorId: newDebtorId };
    const newCase: Case = {
        id: newCaseId,
        debtorId: newDebtorId,
        loanId: newLoanId,
        assignedOfficerId: data.caseInfo.assignedOfficerId,
        crmStatus: CRMStatus.CB,
        subStatus: SubStatus.NONE,
        creationDate: new Date().toISOString(),
        lastContactDate: new Date().toISOString(),
        contactStatus: 'Non Contact',
        workStatus: 'Work',
        tracingStatus: 'Tracing Not Avail',
        statusCode: 'NEW',
        cyber: 'No',
        history: [{
            id: `act-${Date.now()}`,
            caseId: newCaseId,
            type: ActionType.CASE_CREATED,
            timestamp: new Date().toISOString(),
            officerId: currentUser!.id,
            notes: 'Case created manually.',
            nextFollowUp: null,
        }],
        auditLog: [],
    };

    setDebtors(prev => [...prev, newDebtor]);
    setLoans(prev => [...prev, newLoan]);
    setCases(prev => [...prev, newCase]);

    if (data.caseInfo.assignedOfficerId !== UNASSIGNED_USER.id) {
         const newLogEntry: AllocationLogEntry = {
            id: `alloc-create-${Date.now()}`,
            timestamp: new Date().toISOString(),
            allocatorId: currentUser!.id,
            recipientId: data.caseInfo.assignedOfficerId,
            caseIds: [newCaseId],
            count: 1,
            type: 'Initial Assignment',
        };
        setAllocationLog(prev => [newLogEntry, ...prev]);
    }

    setIsAddCaseModalOpen(false);
    showToast('Case created successfully', 'success');
    return true;
  };
  
  // Open case detail in a new tab so the user never loses their current list/dashboard context.
  // The current tab keeps the source view intact; the new tab boots into case-detail via the
  // ?caseId URL param handled in the initial useState above.
  const handleSelectCase = (caseId: string) => {
    const url = `${window.location.origin}${window.location.pathname}?caseId=${caseId}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleGlobalSearch = (term: string) => {
    setActiveView('cases');
    setNavFilters({ globalSearch: term });
  };

  const handleExportBackup = useCallback(() => {
    const backup = {
      exportedAt: new Date().toISOString(),
      totalCases: enrichedCases.length,
      cases: enrichedCases.map(c => ({
        id: c.id,
        debtor: c.debtor,
        loan: c.loan,
        officer: c.officer?.name,
        crmStatus: c.crmStatus,
        subStatus: c.subStatus,
        currentBalance: c.loan?.currentBalance,
        history: c.history,
      })),
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recovantage-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup downloaded successfully', 'success');
  }, [enrichedCases, showToast]);

  const handleDeleteCase = useCallback((caseId: string, reason: string) => {
    const deleted = cases.find(c => c.id === caseId);
    casesApi.delete(caseId, reason).catch(reportFailure('Deleting the case', () => {
      if (deleted) setCases(prev => (prev.some(c => c.id === caseId) ? prev : [...prev, deleted]));
    }));
    setCases(prev => prev.filter(c => c.id !== caseId));
    setSelectedCaseId(null);
    setActiveView(prevCaseView);
    showToast('Case deleted', 'success');
  }, [showToast, reportFailure, prevCaseView, cases]);

  const handleRequestHelp = (query: string) => {
    if (!currentUser) return;
    const timestamp = new Date().toISOString();
    helpRequestsApi.create(query).catch(reportFailure('Sending the help request', () => {
      setHelpRequests(prev => prev.filter(r => !(r.userId === currentUser.id && r.timestamp === timestamp)));
    }));
    setHelpRequests(prev => [...prev, {
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
        timestamp,
        query,
        status: 'pending'
    }]);
    showToast('Help request sent', 'info');
  };

  const handleResolveHelpRequest = (userId: string) => {
    const request = helpRequests.find(req => req.userId === userId && req.status === 'pending');
    
    setHelpRequests(prev => prev.map(req => 
        req.userId === userId && req.status === 'pending'
        ? { ...req, status: 'resolved', resolvedBy: currentUser!.id, resolvedAt: new Date().toISOString() }
        : req
    ));

    if (request) {
        handleSendNotification(
            request.userId,
            `Your help request has been resolved by ${currentUser!.name}. Query: "${request.query.substring(0, 50)}..."`,
            'Normal',
            false
        );
    }
  };
  
  const handleAdminReply = (userId: string, message: string) => {
    setHelpRequests(prev => prev.map(req => {
        if (req.userId === userId) {
            const reply = {
                adminName: currentUser!.name,
                message,
                timestamp: new Date().toISOString()
            };
            return { ...req, adminReplies: [...(req.adminReplies || []), reply] };
        }
        return req;
    }));
  };
  
   const handleSendNotification = (recipientId: string, message: string, priority: 'Normal' | 'Urgent', isTask: boolean) => {
        const notificationId = `notif-${Date.now()}`;
        notificationsApi.create({ recipientId, message, priority, isTask }).catch(reportFailure('Sending the notification', () => {
            setNotifications(prev => prev.filter(n => n.id !== notificationId));
        }));
        const newNotification: Notification = {
            id: notificationId,
            senderId: currentUser!.id,
            senderName: currentUser!.name,
            recipientId,
            message,
            timestamp: new Date().toISOString(),
            status: 'unread',
            priority,
            isTask,
            taskStatus: isTask ? 'pending' : undefined,
        };
        setNotifications(prev => [...prev, newNotification]);
        broadcast({ type: 'notification:new', id: newNotification.id, senderId: newNotification.senderId, senderName: newNotification.senderName, recipientId, message, priority });
    };

    const handleMarkNotificationAsRead = (notificationId: string) => {
        setNotifications(prev => prev.map(n => n.id === notificationId ? { ...n, status: 'read' } : n));
    };

    const handleUpdateTaskStatus = (notificationId: string, taskStatus: 'pending' | 'done') => {
        setNotifications(prev => prev.map(n => n.id === notificationId ? { ...n, taskStatus, status: 'read' } : n));
    };

    const handleReplyToNotification = (notificationId: string, replyMessage: string) => {
        setNotifications(prev => prev.map(n => {
            if (n.id === notificationId) {
                const newReply: NotificationReply = {
                    id: `reply-${Date.now()}`,
                    senderId: currentUser!.id,
                    senderName: currentUser!.name,
                    message: replyMessage,
                    timestamp: new Date().toISOString(),
                };
                return { ...n, replies: [...(n.replies || []), newReply] };
            }
            return n;
        }));
    };
    
    const handleAddUser = (name: string, role: Role, password: string, target?: number) => {
      usersApi.create({ name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@crm.com`, password, role, target })
        .then(res => {
          setUsers(prev => [...prev, { ...res.data, password }]);
          showToast(`${name} added`, 'success');
        })
        .catch(reportFailure(`Adding ${name}`));
    };
    const handleRemoveUser = (userId: string) => {
      const prevUsers = users;
      const reassigned = new Map(cases.filter(c => c.assignedOfficerId === userId).map(c => [c.id, c]));
      usersApi.deactivate(userId).catch(reportFailure('Deactivating the user', () => {
        setUsers(prevUsers);
        setCases(prev => prev.map(c => reassigned.get(c.id) ?? c));
      }));
      setUsers(prev => prev.filter(u => u.id !== userId));
      setCases(prev => prev.map(c => c.assignedOfficerId === userId ? { ...c, assignedOfficerId: UNASSIGNED_USER.id, statusCode: 'UNASSIGNED' } : c));
    };
    const handleUpdateUser = (userId: string, updatedData: Partial<User>) => {
      const prevUser = users.find(u => u.id === userId);
      usersApi.update(userId, updatedData).catch(reportFailure('Saving the user', () => {
        if (prevUser) setUsers(prev => prev.map(u => (u.id === userId ? prevUser : u)));
      }));
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, ...updatedData } : u));
    };
    
    const renderView = () => {
    switch (activeView) {
      case 'dashboard-officer': return <AgentDashboard currentUser={currentUser!} allCases={enrichedCases} onSelectCase={handleSelectCase} />;
      case 'dashboard-manager': return <ManagerDashboard allCases={enrichedCases} coordinators={coordinators} onOpenSendNotificationModal={() => setIsSendNotificationModalOpen(true)} />;
      case 'dashboard-ceo': return <CEODashboard allCases={enrichedCases} coordinators={coordinators} onOpenSendNotificationModal={() => setIsSendNotificationModalOpen(true)} />;
      case 'dashboard-accountant': return <FinanceDashboard allCases={enrichedCases} coordinators={coordinators} onVerifyPayment={handleVerifyPayment} currentUser={currentUser!} />;
      case 'cases': return <OfficerDashboard cases={enrichedCases} onSelectCase={handleSelectCase} currentUser={currentUser!} onAddCase={() => setIsAddCaseModalOpen(true)} onImportCases={() => setIsImportCasesModalOpen(true)} filters={navFilters} clearFilters={clearFilters} coordinators={coordinators} onBulkInactive={handleBulkInactive} onReassign={handleReassign} onQuickLog={(caseId, crm, sub, contact, work, note) => handleStatusChange(caseId, { crmStatus: crm, subStatus: sub, contactStatus: contact, workStatus: work }, note)} />;
      case 'team': return <TeamAllocationView cases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} onReassign={handleReassign} />;
      case 'new-allocations': return <NewAllocationsView cases={enrichedCases.filter(c => c.assignedOfficerId === currentUser?.id && (c.statusCode === 'NEW' || c.statusCode === 'RE-ASSIGN'))} onSelectCase={handleSelectCase} />;
      case 'withdrawn-cases': return <WithdrawnCasesView cases={enrichedCases} coordinators={coordinators} onReactivate={handleReactivateCase} onSelectCase={handleSelectCase} currentUser={currentUser!} onBulkReactivate={handleBulkReactivate} />;
      case 'pending-withdrawals': return <PendingWithdrawalsView cases={enrichedCases} onConfirmWithdrawal={handleConfirmWithdrawal} />;
      case 'users': return <UserManagementView users={users} cases={enrichedCases} onAddUser={handleAddUser} onRemoveUser={handleRemoveUser} onUpdateUser={handleUpdateUser} currentUser={currentUser!} />;
      case 'daily-report': return <DailySummaryReport cases={enrichedCases} coordinators={currentUser!.role === Role.OFFICER ? [currentUser!] : coordinators} date={dailyReportDate} setDate={setDailyReportDate} onSelectOfficer={(officerId: string) => { setNavFilters({ ...navFilters, assignedOfficerId: officerId }); setActiveView('cases'); }} getDailySummaryAI={async () => "AI summary not configured. Set up backend AI service to enable."} onSelectCase={handleSelectCase} />;
      case 'payments': return <PaymentsView cases={enrichedCases} currentUser={currentUser!} onVerifyPayment={handleVerifyPayment} />;
      case 'system-audit': return <AdminAuditView loginHistory={loginHistory} users={users} />;
      case 'help-requests': return <HelpRequestsView helpRequests={helpRequests} onResolveHelpRequest={handleResolveHelpRequest} users={users} onAdminReply={handleAdminReply} />;
      case 'duplicates-review': return <DuplicatesReview currentUser={currentUser!} allCases={enrichedCases} users={users} onSelectCase={handleSelectCase} onCaseDeleted={() => setDataRefreshKey(k => k + 1)} />;
      case 'notification-center': return <NotificationCenterView notifications={notifications} users={users} currentUser={currentUser!} />;
      case 'dashboard-officer-summary': return <OfficerSummaryDashboard coordinators={coordinators} cases={enrichedCases} />;
      case 'annual-forecast': return <AnnualForecastReport cases={enrichedCases} coordinators={coordinators} />;
      case 'portfolio-aging': return <RecoveryFunnelReport allCases={enrichedCases} coordinators={coordinators} />;
      case 'status-matrix': return <StatusMatrixReport cases={enrichedCases} coordinators={coordinators} />;
      case 'allocation-report': return <AllocationReportView allocationLog={allocationLog} users={users} onOpenImportModal={() => setIsImportCasesModalOpen(true)} cases={enrichedCases} />;
      case 'ai-insights': return <AiPortfolioDashboard allCases={enrichedCases} onSelectCase={handleSelectCase} />;
      case 'ai-forecast': return <ForecastChart allCases={enrichedCases} />;
      case 'ceo-command': return <CEOAdvancedDashboard allCases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} />;
      case 'hr-dashboard': return <HRDashboard users={users} currentUser={currentUser!} />;
      case 'attendance-portal': return <AttendancePortal currentUser={currentUser!} allUsers={users} />;
      case 'productivity': return <ProductivityDashboard currentUser={currentUser!} />;
      case 'portfolio-intelligence': return <PortfolioIntelligence allCases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} />;
      case 'portfolio-aging-ai': return <PortfolioAgingDashboard allCases={enrichedCases} />;
      case 'summary-report': return <SummaryWiseReport allCases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} />;
      case 'kanban': return <KanbanBoard cases={enrichedCases} onSelectCase={handleSelectCase} currentUser={currentUser!} />;
      case 'promise-dashboard': return <PromiseDashboard allCases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} />;
      case 'commission': return <CommissionCalculator allCases={enrichedCases} coordinators={coordinators} />;
      case 'bank-drafts': return <BankDraftTracker cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'liability-emails': return <LiabilityEmail cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'workflow-automation': return <WorkflowAutomation currentUserRole={currentUser!.role} />;
      case 'work-queue': return <WorkQueue cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'debtor-portal': return <DebtorPortal cases={enrichedCases} currentUser={currentUser!} />;
      case 'custom-reports': return <CustomReportBuilder cases={enrichedCases} coordinators={coordinators} currentUser={currentUser!} />;
      case 'legal': return <LegalModule allCases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'cheque-tracker': return <ChequeTracker cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'call-logger': return <CallDispositionLogger cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'field-visits': return <FieldVisitModule cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'team-floor': return <TeamFloor users={users} cases={enrichedCases} currentUser={currentUser!} activeView={activeView} onSelectCase={handleSelectCase} />;
      case 'vintage-ai': return <VintageAnalyzer cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'tracing-tools': return <PakistanSkipTracing cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'pk-tracing': return <PakistanSkipTracing cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'recovery-coach': return <RecoveryCoach cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'activity-log': return <OfficerActivityLog users={users} cases={enrichedCases} loginHistory={loginHistory} currentUser={currentUser!} />;
      case 'bulk-comms': return <BulkComms cases={enrichedCases} currentUser={currentUser!} />;
      case 'recall-engine': return <RecallEngine cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'connected-debtors': return <DuplicateDetector cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'case-intake': return <AICaseIntake currentUser={currentUser!} />;
      case 'negotiation-sim': return <NegotiationSim currentUser={currentUser!} />;
      case 'bank-intel': return <BankIntelligence cases={enrichedCases} currentUser={currentUser!} />;
      case 'voice-studio': return <VoiceCallStudio cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'exec-dashboard': return <ExecutiveDashboard cases={enrichedCases} users={users} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'officer-xp': return <OfficerXP cases={enrichedCases} users={users} currentUser={currentUser!} />;
      case 'family-network': return <FamilyNetwork cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'crystal-ball': return <CrystalBall cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;
      case 'import-center': return <ImportCenter users={users} currentUser={currentUser!} onImported={() => setDataRefreshKey(k => k + 1)} />;
      case 'payment-reconciliation': return <ReconciliationView currentUser={currentUser!} onBalancesChanged={() => setDataRefreshKey(k => k + 1)} />;
      case 'compliance-trail': return <ComplianceTrailView users={users} onSelectCase={handleSelectCase} />;
      case 'daily-focus': return <DailyFocus cases={enrichedCases} currentUser={currentUser!} onSelectCase={handleSelectCase} />;

      // Placeholder views
      case 'search': return <CaseSearchView allCases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} currentUser={currentUser!} />;

      case 'case-detail': {
        // Still waiting for API — show skeleton, don't redirect
        if (!casesLoaded && !selectedCaseData) {
          return (
            <div className="flex items-center justify-center h-64">
              <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2" style={{ borderColor: '#F28C28' }} />
            </div>
          );
        }
        // Data loaded but case not found (deleted / wrong ID)
        if (!selectedCaseData?.debtor || !selectedCaseData?.loan) {
          return (
            <div className="flex flex-col items-center justify-center h-64 gap-4">
              <p className="text-lg font-semibold" style={{ color: 'var(--color-text-primary)' }}>Case not found</p>
              <button
                onClick={() => { setActiveView(prevCaseView); setSelectedCaseId(null); }}
                className="px-4 py-2 rounded-lg text-white text-sm font-bold"
                style={{ background: '#1B2A4A' }}
              >Go Back</button>
            </div>
          );
        }
        const goBack = () => { setActiveView(prevCaseView); setSelectedCaseId(null); };
        return (
          // -mx-4 -mb-4 escapes the Layout main's px-4 pb-4 padding → true full-width page
          <div className="-mx-4 -mb-4">
            {/* ── Sticky page header ── */}
            <div className="sticky top-0 z-40 flex items-center justify-between px-5 py-3 border-b border-[var(--color-border)] shadow-md" style={{ background: 'var(--color-sidebar-bg)' }}>
              <div className="flex items-center gap-4 min-w-0">
                <button onClick={goBack} className="flex items-center gap-1.5 text-sm font-medium text-gray-400 hover:text-white transition flex-shrink-0">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                  Back
                </button>
                <div className="w-px h-5 bg-white/20 flex-shrink-0" />
                <div className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
                  style={{ background: 'linear-gradient(135deg, var(--gradient-start), var(--gradient-end))' }}>
                  {selectedCaseData.debtor.name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">{selectedCaseData.debtor.name}</h2>
                  <div className="flex items-center gap-2 text-xs text-gray-400 flex-wrap">
                    <span>A/C: <strong className="text-gray-300">{selectedCaseData.loan.accountNumber}</strong></span>
                    <span className="text-gray-600">|</span>
                    <span>{selectedCaseData.loan.bank}{selectedCaseData.loan.product ? ` — ${selectedCaseData.loan.product}` : ''}</span>
                    <span className="text-gray-600">|</span>
                    <span className="text-orange-400 font-bold">{formatCurrency(selectedCaseData.loan.currentBalance, selectedCaseData.loan.currency)}</span>
                    {currentUser!.role !== Role.OFFICER && (<><span className="text-gray-600">|</span><span>Officer: <strong className="text-gray-300">{selectedCaseData.officer.name}</strong></span></>)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className={`px-2.5 py-1 text-xs font-bold rounded-full ${getStatusPillClasses(selectedCaseData.crmStatus)}`}>{selectedCaseData.crmStatus}</span>
                {selectedCaseData.subStatus && (selectedCaseData.subStatus as string) !== '' && (
                  <span className={`px-2.5 py-1 text-xs font-bold rounded-full ${getSubStatusPillClasses(selectedCaseData.subStatus)}`}>{selectedCaseData.subStatus}</span>
                )}
                <div className="w-px h-6 bg-white/10" />
                <button onClick={() => navigateCase('prev')} title="Previous case (←)" className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-400 hover:text-white transition text-xs">←</button>
                <button onClick={() => navigateCase('next')} title="Next case (→)" className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-400 hover:text-white transition text-xs">→</button>
                <div className="w-px h-6 bg-white/10" />
                <button
                  onClick={() => window.open(`${window.location.origin}${window.location.pathname}?caseId=${selectedCaseData.id}`, '_blank')}
                  title="Open in new browser tab"
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-gray-400 hover:text-white transition text-xs font-medium">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                  New Tab
                </button>
                <div className="w-px h-6 bg-white/10" />
                <button onClick={goBack} title="Close (Esc)" className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-400 hover:text-white transition">
                  {ICONS.close('h-4 w-4')}
                </button>
              </div>
            </div>
            {/* ── Body — scrolls with main ── */}
            <div style={{ background: 'var(--color-bg-primary)' }}>
              <CaseDetailView
                caseData={selectedCaseData}
                allCases={enrichedCases}
                onClose={goBack}
                onUpdateCase={handleUpdateCase}
                onUpdateCaseDetails={handleUpdateCaseDetails}
                currentUser={currentUser!}
                onStatusChange={handleStatusChange}
                coordinators={coordinators}
                onReassign={handleReassign}
                users={users}
                onInitiateNip={handleInitiateNip}
                onInitiatePaid={handleInitiatePaid}
                onAutoAdvance={() => navigateCase('next')}
                onDeleteCase={handleDeleteCase}
              />
              <div className="border-t border-[var(--color-border)]" style={{ background: 'var(--color-bg-primary)' }}>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-6">
                  {currentUser!.role !== Role.CEO && currentUser!.role !== Role.FINANCE && (
                    <TracingPanel caseData={selectedCaseData} currentUser={currentUser!} allCases={enrichedCases} />
                  )}
                  <AiInsightsPanel caseData={selectedCaseData} currentUser={currentUser!} />
                </div>
              </div>
            </div>
          </div>
        );
      }

      default: return <PlaceholderView title={activeView} />;
    }
  };

  if (authLoading) {
    return (
      <div className="w-full min-h-screen flex items-center justify-center p-4">
        <div className="text-text-secondary text-lg">Loading...</div>
      </div>
    );
  }

  if (!currentUser) {
    return <Login onLogin={handleLogin} />;
  }

  // Attendance enforcement gate — Officers must check in before accessing CRM
  if (!hasCheckedIn && currentUser.role === Role.OFFICER) {
    return <AttendancePopup currentUser={currentUser} onCheckIn={(wasLate?: boolean) => {
      setHasCheckedIn(true);
      // Auto-notify managers if officer was late
      if (wasLate) {
        const managers = users.filter(u => u.role === Role.MANAGER || u.role === Role.ADMIN);
        managers.forEach(mgr => {
          handleSendNotification(
            mgr.id,
            `Late check-in: ${currentUser.name} checked in at ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}`,
            'Urgent',
            false
          );
        });
      }
    }} />;
  }

  if (!hasCheckedIn) {
    return (
      <div className="w-full min-h-screen flex items-center justify-center p-4" style={{ background: 'linear-gradient(135deg, #1B2A4A 0%, #2D4470 50%, #1B2A4A 100%)' }}>
        <div className="panel p-10 max-w-md text-center space-y-5 animate-fade-in-up" style={{ background: 'white' }}>
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full animate-float" style={{ background: '#F28C28' }}>
            <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <h2 className="text-xl font-extrabold" style={{ color: '#1B2A4A' }}>{checkingIn ? 'Marking Attendance...' : 'Good Morning!'}</h2>
            <p className="text-sm text-text-secondary mt-1">
              {checkingIn ? 'Please wait while we record your check-in' : `Welcome, ${currentUser.name}. Please check in to start your day.`}
            </p>
          </div>
          <div className="text-3xl font-bold font-mono" style={{ color: '#1B2A4A' }}>
            {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}
          </div>
          <p className="text-xs text-text-tertiary">{new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
          {!checkingIn && (
            <button
              onClick={() => {
                setCheckingIn(true);
                apiClient.post('/api/hr/attendance/check-in')
                  .then(() => setHasCheckedIn(true))
                  .catch(() => setHasCheckedIn(true))
                  .finally(() => setCheckingIn(false));
              }}
              className="px-8 py-3 text-sm font-bold rounded-lg text-white transition-all hover:scale-105"
              style={{ background: '#F28C28' }}
            >
              Check In Now
            </button>
          )}
          <p className="text-xs text-text-tertiary">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            {' — '}
            {new Date().toLocaleTimeString()}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <AiCopilot allCases={enrichedCases} coordinators={coordinators} onSelectCase={handleSelectCase} currentUser={currentUser!} />
      <Layout
        currentUser={currentUser}
        onLogout={handleLogout}
        navItems={SIDEBAR_NAV_ITEMS}
        activeView={activeView}
        setActiveView={setActiveView}
        onHomeClick={() => {
            const firstView = SIDEBAR_NAV_ITEMS.find(i => i.view && i.roles?.includes(currentUser.role))?.view || 'dashboard';
            setActiveView(firstView);
        }}
        helpRequests={helpRequests}
        onRequestHelp={handleRequestHelp}
        onResolveHelpRequest={handleResolveHelpRequest}
        onGlobalSearch={handleGlobalSearch}
        theme={theme}
        setTheme={setTheme}
        notifications={notifications}
        onMarkNotificationAsRead={handleMarkNotificationAsRead}
        onUpdateTaskStatus={handleUpdateTaskStatus}
        onReplyToNotification={handleReplyToNotification}
        isLive={isLive}
        onCheckOut={handleCheckOut}
        totalCasesCount={totalCasesCount}
        onExportBackup={handleExportBackup}
        hideSidebar={activeView === 'case-detail'}
      >
        <Suspense fallback={
          <div className="flex items-center justify-center h-64">
            <div className="flex flex-col items-center gap-3">
              <div className="w-10 h-10 border-3 border-[var(--color-primary)] border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-text-tertiary">Loading module...</p>
            </div>
          </div>
        }>
          {renderView()}
        </Suspense>
      </Layout>
      {isAddCaseModalOpen && <AddCaseModal isOpen={isAddCaseModalOpen} onClose={() => setIsAddCaseModalOpen(false)} onSubmit={handleAddCase} coordinators={coordinators} allCases={enrichedCases} currentUser={currentUser} />}
      {isImportCasesModalOpen && <ImportCasesModal isOpen={isImportCasesModalOpen} onClose={() => setIsImportCasesModalOpen(false)} onImport={handleImportCases} instructions="Please ensure your file has the following columns: Sr no, Account No, Case Name, Product, Sub-Product, Bank, Remaining OS, Case Status Code, BucketRecovery, Type" fileType=".csv, .txt" />}
      {isSendNotificationModalOpen && <SendNotificationModal isOpen={isSendNotificationModalOpen} onClose={() => setIsSendNotificationModalOpen(false)} onSend={handleSendNotification} coordinators={coordinators} />}
      
        {modalState.type === 'NIP' && modalState.caseData && (
            <NipWorkflowModal 
                isOpen={true}
                onClose={handleCloseWorkflowModals}
                onSubmit={handleNipSubmit}
                caseData={modalState.caseData}
                initialNotes={modalState.initialNotes || ''}
            />
        )}
         {modalState.type === 'PAID' && modalState.caseData && (
            <LogPaymentModal 
                isOpen={true}
                onClose={handleCloseWorkflowModals}
                onSubmit={handlePaymentSubmit}
                caseData={modalState.caseData}
                initialNotes={modalState.initialNotes}
                initialSubStatus={modalState.initialStatuses?.subStatus}
            />
        )}
    {/* === SESSION TIMEOUT WARNING === */}
    {showIdleWarning && (
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[9998] flex items-center justify-center p-4 animate-fade-in">
        <div className="panel p-8 max-w-sm text-center space-y-4 animate-fade-in-up" style={{ background: 'var(--glass-bg)' }}>
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-100 dark:bg-amber-900/30">
            <svg className="w-7 h-7 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
          </div>
          <div>
            <h3 className="text-lg font-bold text-text-primary">Session Expiring</h3>
            <p className="text-sm text-text-secondary mt-1">You will be logged out in <strong className="text-amber-600">2 minutes</strong> due to inactivity.</p>
          </div>
          <button
            onClick={() => setShowIdleWarning(false)}
            className="px-6 py-2.5 text-sm font-bold rounded-lg text-white transition-all hover:scale-105"
            style={{ background: 'var(--color-accent)' }}
          >
            I'm Still Here
          </button>
        </div>
      </div>
    )}
    {/* === GLOBAL TOAST NOTIFICATION === */}
    {toast && (
      <div className={`fixed bottom-5 right-5 z-[9999] px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium text-white animate-fade-in-up flex items-center gap-2 ${
        toast.type === 'success' ? 'bg-emerald-600' : toast.type === 'error' ? 'bg-red-600' : 'bg-blue-600'
      }`} style={{ animationDuration: '0.2s' }}>
        {toast.type === 'success' && <span>✓</span>}
        {toast.type === 'error' && <span>✕</span>}
        {toast.type === 'info' && <span>ℹ</span>}
        {toast.message}
      </div>
    )}
    </>
  );
};

// Error Boundary wrapper
class ErrorBoundary extends React.Component<{ children: React.ReactNode; fallback?: string }, { hasError: boolean; error?: Error }> {
  constructor(props: any) { super(props); this.state = { hasError: false }; }
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 text-center">
          <p className="text-red-500 font-bold">Something went wrong in {this.props.fallback || 'this section'}.</p>
          <p className="text-sm text-[var(--color-text-secondary)] mt-2">{this.state.error?.message}</p>
          <button onClick={() => this.setState({ hasError: false })} className="mt-3 btn-secondary px-4 py-2 text-sm">Try Again</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default App;