import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '../../src/contexts/AuthContext';
import { apiClient } from '../../src/api/client';
import { User, Role } from '../../types';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ─────────────────────────────────────────────────────────────────────
interface Session {
    checkIn: string;
    checkOut?: string;
    ipAddress: string;
    networkName: string;
}

interface TracingNote {
    id: string;
    note: string;
    addedAt: string;
    addedBy: string;
}

interface AttachmentItem {
    id: string;
    name: string;
    dataUrl: string;
    uploadedAt: string;
}

export interface AttendanceRecord {
    id: string;
    officerId: string;
    officerName: string;
    date: string; // YYYY-MM-DD
    sessions: Session[];
    status: 'present' | 'late' | 'half-day' | 'absent' | 'leave';
    leaveType?: 'Sick' | 'Annual' | 'Emergency' | 'Unpaid';
    totalHours: number;
    remarks: string;
    tracingNotes: TracingNote[];
    attachments: AttachmentItem[];
}

interface Props {
    currentUser: User;
    allUsers?: User[];
}

// ── Constants ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'rv_attendance_v2';
const LATE_THRESHOLD_HOUR = 9; // 9:00 AM is late

// ── Helpers ───────────────────────────────────────────────────────────────────
const loadRecords = (): AttendanceRecord[] => {
    try { const s = localStorage.getItem(STORAGE_KEY); return s ? JSON.parse(s) : []; } catch { return []; }
};
const saveRecords = (records: AttendanceRecord[]) => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)); } catch {}
};

const calcTotalHours = (sessions: Session[], now = new Date()) =>
    sessions.reduce((total, s) => {
        const out = s.checkOut ? new Date(s.checkOut) : now;
        return total + (out.getTime() - new Date(s.checkIn).getTime()) / 3600000;
    }, 0);

// Detect local IP via WebRTC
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

const statusColor = (s: string) =>
    s === 'present' ? 'pill-success' :
    s === 'late'    ? 'pill-warning' :
    s === 'leave'   ? 'pill-info' :
    s === 'half-day'? 'pill-secondary' :
                      'pill-danger';

const statusLabel = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace('-', ' ');

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const TH_CLASS = 'px-3 py-2.5 text-left text-xs font-medium text-text-secondary bg-[var(--color-bg-tertiary)]';
const FIELD_LABEL_CLASS = 'mb-1 block text-xs font-medium text-text-secondary';
const FIELD_CLASS = 'w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2 py-1.5 text-xs text-text-primary';
const MODAL_CLASS = 'w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-floating';
const MODAL_HEAD_CLASS = 'flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3';
const MODAL_CLOSE_CLASS = 'text-lg leading-none text-text-tertiary hover:text-text-primary';
const ROW_BUTTON_CLASS = 'whitespace-nowrap rounded-md border border-[var(--color-border)] px-2 py-1 text-[11px] text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary';

const fmtTime = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

// ── Component ─────────────────────────────────────────────────────────────────
const AttendancePortal: React.FC<Props> = ({ currentUser, allUsers = [] }) => {
    const { useApi } = useAuth();
    const [records, setRecords] = useState<AttendanceRecord[]>(loadRecords);
    const [currentTime, setCurrentTime] = useState(new Date());
    const [networkInfo, setNetworkInfo] = useState({ ip: 'Detecting...', network: 'Detecting...' });
    const [autoMsg, setAutoMsg] = useState('');

    // Filters
    const [fDateFrom, setFDateFrom] = useState('');
    const [fDateTo,   setFDateTo]   = useState('');
    const [fStatus,   setFStatus]   = useState('all');
    const [fOfficer,  setFOfficer]  = useState('all');
    const [fSearch,   setFSearch]   = useState('');

    // Modals
    const [tracingModal, setTracingModal] = useState<{ open: boolean; recordId: string | null }>({ open: false, recordId: null });
    const [tracingInput, setTracingInput] = useState('');
    const [leaveModal,   setLeaveModal]   = useState<{ open: boolean; recordId?: string }>({ open: false });
    const [leaveType,    setLeaveType]    = useState<AttendanceRecord['leaveType']>('Annual');
    const [leaveNote,    setLeaveNote]    = useState('');
    const [attachModal,  setAttachModal]  = useState<{ open: boolean; recordId: string | null }>({ open: false, recordId: null });

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploadingId, setUploadingId] = useState<string | null>(null);

    const isManager = [Role.MANAGER, Role.ADMIN, Role.CEO].includes(currentUser.role as Role);
    const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

    // Live clock
    useEffect(() => {
        const t = setInterval(() => setCurrentTime(new Date()), 1000);
        return () => clearInterval(t);
    }, []);

    // Persist
    useEffect(() => { if (!useApi) saveRecords(records); }, [records, useApi]);

    // Auto check-in on first open
    useEffect(() => {
        if (useApi) return;
        const existing = loadRecords().find(r => r.officerId === currentUser.id && r.date === todayStr);
        if (!existing) {
            getNetworkInfo().then(info => {
                setNetworkInfo(info);
                const hour = new Date().getHours();
                const newRec: AttendanceRecord = {
                    id: `att-${Date.now()}`,
                    officerId: currentUser.id,
                    officerName: currentUser.name,
                    date: todayStr,
                    sessions: [{ checkIn: new Date().toISOString(), ipAddress: info.ip, networkName: info.network }],
                    status: hour >= LATE_THRESHOLD_HOUR ? 'late' : 'present',
                    totalHours: 0,
                    remarks: '',
                    tracingNotes: [],
                    attachments: [],
                };
                setRecords(prev => {
                    const updated = [...prev, newRec];
                    saveRecords(updated);
                    return updated;
                });
                setAutoMsg(`Checked in automatically · ${info.network} · ${info.ip}`);
                setTimeout(() => setAutoMsg(''), 5000);
            });
        } else {
            getNetworkInfo().then(info => setNetworkInfo(info));
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const updateRecord = useCallback((id: string, updater: (r: AttendanceRecord) => AttendanceRecord) => {
        setRecords(prev => prev.map(r => r.id === id ? updater(r) : r));
    }, []);

    const todayRecord = useMemo(() =>
        records.find(r => r.officerId === currentUser.id && r.date === todayStr),
        [records, currentUser.id, todayStr]
    );

    const activeSession = todayRecord?.sessions.find(s => !s.checkOut);
    const isCheckedIn  = !!activeSession;
    const hasCheckedOut = !!(todayRecord && !activeSession && todayRecord.sessions.length > 0);

    const handleCheckIn = async () => {
        const info = networkInfo.ip === 'Detecting...' ? await getNetworkInfo() : networkInfo;
        setNetworkInfo(info);
        const now = new Date().toISOString();
        if (todayRecord) {
            updateRecord(todayRecord.id, r => ({
                ...r,
                sessions: [...r.sessions, { checkIn: now, ipAddress: info.ip, networkName: info.network }],
            }));
        } else {
            const newRec: AttendanceRecord = {
                id: `att-${Date.now()}`,
                officerId: currentUser.id,
                officerName: currentUser.name,
                date: todayStr,
                sessions: [{ checkIn: now, ipAddress: info.ip, networkName: info.network }],
                status: new Date().getHours() >= LATE_THRESHOLD_HOUR ? 'late' : 'present',
                totalHours: 0,
                remarks: '',
                tracingNotes: [],
                attachments: [],
            };
            setRecords(prev => [...prev, newRec]);
        }
    };

    const handleCheckOut = () => {
        if (!todayRecord || !activeSession) return;
        const now = new Date().toISOString();
        updateRecord(todayRecord.id, r => {
            const sessions = r.sessions.map(s => !s.checkOut ? { ...s, checkOut: now } : s);
            return { ...r, sessions, totalHours: parseFloat(calcTotalHours(sessions).toFixed(2)) };
        });
    };

    const handleMarkLeave = (recordId?: string) => {
        const id = recordId || todayRecord?.id;
        if (!id) {
            const newRec: AttendanceRecord = {
                id: `att-${Date.now()}`,
                officerId: currentUser.id,
                officerName: currentUser.name,
                date: todayStr,
                sessions: [],
                status: 'leave',
                leaveType,
                totalHours: 0,
                remarks: leaveNote,
                tracingNotes: [],
                attachments: [],
            };
            setRecords(prev => [...prev, newRec]);
        } else {
            updateRecord(id, r => ({ ...r, status: 'leave', leaveType, remarks: leaveNote || r.remarks }));
        }
        setLeaveModal({ open: false });
        setLeaveNote('');
    };

    const addTracingNote = (recordId: string) => {
        if (!tracingInput.trim()) return;
        updateRecord(recordId, r => ({
            ...r,
            tracingNotes: [...r.tracingNotes, {
                id: `tr-${Date.now()}`,
                note: tracingInput.trim(),
                addedAt: new Date().toISOString(),
                addedBy: currentUser.name,
            }],
        }));
        setTracingInput('');
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || !uploadingId) return;
        Array.from(e.target.files as FileList).forEach((file: File) => {
            const reader = new FileReader();
            reader.onload = ev => {
                updateRecord(uploadingId, r => ({
                    ...r,
                    attachments: [...r.attachments, {
                        id: `file-${Date.now()}`,
                        name: file.name,
                        dataUrl: ev.target?.result as string,
                        uploadedAt: new Date().toISOString(),
                    }],
                }));
            };
            reader.readAsDataURL(file);
        });
        setUploadingId(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    // Today's elapsed
    const elapsedMins = activeSession
        ? Math.round((currentTime.getTime() - new Date(activeSession.checkIn).getTime()) / 60000)
        : 0;
    const todayTotalMins = todayRecord
        ? Math.round(calcTotalHours(todayRecord.sessions, currentTime) * 60)
        : 0;

    // Filtered table
    const filteredRecords = useMemo(() => {
        let data = isManager ? records : records.filter(r => r.officerId === currentUser.id);
        if (fOfficer !== 'all') data = data.filter(r => r.officerId === fOfficer);
        if (fStatus  !== 'all') data = data.filter(r => r.status === fStatus);
        if (fDateFrom) data = data.filter(r => r.date >= fDateFrom);
        if (fDateTo)   data = data.filter(r => r.date <= fDateTo);
        if (fSearch) {
            const q = fSearch.toLowerCase();
            data = data.filter(r =>
                r.officerName.toLowerCase().includes(q) ||
                r.date.includes(q) ||
                r.remarks.toLowerCase().includes(q) ||
                r.sessions.some(s => s.ipAddress.includes(q))
            );
        }
        return [...data].sort((a, b) => b.date.localeCompare(a.date));
    }, [records, isManager, currentUser.id, fOfficer, fStatus, fDateFrom, fDateTo, fSearch]);

    const summaryStats = useMemo(() => ({
        present: filteredRecords.filter(r => r.status === 'present').length,
        late:    filteredRecords.filter(r => r.status === 'late').length,
        leave:   filteredRecords.filter(r => r.status === 'leave').length,
        absent:  filteredRecords.filter(r => r.status === 'absent').length,
        totalHrs: filteredRecords.reduce((s, r) => s + r.totalHours, 0),
    }), [filteredRecords]);

    const tracingRecord = records.find(r => r.id === tracingModal.recordId);
    const attachRecord  = records.find(r => r.id === attachModal.recordId);

    const shortDate = (date: string) => new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    const duration = (mins: number) => `${Math.floor(mins / 60)}h ${mins % 60}m`;

    return (
        <div className="flex min-h-full flex-col">
            <PageHeader
                eyebrow="HR"
                title="Attendance"
                meta={<>Network <span className="font-mono text-text-primary">{networkInfo.ip}</span> · {networkInfo.network}</>}
                actions={<HeaderButton onClick={() => setLeaveModal({ open: true })}>Mark leave</HeaderButton>}
            />

            <div className="flex-1 space-y-5 pt-5">
                {/* Auto check-in notice */}
                {autoMsg && (
                    <div role="status" className="flex items-center gap-2 rounded-lg bg-[var(--color-success-light)] px-4 py-2 text-xs font-medium text-[var(--color-success)]">
                        {autoMsg}
                        <button onClick={() => setAutoMsg('')} aria-label="Dismiss" className="ml-auto text-base leading-none opacity-70 hover:opacity-100">✕</button>
                    </div>
                )}

                {/* Clock and sessions */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

                    {/* Clock and check-in */}
                    <div className={`${PANEL_CLASS} p-6 text-center`}>
                        <p className="font-mono text-[40px] font-medium leading-tight tracking-tight text-text-primary">
                            {currentTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                        </p>
                        <p className="mt-1 text-sm text-text-secondary">
                            {currentTime.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                        </p>

                        <p className="mt-3 text-xs text-text-secondary">
                            <span className="font-medium text-text-primary">{currentUser.name}</span>
                            {currentUser.agentCode && <span className="ml-2 font-mono text-text-tertiary">{currentUser.agentCode}</span>}
                        </p>

                        <div className="mt-5">
                            {!todayRecord && (
                                <button onClick={handleCheckIn} className="btn-primary px-8 py-2.5 text-sm">
                                    Check in
                                </button>
                            )}
                            {isCheckedIn && (
                                <div className="space-y-3">
                                    <div className="pill-success inline-flex items-center gap-2 px-2.5 py-1 text-xs">
                                        <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--color-success)]" />
                                        On duty · <span className="font-mono">{duration(elapsedMins)}</span>
                                    </div>
                                    <div>
                                        <p className="font-mono text-[26px] font-medium text-text-primary">{duration(todayTotalMins)}</p>
                                        <p className="text-[12px] text-text-tertiary">Total today</p>
                                    </div>
                                    <button onClick={handleCheckOut} className="btn-secondary px-6 py-2 text-sm">
                                        Check out
                                    </button>
                                </div>
                            )}
                            {hasCheckedOut && !isCheckedIn && (
                                <div className="space-y-3">
                                    <p className="text-xs text-text-secondary">
                                        Day total <span className="font-mono text-text-primary">{duration(todayTotalMins)}</span>
                                    </p>
                                    <div>
                                        <button onClick={handleCheckIn} className="btn-primary px-6 py-2 text-sm">
                                            Check in again
                                        </button>
                                        <p className="mt-1 text-[12px] text-text-tertiary">Multiple sessions supported</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Today's sessions */}
                    <div className={`${PANEL_CLASS} p-4`}>
                        <div className="mb-3 flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-text-primary">Today's sessions</h3>
                            {todayRecord && (
                                <span className={`px-2 py-0.5 text-[11px] ${statusColor(todayRecord.status)}`}>
                                    {statusLabel(todayRecord.status)}
                                </span>
                            )}
                        </div>

                        {!todayRecord || todayRecord.sessions.length === 0 ? (
                            <p className="flex h-32 items-center justify-center text-sm text-text-tertiary">No sessions today</p>
                        ) : (
                            <div className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
                                {todayRecord.sessions.map((s, i) => {
                                    const mins = s.checkOut
                                        ? Math.round((new Date(s.checkOut).getTime() - new Date(s.checkIn).getTime()) / 60000)
                                        : Math.round((currentTime.getTime() - new Date(s.checkIn).getTime()) / 60000);
                                    return (
                                        <div key={i} className="p-3">
                                            <div className="mb-1 flex items-center justify-between">
                                                <div className="flex items-center gap-1.5">
                                                    <span className={`h-2 w-2 rounded-full ${!s.checkOut ? 'animate-pulse bg-[var(--color-success)]' : 'bg-[var(--color-border-strong)]'}`} />
                                                    <span className="text-xs font-medium text-text-primary">Session {i + 1}</span>
                                                </div>
                                                <span className={`text-[11px] ${!s.checkOut ? 'text-[var(--color-success)]' : 'font-mono text-text-secondary'}`}>
                                                    {!s.checkOut ? 'Active' : duration(mins)}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2 font-mono text-[12px] text-text-primary">
                                                <span><span className="text-text-tertiary">In</span> {fmtTime(s.checkIn)}</span>
                                                {s.checkOut && (
                                                    <><span className="text-text-tertiary">→</span>
                                                    <span><span className="text-text-tertiary">Out</span> {fmtTime(s.checkOut)}</span></>
                                                )}
                                            </div>
                                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-tertiary">
                                                <span className="font-mono">{s.ipAddress}</span>
                                                <span>· {s.networkName}</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Filters */}
                <div className={`${PANEL_CLASS} p-4`}>
                    <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3 lg:grid-cols-6">
                        <div>
                            <label className={FIELD_LABEL_CLASS}>From</label>
                            <input type="date" value={fDateFrom} onChange={e => setFDateFrom(e.target.value)} className={FIELD_CLASS} />
                        </div>
                        <div>
                            <label className={FIELD_LABEL_CLASS}>To</label>
                            <input type="date" value={fDateTo} onChange={e => setFDateTo(e.target.value)} className={FIELD_CLASS} />
                        </div>
                        <div>
                            <label className={FIELD_LABEL_CLASS}>Status</label>
                            <select value={fStatus} onChange={e => setFStatus(e.target.value)} className={FIELD_CLASS}>
                                <option value="all">All statuses</option>
                                <option value="present">Present</option>
                                <option value="late">Late</option>
                                <option value="leave">Leave</option>
                                <option value="half-day">Half day</option>
                                <option value="absent">Absent</option>
                            </select>
                        </div>
                        {isManager && (
                            <div>
                                <label className={FIELD_LABEL_CLASS}>Officer</label>
                                <select value={fOfficer} onChange={e => setFOfficer(e.target.value)} className={FIELD_CLASS}>
                                    <option value="all">All officers</option>
                                    {allUsers.filter(u => u.role === Role.OFFICER).map(u => (
                                        <option key={u.id} value={u.id}>{u.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div className={isManager ? '' : 'col-span-2'}>
                            <label className={FIELD_LABEL_CLASS}>Search</label>
                            <input type="text" value={fSearch} onChange={e => setFSearch(e.target.value)}
                                placeholder="Name, date, IP or remarks" className={FIELD_CLASS} />
                        </div>
                        <div className="flex items-end gap-2">
                            <button onClick={() => { setFDateFrom(''); setFDateTo(''); setFStatus('all'); setFOfficer('all'); setFSearch(''); }}
                                className="btn-secondary flex-1 px-3 py-1.5 text-xs">
                                Clear
                            </button>
                        </div>
                    </div>
                </div>

                {/* Summary of the filtered records */}
                <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
                    <KpiCell label="Records" value={filteredRecords.length} />
                    <KpiCell label="Present" value={summaryStats.present} />
                    <KpiCell label="Late" value={summaryStats.late} tone={summaryStats.late > 0 ? 'warn' : undefined} />
                    <KpiCell label="On leave" value={summaryStats.leave} />
                    <KpiCell label="Absent" value={summaryStats.absent} tone={summaryStats.absent > 0 ? 'bad' : undefined} />
                    <KpiCell label="Total hours" value={`${summaryStats.totalHrs.toFixed(1)}h`} />
                </div>

                {/* Attendance table */}
                <div className={`${PANEL_CLASS} overflow-hidden`}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead>
                                <tr>
                                    <th scope="col" className={`${TH_CLASS} whitespace-nowrap`}>Date</th>
                                    {isManager && <th scope="col" className={TH_CLASS}>Officer</th>}
                                    <th scope="col" className={TH_CLASS}>Status</th>
                                    <th scope="col" className={`${TH_CLASS} min-w-[160px]`}>Sessions and IP</th>
                                    <th scope="col" className={`${TH_CLASS} !text-right`}>Hours</th>
                                    <th scope="col" className={TH_CLASS}>Leave</th>
                                    <th scope="col" className={`${TH_CLASS} min-w-[180px]`}>Remarks</th>
                                    <th scope="col" className={`${TH_CLASS} whitespace-nowrap`}>Tracing</th>
                                    <th scope="col" className={`${TH_CLASS} whitespace-nowrap`}>Files</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--color-border)]">
                                {filteredRecords.length === 0 ? (
                                    <tr>
                                        <td colSpan={isManager ? 9 : 8} className="py-12 text-center text-sm text-text-tertiary">
                                            No attendance records found
                                        </td>
                                    </tr>
                                ) : filteredRecords.map(r => (
                                    <tr key={r.id} className="hover:bg-[var(--color-bg-tertiary)]">

                                        {/* Date */}
                                        <td className="whitespace-nowrap px-3 py-2.5 font-medium text-text-primary">
                                            {shortDate(r.date)}
                                            <div className="font-mono text-[10px] font-normal text-text-tertiary">{r.date}</div>
                                        </td>

                                        {/* Officer (manager only) */}
                                        {isManager && (
                                            <td className="px-3 py-2.5 font-medium text-text-primary">{r.officerName}</td>
                                        )}

                                        {/* Status */}
                                        <td className="px-3 py-2.5">
                                            <span className={`px-2 py-0.5 text-[11px] ${statusColor(r.status)}`}>
                                                {statusLabel(r.status)}
                                            </span>
                                        </td>

                                        {/* Sessions and IP */}
                                        <td className="px-3 py-2.5">
                                            {r.sessions.length === 0
                                                ? <span className="text-text-tertiary">—</span>
                                                : <div className="space-y-0.5">
                                                    {r.sessions.map((s, i) => (
                                                        <div key={i} className="flex items-center gap-1.5 text-[11px]">
                                                            <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${!s.checkOut ? 'animate-pulse bg-[var(--color-success)]' : 'bg-[var(--color-border-strong)]'}`} />
                                                            <span className="font-mono text-text-primary">{fmtTime(s.checkIn)}</span>
                                                            {s.checkOut
                                                                ? <><span className="text-text-tertiary">→</span><span className="font-mono text-text-primary">{fmtTime(s.checkOut)}</span></>
                                                                : <span className="text-[var(--color-success)]">Live</span>
                                                            }
                                                            <span title={`${s.networkName}: ${s.ipAddress}`} className="max-w-[80px] cursor-help truncate font-mono text-[10px] text-text-tertiary">· {s.ipAddress}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            }
                                        </td>

                                        {/* Hours */}
                                        <td className="px-3 py-2.5 text-right font-mono text-text-primary">
                                            {r.totalHours > 0 ? `${r.totalHours}h` : '—'}
                                        </td>

                                        {/* Leave type */}
                                        <td className="px-3 py-2.5">
                                            {r.leaveType
                                                ? <span className="pill-info px-1.5 py-0.5 text-[11px]">{r.leaveType}</span>
                                                : <button onClick={() => setLeaveModal({ open: true, recordId: r.id })}
                                                    className="whitespace-nowrap rounded-md border border-dashed border-[var(--color-border-strong)] px-1.5 py-0.5 text-[11px] text-text-tertiary hover:text-text-primary">
                                                    Add leave
                                                  </button>
                                            }
                                        </td>

                                        {/* Remarks, inline editable */}
                                        <td className="px-3 py-2.5">
                                            <input
                                                type="text"
                                                value={r.remarks}
                                                onChange={e => updateRecord(r.id, rec => ({ ...rec, remarks: e.target.value }))}
                                                placeholder="Add remark"
                                                className="w-full border-b border-dashed border-[var(--color-border)] bg-transparent py-0.5 text-[11px] text-text-primary outline-none placeholder:text-text-tertiary focus:border-[var(--color-accent)]"
                                            />
                                        </td>

                                        {/* Tracing notes */}
                                        <td className="px-3 py-2.5">
                                            <button
                                                onClick={() => { setTracingModal({ open: true, recordId: r.id }); setTracingInput(''); }}
                                                className={ROW_BUTTON_CLASS}
                                                aria-label={`Tracing notes for ${r.officerName} on ${r.date}`}
                                            >
                                                Notes <span className="font-mono">{r.tracingNotes.length}</span>
                                            </button>
                                        </td>

                                        {/* Files */}
                                        <td className="px-3 py-2.5">
                                            <button
                                                onClick={() => setAttachModal({ open: true, recordId: r.id })}
                                                className={ROW_BUTTON_CLASS}
                                                aria-label={`Files for ${r.officerName} on ${r.date}`}
                                            >
                                                Files <span className="font-mono">{r.attachments.length}</span>
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Hidden file input */}
            <input ref={fileInputRef} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xlsx" className="hidden" onChange={handleFileUpload} />

            {/* Tracing modal */}
            {tracingModal.open && tracingRecord && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setTracingModal({ open: false, recordId: null })}>
                    <div className={`${MODAL_CLASS} max-w-md`} onClick={e => e.stopPropagation()}>
                        <div className={MODAL_HEAD_CLASS}>
                            <div>
                                <p className="text-sm font-semibold text-text-primary">Tracing notes</p>
                                <p className="text-[12px] text-text-tertiary">{tracingRecord.officerName} · {shortDate(tracingRecord.date)}</p>
                            </div>
                            <button onClick={() => setTracingModal({ open: false, recordId: null })} aria-label="Close" className={MODAL_CLOSE_CLASS}>✕</button>
                        </div>
                        <div className="max-h-64 space-y-2 overflow-y-auto p-4">
                            {tracingRecord.tracingNotes.length === 0
                                ? <p className="py-6 text-center text-sm text-text-tertiary">No tracing notes yet</p>
                                : tracingRecord.tracingNotes.map(n => (
                                    <div key={n.id} className="rounded-md bg-[var(--color-bg-tertiary)] p-2.5">
                                        <p className="text-xs text-text-primary">{n.note}</p>
                                        <p className="mt-1 text-[11px] text-text-tertiary">{n.addedBy} · {new Date(n.addedAt).toLocaleString()}</p>
                                    </div>
                                ))
                            }
                        </div>
                        <div className="flex gap-2 px-4 pb-4">
                            <input
                                type="text"
                                value={tracingInput}
                                onChange={e => setTracingInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && addTracingNote(tracingModal.recordId!)}
                                placeholder="Add a tracing note and press Enter"
                                className="flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-3 py-2 text-sm text-text-primary"
                                autoFocus
                            />
                            <button onClick={() => addTracingNote(tracingModal.recordId!)} disabled={!tracingInput.trim()}
                                className="btn-primary px-3 py-2 text-xs disabled:opacity-40">
                                Add
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Attachments modal */}
            {attachModal.open && attachRecord && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setAttachModal({ open: false, recordId: null })}>
                    <div className={`${MODAL_CLASS} max-w-md`} onClick={e => e.stopPropagation()}>
                        <div className={MODAL_HEAD_CLASS}>
                            <div>
                                <p className="text-sm font-semibold text-text-primary">Attachments</p>
                                <p className="text-[12px] text-text-tertiary">{attachRecord.officerName} · <span className="font-mono">{attachRecord.date}</span></p>
                            </div>
                            <button onClick={() => setAttachModal({ open: false, recordId: null })} aria-label="Close" className={MODAL_CLOSE_CLASS}>✕</button>
                        </div>
                        <div className="max-h-64 space-y-2 overflow-y-auto p-4">
                            {attachRecord.attachments.length === 0
                                ? <p className="py-4 text-center text-sm text-text-tertiary">No files uploaded</p>
                                : attachRecord.attachments.map(f => (
                                    <div key={f.id} className="flex items-center gap-3 rounded-md bg-[var(--color-bg-tertiary)] p-2.5">
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-xs font-medium text-text-primary">{f.name}</p>
                                            <p className="text-[11px] text-text-tertiary">{new Date(f.uploadedAt).toLocaleString()}</p>
                                        </div>
                                        <a href={f.dataUrl} download={f.name} className="btn-secondary px-2 py-1 text-[11px]">Download</a>
                                    </div>
                                ))
                            }
                        </div>
                        <div className="px-4 pb-4">
                            <button onClick={() => { setUploadingId(attachRecord.id); setTimeout(() => fileInputRef.current?.click(), 50); }}
                                className="w-full rounded-md border border-dashed border-[var(--color-border-strong)] py-2.5 text-sm font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]">
                                Upload files (PDF, image, document)
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Leave modal */}
            {leaveModal.open && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setLeaveModal({ open: false })}>
                    <div className={`${MODAL_CLASS} max-w-sm`} onClick={e => e.stopPropagation()}>
                        <div className={MODAL_HEAD_CLASS}>
                            <p className="text-sm font-semibold text-text-primary">Mark leave</p>
                            <button onClick={() => setLeaveModal({ open: false })} aria-label="Close" className={MODAL_CLOSE_CLASS}>✕</button>
                        </div>
                        <div className="space-y-4 p-5">
                            <div>
                                <p className="mb-2 text-xs font-medium text-text-secondary">Leave type</p>
                                <div className="grid grid-cols-2 gap-2">
                                    {(['Sick', 'Annual', 'Emergency', 'Unpaid'] as const).map(t => (
                                        <button key={t} onClick={() => setLeaveType(t)} aria-pressed={leaveType === t}
                                            className={`rounded-md border py-2 text-xs ${leaveType === t ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'border-[var(--color-border)] text-text-secondary hover:border-[var(--color-border-strong)]'}`}>
                                            {t}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <p className="mb-1.5 text-xs font-medium text-text-secondary">Reason (optional)</p>
                                <input type="text" value={leaveNote} onChange={e => setLeaveNote(e.target.value)}
                                    placeholder="Brief reason"
                                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-3 py-2 text-sm text-text-primary" />
                            </div>
                            <button onClick={() => handleMarkLeave(leaveModal.recordId)} className="btn-primary w-full py-2.5 text-sm">
                                Confirm leave
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AttendancePortal;
