import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { User } from '../../types';

// ── Types ────────────────────────────────────────────────────────────────────
interface GeoLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  address?: string;
}

interface Session {
  checkIn: string;
  checkOut?: string;
  ipAddress: string;
  networkName: string;
  location?: GeoLocation;
}

interface AttendanceRecord {
  id: string;
  officerId: string;
  officerName: string;
  date: string; // YYYY-MM-DD
  sessions: Session[];
  status: 'present' | 'late' | 'half-day' | 'absent' | 'leave';
  leaveType?: 'Sick' | 'Annual' | 'Casual' | 'Emergency' | 'Unpaid';
  totalHours: number;
  remarks: string;
  tracingNotes: any[];
  attachments: any[];
}

interface LeaveRequest {
  id: string;
  officerId: string;
  officerName: string;
  leaveType: 'Sick' | 'Casual' | 'Annual';
  date: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
}

interface AttendancePopupProps {
  currentUser: User;
  onCheckIn: (wasLate?: boolean) => void;
}

// ── Constants ────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'rv_attendance_v2';
const LEAVE_REQUESTS_KEY = 'rv_leave_requests';
const LATE_THRESHOLD_HOUR = 9;

// Leave policy
const POLICY = {
  sickPerYear: 8,
  casualPerYear: 8,
  annualPerYear: 16,
  latesPerLeaveDeduction: 4,
  maxLeavesPerMonth: 2,
};

// ── Helpers ──────────────────────────────────────────────────────────────────
const loadRecords = (): AttendanceRecord[] => {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
};

const saveRecords = (records: AttendanceRecord[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {}
};

const loadLeaveRequests = (): LeaveRequest[] => {
  try {
    const s = localStorage.getItem(LEAVE_REQUESTS_KEY);
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
};

const saveLeaveRequests = (requests: LeaveRequest[]) => {
  try {
    localStorage.setItem(LEAVE_REQUESTS_KEY, JSON.stringify(requests));
  } catch {}
};

const toDateStr = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

const getGreeting = (hour: number): string => {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

const getNetworkInfo = (): Promise<{ ip: string; network: string }> =>
  new Promise(resolve => {
    const fallback = () => resolve({ ip: 'unknown', network: 'Not detected' });
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('');
      pc.createOffer().then(o => pc.setLocalDescription(o)).catch(fallback);
      const seen = new Set<string>();
      pc.onicecandidate = e => {
        if (!e.candidate) return;
        const m = e.candidate.candidate.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/);
        if (m && !seen.has(m[1]) && !m[1].startsWith('0.')) {
          seen.add(m[1]);
          pc.close();
          const ip = m[1];
          const network = ip.startsWith('192.168') ? 'Office WiFi' :
            ip.startsWith('10.') ? 'Corporate LAN' :
            ip.startsWith('172.') ? 'VPN Network' : 'External';
          resolve({ ip, network });
        }
      };
      setTimeout(() => { pc.close(); fallback(); }, 2000);
    } catch { fallback(); }
  });

const generateId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

// ── Geolocation ─────────────────────────────────────────────────────────────
const getLocation = (): Promise<GeoLocation | null> =>
  new Promise(resolve => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });

// ── Component ────────────────────────────────────────────────────────────────
const AttendancePopup: React.FC<AttendancePopupProps> = ({ currentUser, onCheckIn }) => {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [records, setRecords] = useState<AttendanceRecord[]>(loadRecords);
  const [networkInfo, setNetworkInfo] = useState({ ip: 'Detecting...', network: 'Detecting...' });
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkedIn, setCheckedIn] = useState(false);
  const [isLate, setIsLate] = useState(false);
  const [locationInfo, setLocationInfo] = useState<{ status: 'detecting' | 'granted' | 'denied' | 'unavailable'; data: GeoLocation | null }>({ status: 'detecting', data: null });
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveType, setLeaveType] = useState<'Sick' | 'Casual' | 'Annual'>('Casual');
  const [leaveDate, setLeaveDate] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveSubmitted, setLeaveSubmitted] = useState(false);

  // Clock tick
  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Detect network
  useEffect(() => {
    getNetworkInfo().then(setNetworkInfo);
  }, []);

  // Detect location on mount
  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationInfo({ status: 'unavailable', data: null });
      return;
    }
    getLocation().then(loc => {
      if (loc) {
        setLocationInfo({ status: 'granted', data: loc });
      } else {
        setLocationInfo({ status: 'denied', data: null });
      }
    });
  }, []);

  // ── Computed data ──────────────────────────────────────────────────────────
  const today = toDateStr(currentTime);
  const currentYear = currentTime.getFullYear();
  const currentMonth = currentTime.getMonth();

  const myRecords = useMemo(
    () => records.filter(r => r.officerId === currentUser.id),
    [records, currentUser.id]
  );

  const myYearRecords = useMemo(
    () => myRecords.filter(r => r.date.startsWith(String(currentYear))),
    [myRecords, currentYear]
  );

  const myMonthRecords = useMemo(
    () => myYearRecords.filter(r => {
      const d = new Date(r.date);
      return d.getMonth() === currentMonth;
    }),
    [myYearRecords, currentMonth]
  );

  // Leave balance calculations
  const leaveBalance = useMemo(() => {
    const sickUsed = myYearRecords.filter(r => r.status === 'leave' && r.leaveType === 'Sick').length;
    const casualUsed = myYearRecords.filter(r => r.status === 'leave' && r.leaveType === 'Casual').length;
    const annualUsed = myYearRecords.filter(r => r.status === 'leave' && r.leaveType === 'Annual').length;
    const lateThisMonth = myMonthRecords.filter(r => r.status === 'late').length;
    const leavesThisMonth = myMonthRecords.filter(r => r.status === 'leave').length;
    const totalLateYear = myYearRecords.filter(r => r.status === 'late').length;
    const lateDeductions = Math.floor(totalLateYear / POLICY.latesPerLeaveDeduction);

    return {
      sickUsed,
      sickRemaining: Math.max(0, POLICY.sickPerYear - sickUsed),
      casualUsed,
      casualRemaining: Math.max(0, POLICY.casualPerYear - casualUsed),
      annualUsed,
      annualRemaining: Math.max(0, POLICY.annualPerYear - annualUsed),
      lateThisMonth,
      leavesThisMonth,
      totalLateYear,
      lateDeductions,
    };
  }, [myYearRecords, myMonthRecords]);

  // Last 7 days attendance history
  const recentHistory = useMemo(() => {
    const days: { date: string; dayLabel: string; record?: AttendanceRecord }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(currentTime);
      d.setDate(d.getDate() - i);
      const dateStr = toDateStr(d);
      const dayLabel = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const record = myRecords.find(r => r.date === dateStr);
      days.push({ date: dateStr, dayLabel, record });
    }
    return days;
  }, [myRecords, currentTime]);

  // ── Check-in handler ───────────────────────────────────────────────────────
  const handleCheckIn = useCallback(async () => {
    setCheckingIn(true);

    const now = new Date();
    const isLateCheckIn = now.getHours() >= LATE_THRESHOLD_HOUR;
    setIsLate(isLateCheckIn);

    const [net, loc] = await Promise.all([getNetworkInfo(), getLocation()]);
    if (loc) setLocationInfo({ status: 'granted', data: loc });
    const todayStr = toDateStr(now);

    const existingIdx = records.findIndex(
      r => r.officerId === currentUser.id && r.date === todayStr
    );

    const session: Session = {
      checkIn: now.toISOString(),
      ipAddress: net.ip,
      networkName: net.network,
      location: loc || undefined,
    };

    let updated: AttendanceRecord[];

    if (existingIdx >= 0) {
      updated = [...records];
      updated[existingIdx] = {
        ...updated[existingIdx],
        sessions: [...updated[existingIdx].sessions, session],
        status: isLateCheckIn ? 'late' : updated[existingIdx].status,
      };
    } else {
      const newRecord: AttendanceRecord = {
        id: generateId(),
        officerId: currentUser.id,
        officerName: currentUser.name,
        date: todayStr,
        sessions: [session],
        status: isLateCheckIn ? 'late' : 'present',
        totalHours: 0,
        remarks: isLateCheckIn ? 'Late check-in' : '',
        tracingNotes: [],
        attachments: [],
      };
      updated = [...records, newRecord];
    }

    saveRecords(updated);
    setRecords(updated);
    setCheckedIn(true);

    // Short delay to show success state, then dismiss
    setTimeout(() => {
      onCheckIn(isLateCheckIn);
    }, isLateCheckIn ? 2200 : 1500);
  }, [records, currentUser, onCheckIn]);

  // ── Leave request handler ──────────────────────────────────────────────────
  const handleLeaveSubmit = useCallback(() => {
    if (!leaveDate || !leaveReason.trim()) return;

    // Save leave request
    const requests = loadLeaveRequests();
    const newReq: LeaveRequest = {
      id: generateId(),
      officerId: currentUser.id,
      officerName: currentUser.name,
      leaveType,
      date: leaveDate,
      reason: leaveReason.trim(),
      status: 'pending',
      submittedAt: new Date().toISOString(),
    };
    saveLeaveRequests([...requests, newReq]);

    // Also create an attendance record for the leave date
    const existingIdx = records.findIndex(
      r => r.officerId === currentUser.id && r.date === leaveDate
    );
    let updated: AttendanceRecord[];
    if (existingIdx >= 0) {
      updated = [...records];
      updated[existingIdx] = {
        ...updated[existingIdx],
        status: 'leave',
        leaveType,
        remarks: `Leave: ${leaveReason.trim()}`,
      };
    } else {
      updated = [...records, {
        id: generateId(),
        officerId: currentUser.id,
        officerName: currentUser.name,
        date: leaveDate,
        sessions: [],
        status: 'leave' as const,
        leaveType,
        totalHours: 0,
        remarks: `Leave: ${leaveReason.trim()}`,
        tracingNotes: [],
        attachments: [],
      }];
    }
    saveRecords(updated);
    setRecords(updated);
    setLeaveSubmitted(true);
    setTimeout(() => {
      setShowLeaveModal(false);
      setLeaveSubmitted(false);
      setLeaveDate('');
      setLeaveReason('');
    }, 1800);
  }, [leaveDate, leaveReason, leaveType, currentUser, records]);

  // ── Status badge helper ────────────────────────────────────────────────────
  const statusBadge = (status?: string) => {
    switch (status) {
      case 'present':
        return { pill: 'pill-success', label: 'Present' };
      case 'late':
        return { pill: 'pill-warning', label: 'Late' };
      case 'leave':
        return { pill: 'pill-info', label: 'Leave' };
      case 'half-day':
        return { pill: 'pill-secondary', label: 'Half day' };
      case 'absent':
        return { pill: 'pill-danger', label: 'Absent' };
      default:
        return { pill: 'pill-secondary', label: '--' };
    }
  };

  // ── Leave Balance Bar ──────────────────────────────────────────────────────
  const LeaveBar: React.FC<{ label: string; used: number; total: number }> = ({ label, used, total }) => {
    const pct = Math.min(100, (used / total) * 100);
    const fill = pct >= 90 ? 'bg-[var(--color-danger)]' : pct >= 70 ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-primary)]';
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs text-text-primary">{label}</span>
          <span className="font-mono text-[11px] text-text-secondary">{used}/{total} used</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
          <div className={`h-full rounded-full transition-all duration-700 ease-out ${fill}`} style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const greeting = getGreeting(currentTime.getHours());
  const timeStr = currentTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  const dateStr = currentTime.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
  const PANEL_TITLE_CLASS = 'text-sm font-semibold text-text-primary';
  const TH_CLASS = 'px-3 py-2 text-left text-xs font-medium text-text-secondary bg-[var(--color-bg-tertiary)]';
  const FIELD_LABEL_CLASS = 'mb-1.5 block text-xs font-medium text-text-secondary';
  const spinner = (
    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
  const lateTone = leaveBalance.lateThisMonth >= 3 ? 'text-[var(--color-danger)]' : leaveBalance.lateThisMonth >= 2 ? 'text-[var(--color-warning)]' : 'text-text-primary';
  const leavesTone = leaveBalance.leavesThisMonth >= POLICY.maxLeavesPerMonth ? 'text-[var(--color-danger)]' : 'text-text-primary';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-bg-primary)] p-4 animate-fade-in">
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-floating animate-fade-in-up"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-b border-[var(--color-border)] px-6 pb-5 pt-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-text-tertiary">RecoVantage HR</p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[22px] font-semibold leading-tight tracking-tight text-text-primary">
                {greeting}, {currentUser.name}
              </h2>
              <p className="mt-1 text-[13px] text-text-secondary">Check in to start your work day.</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[26px] font-medium leading-tight text-text-primary">{timeStr}</p>
              <p className="text-[12px] text-text-tertiary">{dateStr}</p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-5 px-6 py-5">

          {/* Location status */}
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-3 py-2 text-xs">
            {locationInfo.status === 'detecting' ? (
              <>
                <span className="text-text-tertiary">{spinner}</span>
                <span className="text-text-secondary">Detecting your location</span>
              </>
            ) : locationInfo.status === 'granted' && locationInfo.data ? (
              <>
                <span className="h-2 w-2 rounded-full bg-[var(--color-success)]" aria-hidden="true" />
                <span className="font-medium text-[var(--color-success)]">Location captured</span>
                <span className="font-mono text-[11px] text-text-tertiary">({locationInfo.data.latitude.toFixed(4)}, {locationInfo.data.longitude.toFixed(4)})</span>
                <span className="text-[11px] text-text-tertiary">&middot; <span className="font-mono">{locationInfo.data.accuracy}m</span> accuracy</span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-[var(--color-warning)]" aria-hidden="true" />
                <span className="font-medium text-[var(--color-warning)]">Location access denied</span>
                <span className="text-[11px] text-text-tertiary">Allow location in browser settings.</span>
              </>
            )}
          </div>

          {/* Check-in */}
          {!checkedIn ? (
            <div>
              <button
                onClick={handleCheckIn}
                disabled={checkingIn || locationInfo.status === 'detecting'}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--color-accent)] px-8 text-sm font-medium text-[var(--color-bg-secondary)] hover:bg-[var(--color-accent-dark)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              >
                {checkingIn ? (
                  <>{spinner} Recording check-in</>
                ) : locationInfo.status === 'detecting' ? (
                  <>{spinner} Waiting for location</>
                ) : (
                  'Check in now'
                )}
              </button>
              <p className="mt-2 text-[12px] text-text-tertiary">
                {currentTime.getHours() >= LATE_THRESHOLD_HOUR
                  ? 'Check-in after 9:00 AM is marked as late.'
                  : 'Office hours start at 9:00 AM.'}
              </p>
            </div>
          ) : (
            <div
              role="status"
              className={`rounded-lg px-4 py-3 animate-fade-in-up ${isLate ? 'bg-[var(--color-warning-light)] text-[var(--color-warning)]' : 'bg-[var(--color-success-light)] text-[var(--color-success)]'}`}
            >
              <p className="text-sm font-medium">{isLate ? 'Late check-in recorded' : 'Checked in'}</p>
              <p className="mt-0.5 text-xs">
                {isLate
                  ? 'Your late arrival has been noted. Your manager has been notified.'
                  : 'Your check-in has been recorded.'}
              </p>
              {locationInfo.data && (
                <p className="mt-1.5 font-mono text-[11px] text-text-tertiary">
                  Location recorded: {locationInfo.data.latitude.toFixed(4)}, {locationInfo.data.longitude.toFixed(4)}
                </p>
              )}
            </div>
          )}

          {/* Monthly target (after check-in) */}
          {checkedIn && currentUser.target && (
            <div className={`${PANEL_CLASS} flex items-center justify-between p-4 animate-fade-in-up`}>
              <span className="text-xs text-text-secondary">Monthly collection target</span>
              <span className="font-mono text-sm font-medium text-text-primary">AED {currentUser.target?.toLocaleString()}</span>
            </div>
          )}

          {/* Leave balance */}
          <div className={`${PANEL_CLASS} space-y-4 p-5`}>
            <div className="flex items-center justify-between">
              <h3 className={PANEL_TITLE_CLASS}>Leave balance, {currentYear}</h3>
              <span className="text-[12px] text-text-secondary">
                <span className="font-mono text-text-primary">{leaveBalance.sickRemaining + leaveBalance.casualRemaining + leaveBalance.annualRemaining}</span> days remaining
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <LeaveBar label="Sick leave" used={leaveBalance.sickUsed} total={POLICY.sickPerYear} />
              <LeaveBar label="Casual leave" used={leaveBalance.casualUsed} total={POLICY.casualPerYear} />
              <LeaveBar label="Annual leave" used={leaveBalance.annualUsed} total={POLICY.annualPerYear} />
            </div>

            {/* Late and leave counts for the month */}
            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] sm:grid-cols-2">
              <div className="bg-[var(--color-bg-secondary)] px-3.5 py-3">
                <p className="text-[12px] text-text-tertiary">Lates this month</p>
                <p className={`mt-1 font-mono text-[19px] font-medium leading-tight ${lateTone}`}>{leaveBalance.lateThisMonth}</p>
                <p className="mt-0.5 text-[11px] text-text-tertiary">
                  {leaveBalance.lateThisMonth >= 3
                    ? `${leaveBalance.lateThisMonth} lates this month. One more and a leave is deducted.`
                    : leaveBalance.lateThisMonth >= 2
                      ? `${4 - leaveBalance.lateThisMonth} more lates until leave deduction`
                      : '4 lates = 1 leave deducted'}
                </p>
              </div>

              <div className="bg-[var(--color-bg-secondary)] px-3.5 py-3">
                <p className="text-[12px] text-text-tertiary">Leaves this month</p>
                <p className={`mt-1 font-mono text-[19px] font-medium leading-tight ${leavesTone}`}>{leaveBalance.leavesThisMonth}</p>
                <p className="mt-0.5 text-[11px] text-text-tertiary">
                  {leaveBalance.leavesThisMonth >= POLICY.maxLeavesPerMonth
                    ? 'Limit reached. Further leaves cause salary deduction.'
                    : `${leaveBalance.leavesThisMonth}/${POLICY.maxLeavesPerMonth} used (max ${POLICY.maxLeavesPerMonth} per month)`}
                </p>
              </div>
            </div>

            {/* Policy note */}
            <p className="text-[11px] text-text-tertiary">
              Policy: 4 late arrivals = 1 leave deducted. 8 sick, 8 casual and 16 annual leaves per year. Max 2 leaves per month before salary deduction.
            </p>
          </div>

          {/* Last 7 days */}
          <div className={`${PANEL_CLASS} overflow-hidden`}>
            <h3 className={`${PANEL_TITLE_CLASS} border-b border-[var(--color-border)] px-4 py-2.5`}>Attendance, last 7 days</h3>
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th scope="col" className={TH_CLASS}>Date</th>
                  <th scope="col" className={TH_CLASS}>Check-in</th>
                  <th scope="col" className={TH_CLASS}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {recentHistory.map(day => {
                  const badge = statusBadge(day.record?.status);
                  const checkInTime = day.record?.sessions?.[0]?.checkIn;
                  const isToday = day.date === today;
                  return (
                    <tr key={day.date} className={isToday ? 'bg-[var(--color-bg-muted)]' : undefined}>
                      <td className="px-3 py-2">
                        <span className={isToday ? 'font-medium text-text-primary' : 'text-text-secondary'}>{day.dayLabel}</span>
                        {isToday && <span className="ml-2 text-[11px] text-text-accent">Today</span>}
                      </td>
                      <td className="px-3 py-2 font-mono text-text-secondary">
                        {checkInTime ? fmtTime(checkInTime) : '--'}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-block px-2 py-0.5 text-[11px] ${badge.pill}`}>{badge.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Leave request */}
          <div>
            <button onClick={() => setShowLeaveModal(true)} className="btn-secondary px-4 py-2 text-xs">
              Apply for leave
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-6 py-2.5">
          <p className="font-mono text-[11px] text-text-tertiary">
            IP {networkInfo.ip} &middot; {networkInfo.network}
            {locationInfo.data && (<> &middot; GPS {locationInfo.data.latitude.toFixed(4)}, {locationInfo.data.longitude.toFixed(4)}</>)}
          </p>
        </div>
      </div>

      {/* Leave request modal */}
      {showLeaveModal && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4 animate-fade-in"
          onClick={() => !leaveSubmitted && setShowLeaveModal(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-floating animate-fade-in-up"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
              <h3 className={PANEL_TITLE_CLASS}>Apply for leave</h3>
              <button
                onClick={() => setShowLeaveModal(false)}
                aria-label="Close"
                className="text-text-tertiary hover:text-text-primary"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {leaveSubmitted ? (
              <div role="status" className="p-8 text-center animate-fade-in-up">
                <svg className="mx-auto mb-2 h-7 w-7 text-[var(--color-success)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <h4 className="text-sm font-medium text-text-primary">Leave request submitted</h4>
                <p className="mt-1 text-xs text-text-tertiary">Your manager will review the request</p>
              </div>
            ) : (
              <div className="space-y-4 p-5">
                {/* Leave type */}
                <div>
                  <label className={FIELD_LABEL_CLASS}>Leave type</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Sick', 'Casual', 'Annual'] as const).map(type => {
                      const active = leaveType === type;
                      const remaining = type === 'Sick' ? leaveBalance.sickRemaining
                        : type === 'Casual' ? leaveBalance.casualRemaining
                        : leaveBalance.annualRemaining;
                      return (
                        <button
                          key={type}
                          onClick={() => setLeaveType(type)}
                          aria-pressed={active}
                          className={`rounded-md border p-2.5 text-center text-xs ${
                            active
                              ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary'
                              : 'border-[var(--color-border)] text-text-secondary hover:border-[var(--color-border-strong)]'
                          }`}
                        >
                          {type}
                          <span className="mt-0.5 block text-[11px] font-normal text-text-tertiary">
                            <span className="font-mono">{remaining}</span> left
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className={FIELD_LABEL_CLASS}>Date</label>
                  <input
                    type="date"
                    value={leaveDate}
                    onChange={e => setLeaveDate(e.target.value)}
                    className="w-full rounded-md px-3 py-2 text-sm"
                    min={toDateStr(new Date())}
                  />
                </div>

                {/* Reason */}
                <div>
                  <label className={FIELD_LABEL_CLASS}>Reason</label>
                  <textarea
                    value={leaveReason}
                    onChange={e => setLeaveReason(e.target.value)}
                    placeholder="Brief reason for leave"
                    rows={3}
                    className="w-full resize-none rounded-md px-3 py-2 text-sm"
                  />
                </div>

                {/* Monthly warning */}
                {leaveBalance.leavesThisMonth >= POLICY.maxLeavesPerMonth && (
                  <p role="alert" className="rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger)]">
                    You have already used {leaveBalance.leavesThisMonth} leaves this month. Additional leaves may result in salary deduction.
                  </p>
                )}

                {/* Actions */}
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button onClick={() => setShowLeaveModal(false)} className="btn-secondary px-4 py-2 text-xs">
                    Cancel
                  </button>
                  <button
                    onClick={handleLeaveSubmit}
                    disabled={!leaveDate || !leaveReason.trim()}
                    className="btn-primary px-5 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Submit request
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AttendancePopup;
