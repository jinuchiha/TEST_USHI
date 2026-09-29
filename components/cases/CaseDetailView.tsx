import React, { useState, useMemo, useEffect, useCallback, memo, useRef } from 'react';
import { EnrichedCase, Action, ActionType, User, Role, CRMStatus, SubStatus, AuditLogEntry, CaseDetailViewProps, Debtor, Loan, TracingLogEntry } from '../../types';
import { formatDate, formatCurrency } from '../../utils';
import { ICONS, STATUS_MAP } from '../../constants';
import { generateAutoRemark, calculateCasePriority, profileDebtor, predictWriteOffRisk, suggestBestChannel, suggestBestCallTime } from '../../src/ai/engines';
import { casesApi } from '../../src/api/cases.api';
import DocumentAttachments from './DocumentAttachments';
import MessageTemplates from './MessageTemplates';
import SettlementCalculator from './SettlementCalculator';
import HardshipAssessment from './HardshipAssessment';
import SkipTracing from './SkipTracing';
import RecoveryCoachPanel from '../ai-coach/RecoveryCoachPanel';

const InfoPair: React.FC<{ label: string; value: React.ReactNode; className?: string }> = ({ label, value, className = '' }) => (
    <div className={className}>
        <p className="text-xs text-text-secondary uppercase tracking-wide">{label}</p>
        <p className="text-sm font-medium text-text-primary break-words mt-0.5">{value || 'N/A'}</p>
    </div>
);


const EditableInfoPair: React.FC<{
    label: string;
    value: string | number | undefined | null;
    isEditing: boolean;
    onChange: (value: string) => void;
    name: string;
    type?: string;
    className?: string;
}> = ({ label, value, isEditing, onChange, name, type = 'text', className = '' }) => (
    <div className={className}>
        <p className="text-xs text-text-secondary uppercase tracking-wide">{label}</p>
        {isEditing ? (
            <input
                type={type}
                name={name}
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                className="mt-0.5 block w-full text-sm bg-background border border-border rounded-md px-2.5 py-1.5 focus:ring-1"
            />
        ) : (
            <p className="text-sm font-medium text-text-primary break-words mt-0.5">{value || 'N/A'}</p>
        )}
    </div>
);


const actionTypeIcons: Record<ActionType, React.ReactNode> = {
    [ActionType.SOFT_CALL]: ICONS.phone('w-5 h-5'),
    [ActionType.EMAIL_NOTICE]: ICONS.email('w-5 h-5'),
    [ActionType.LEGAL_ASSESSMENT]: ICONS.legal('w-5 h-5'),
    [ActionType.PAYMENT_PLAN_AGREED]: ICONS.calendar('w-5 h-5'),
    [ActionType.PAYMENT_RECEIVED]: ICONS.money('w-5 h-5'),
    [ActionType.CASE_CREATED]: ICONS.case('w-5 h-5'),
    [ActionType.STATUS_UPDATE]: ICONS.interaction('w-5 h-5'),
};

const TimelineItem: React.FC<{ item: Action; users: User[]; currency: string; }> = ({ item, users, currency }) => {
    const officer = users.find(u => u.id === item.officerId);
    return (
        <div className="flex gap-4">
            <div className="flex flex-col items-center">
                <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center flex-shrink-0">
                    {actionTypeIcons[item.type] || ICONS.general('w-5 h-5')}
                </div>
                <div className="w-px h-full bg-border"></div>
            </div>
            <div className="pb-6 w-full">
                <div className="flex flex-wrap justify-between items-start gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">
                            {item.type}
                        </span>
                        <span className="text-sm font-semibold text-text-primary">{officer?.name || 'Unknown'}</span>
                    </div>
                    <p className="text-xs text-text-secondary shrink-0">{new Date(item.timestamp).toLocaleString()}</p>
                </div>
                {item.notes && (
                    <p className="text-sm mt-1.5 text-text-primary leading-relaxed">{item.notes}</p>
                )}
                {item.amountPaid != null && item.amountPaid > 0 && (
                    <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {ICONS.money('w-3.5 h-3.5')} Paid: {formatCurrency(item.amountPaid, currency)}
                        {item.paymentType && <span className="ml-1 font-normal opacity-70">({item.paymentType})</span>}
                    </div>
                )}
                {item.promisedAmount != null && item.promisedAmount > 0 && item.promisedDate && (
                    <div className="mt-2 p-2 bg-[var(--color-bg-tertiary)] rounded-md border border-[var(--color-border)] text-xs">
                        <p className="font-semibold text-text-primary">Promise to Pay:</p>
                        <p className="text-text-secondary"><strong>Amount:</strong> {formatCurrency(item.promisedAmount, currency)}</p>
                        <p className="text-text-secondary"><strong>By:</strong> {formatDate(item.promisedDate)}</p>
                    </div>
                )}
            </div>
        </div>
    );
};

const AuditLogItem: React.FC<{ item: AuditLogEntry; users: User[] }> = ({ item, users }) => {
     const user = users.find(u => u.id === item.userId);
    return (
         <div className="flex gap-4">
            <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center flex-shrink-0">
                {ICONS.legal('w-5 h-5')}
            </div>
            <div className="pb-4 w-full">
                <p className="font-semibold text-sm text-text-primary">
                    {user?.name || 'System'}
                </p>
                 <p className="text-xs text-text-secondary">{new Date(item.timestamp).toLocaleString()}</p>
                <p className="text-sm mt-1">{item.details}</p>
            </div>
        </div>
    );
}

const TracingLogItem: React.FC<{ item: TracingLogEntry; users: User[] }> = ({ item, users }) => {
    const officer = users.find(u => u.id === item.officerId);
    return (
        <div className="flex gap-4">
            <div className="flex flex-col items-center">
                <div className="w-8 h-8 rounded-full bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 flex items-center justify-center flex-shrink-0">
                    {ICONS.search('w-5 h-5')}
                </div>
                <div className="w-px h-full bg-border"></div>
            </div>
            <div className="pb-6 w-full">
                <div className="flex justify-between items-center">
                    <p className="font-semibold text-sm text-text-primary">Note by {officer?.name || 'Unknown'}</p>
                    <p className="text-xs text-text-secondary">{new Date(item.timestamp).toLocaleString()}</p>
                </div>
                <p className="text-sm mt-1">{item.note}</p>
            </div>
        </div>
    );
}


// One-click disposition presets — each auto-fills all statuses + notes in ONE click
const QUICK_DISPOSITIONS: { label: string; short: string; color: string; contact: 'Contact' | 'Non Contact'; work: 'Work' | 'Non Work'; crm: CRMStatus; sub: SubStatus; note: string }[] = [
    { label: 'RNR', short: 'RNR', color: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.RNR, note: 'Ring no response' },
    { label: 'Switched Off', short: 'SO', color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.SWITCHED_OFF, note: 'Phone switched off' },
    { label: 'Not Connected', short: 'NC', color: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.NOT_CONNECTED, note: 'Number not connected' },
    { label: 'Call Back', short: 'CB', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400', contact: 'Contact', work: 'Work', crm: CRMStatus.CB, sub: SubStatus.CALL_BACK, note: 'Debtor requested call back' },
    { label: 'PTP', short: 'PTP', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400', contact: 'Contact', work: 'Work', crm: CRMStatus.PTP, sub: SubStatus.PROMISE_TO_PAY, note: 'Promise to pay' },
    { label: 'Refused', short: 'RTP', color: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300', contact: 'Contact', work: 'Work', crm: CRMStatus.RTP, sub: SubStatus.REFUSE_TO_PAY, note: 'Debtor refused to pay' },
    { label: 'Dispute', short: 'DSP', color: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400', contact: 'Contact', work: 'Work', crm: CRMStatus.DISPUTE, sub: SubStatus.DISPUTE_AMOUNT, note: 'Debtor disputes the amount' },
    { label: 'Left VM', short: 'LVM', color: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.LEFT_MESSAGE, note: 'Left voicemail' },
];

// Click-to-copy utility — toast is handled via component state (showToast passed as callback)
const copyToClipboard = (text: string, showToastFn: (msg: string) => void) => {
    navigator.clipboard.writeText(text).then(() => {
        showToastFn(`Copied: ${text}`);
    });
};

const CaseDetailView: React.FC<CaseDetailViewProps> = ({ caseData, allCases, onStatusChange, currentUser, users, onInitiateNip, onInitiatePaid, onUpdateCaseDetails, onAutoAdvance, onDeleteCase }) => {
    const { history, auditLog } = caseData;

    // State for the new action form
    const [contactStatus, setContactStatus] = useState<'Contact' | 'Non Contact'>(caseData.contactStatus);
    const [workStatus, setWorkStatus] = useState<'Work' | 'Non Work'>(caseData.workStatus);
    const [crmStatus, setCrmStatus] = useState<CRMStatus>(caseData.crmStatus);
    const [subStatus, setSubStatus] = useState<SubStatus>(caseData.subStatus);
    const [notes, setNotes] = useState('');
    const [promisedAmount, setPromisedAmount] = useState('');
    const [promisedDate, setPromisedDate] = useState('');
    const [nextFollowUp, setNextFollowUp] = useState('');
    const [showCallbackForm, setShowCallbackForm] = useState(false);
    const [callbackTime, setCallbackTime] = useState('');
    const [callbackNote, setCallbackNote] = useState('');
    const [bucketType, setBucketType] = useState('Recovery');
    const [newTracingNote, setNewTracingNote] = useState('');
    const [showTracingModal, setShowTracingModal] = useState(false);
    const [showDeletePanel, setShowDeletePanel] = useState(false);
    const [showFlagDuplicatePanel, setShowFlagDuplicatePanel] = useState(false);
    const [flagDuplicateRef, setFlagDuplicateRef] = useState('');
    const [deleteReason, setDeleteReason] = useState('');

    const [activeTab, setActiveTab] = useState<'caseDetails' | 'actionHistory' | 'auditLog' | 'relatedCases' | 'documents' | 'messages' | 'settlement' | 'hardship' | 'skipTrace' | 'aiCoach'>('caseDetails');
    const [isEditing, setIsEditing] = useState(false);
    // Fix 10: split into two state objects to avoid id collision between Debtor and Loan
    const [editedDebtor, setEditedDebtor] = useState({ ...caseData.debtor });
    const [editedLoan, setEditedLoan] = useState({ ...caseData.loan });
    // Fix 12: component-state toasts instead of DOM injection
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showToast = (message: string, type: 'success' | 'error' = 'success') => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ message, type });
        toastTimerRef.current = setTimeout(() => setToast(null), 5000);
    };

    useEffect(() => () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }, []);

    useEffect(() => {
        if (!isEditing) {
            setEditedDebtor({ ...caseData.debtor });
            setEditedLoan({ ...caseData.loan });
        }
    }, [caseData, isEditing]);
    
     useEffect(() => {
        if (contactStatus === 'Non Contact') {
            setWorkStatus('Non Work');
        }
    }, [contactStatus]);

    const relatedCases = useMemo(() => {
        return allCases.filter(c => c.debtor.id === caseData.debtor.id && c.id !== caseData.id);
    }, [allCases, caseData]);

    // AI engines — auto-computed when case opens, zero API calls
    const aiPriority = useMemo(() => calculateCasePriority(caseData, allCases), [caseData, allCases]);
    const aiProfile = useMemo(() => profileDebtor(caseData), [caseData]);
    const aiWriteOff = useMemo(() => predictWriteOffRisk(caseData), [caseData]);
    const aiChannel = useMemo(() => suggestBestChannel(caseData), [caseData]);
    const aiCallTime = useMemo(() => suggestBestCallTime(caseData), [caseData]);
    const [aiScriptCopied, setAiScriptCopied] = useState(false);
    const [showAiPanel, setShowAiPanel] = useState(true);

    const aiUrgencyColors: Record<string, string> = {
        critical: 'bg-red-50 border-red-300 dark:bg-red-950/40 dark:border-red-800',
        high: 'bg-orange-50 border-orange-300 dark:bg-orange-950/40 dark:border-orange-800',
        medium: 'bg-yellow-50 border-yellow-200 dark:bg-yellow-950/30 dark:border-yellow-800',
        low: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800',
    };
    const aiUrgencyBadge: Record<string, string> = {
        critical: 'bg-red-600 text-white',
        high: 'bg-orange-500 text-white',
        medium: 'bg-yellow-500 text-white',
        low: 'bg-emerald-600 text-white',
    };
    const aiProfileColors: Record<string, string> = {
        'Cooperator': 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
        'Avoider': 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
        'Negotiator': 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
        'Promiser': 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300',
        'Genuine Hardship': 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
    };

    // Build call script for the AI panel
    const aiCallScript = useMemo(() => {
        const name = (caseData.debtor.name || '').split(' ')[0];
        const bal = formatCurrency(caseData.loan.currentBalance, caseData.loan.currency);
        const bank = caseData.loan.bank || 'your bank';
        const acc = caseData.loan.accountNumber;
        if (caseData.crmStatus === CRMStatus.PTP) {
            const ptp = caseData.history.find(h => h.promisedDate && h.promisedAmount);
            if (ptp) return `"Hello ${name}, calling regarding your promised payment of ${formatCurrency(ptp.promisedAmount!, caseData.loan.currency)} due ${formatDate(ptp.promisedDate!)}. Has the payment been made yet?"`;
        }
        if (caseData.crmStatus === CRMStatus.CB) return `"Hello, may I speak with ${name}? You had requested a callback regarding your ${bank} account (${acc}). How can we help you today?"`;
        if (caseData.crmStatus === CRMStatus.UNDER_NEGO) return `"Hello ${name}, following up on our settlement discussion for your ${bank} account. The outstanding amount is ${bal}. We have a time-limited offer available — shall we proceed?"`;
        if (caseData.contactStatus === 'Non Contact') return `"Hello, I am trying to reach ${name} regarding an urgent matter about ${bank} account ${acc}. Please call us back at your earliest convenience."`;
        return `"Hello ${name}, this is a call regarding your ${bank} account (${acc}). The outstanding balance is ${bal}. We'd like to discuss a convenient payment arrangement."`;
    }, [caseData]);

    const handleDetailChange = (field: keyof Debtor, value: string) => {
        setEditedDebtor(prev => ({ ...prev, [field]: value }));
    };

    const handleDetailListChange = (field: 'emails' | 'phones', index: number, value: string) => {
        setEditedDebtor(prev => {
            const newList = [...(prev[field] || [])];
            newList[index] = value;
            return { ...prev, [field]: newList };
        });
    };

    const handleAddDetailListItem = (field: 'emails' | 'phones') => {
        setEditedDebtor(prev => ({
            ...prev,
            [field]: [...(prev[field] || []), '']
        }));
    };

    const handleRemoveDetailListItem = (field: 'emails' | 'phones', index: number) => {
        setEditedDebtor(prev => ({
            ...prev,
            [field]: (prev[field] || []).filter((_, i) => i !== index)
        }));
    };


    const handleSaveDetails = () => {
        const loanDetails: Partial<Loan> = { ...editedLoan };
        // Ensure numeric fields are numbers
        if (loanDetails.originalAmount !== undefined) {
            loanDetails.originalAmount = parseFloat(String(loanDetails.originalAmount));
        }
        if (loanDetails.currentBalance !== undefined) {
            loanDetails.currentBalance = parseFloat(String(loanDetails.currentBalance));
        }
        onUpdateCaseDetails(caseData.id, editedDebtor, loanDetails);
        setIsEditing(false);
    };
    
    const handleAddTracingNote = () => {
        if (!newTracingNote.trim() || !currentUser) return;
        
        const newLogEntry: TracingLogEntry = {
            timestamp: new Date().toISOString(),
            note: newTracingNote.trim(),
            officerId: currentUser.id,
        };

        const updatedDebtor: Partial<Debtor> = {
            tracingHistory: [...(caseData.debtor.tracingHistory || []), newLogEntry]
        };

        onUpdateCaseDetails(caseData.id, updatedDebtor, {});
        setNewTracingNote('');
    };

    const availableSubStatuses = useMemo(() => STATUS_MAP[crmStatus] || [], [crmStatus]);
    
    const handleLogAction = (e: React.FormEvent) => {
        e.preventDefault();
        const statuses = { crmStatus, subStatus, contactStatus, workStatus };

        if (crmStatus === CRMStatus.CLOSED || subStatus === SubStatus.PAID || subStatus === SubStatus.PAID_CLOSED) {
            onInitiatePaid(caseData, statuses, '');
        } else if (crmStatus === CRMStatus.NIP) {
            onInitiateNip(caseData, notes);
        } else {
             let ptpDetails;
            if (crmStatus === CRMStatus.PTP && subStatus === SubStatus.PROMISE_TO_PAY) {
                const pAmount = parseFloat(promisedAmount);
                if (isNaN(pAmount) || pAmount <= 0 || !promisedDate) {
                    setToast({ message: 'Please provide a valid positive promised amount and date for PTP.', type: 'error' });
                    return;
                }
                ptpDetails = { promisedAmount: pAmount, promisedDate };
            }
            // Notes are required only for legal escalation and settlement — optional for others
            const requiresNotes = [CRMStatus.DISPUTE].includes(crmStatus) || subStatus === SubStatus.REFUSE_OR_SETTLE;
            if (requiresNotes && !notes.trim() && !ptpDetails) {
                setToast({ message: 'Please add notes for legal/settlement actions.', type: 'error' });
                return;
            }
            onStatusChange(caseData.id, statuses, notes || `Status updated to ${crmStatus}/${subStatus}`, ptpDetails);
            setNotes('');
            setPromisedAmount('');
            setPromisedDate('');
        }
    };

    // ONE-CLICK DISPOSITION: Auto-fills all fields and saves in ONE click
    const handleQuickDisposition = useCallback((preset: typeof QUICK_DISPOSITIONS[0]) => {
        // Skip PTP quick disposition if no amount/date (needs manual entry)
        if (preset.crm === CRMStatus.PTP) {
            setContactStatus(preset.contact);
            setWorkStatus(preset.work);
            setCrmStatus(preset.crm);
            setSubStatus(preset.sub);
            setNotes(preset.note);
            return; // Don't auto-save PTP — officer needs to enter amount/date
        }
        const statuses = { crmStatus: preset.crm, subStatus: preset.sub, contactStatus: preset.contact, workStatus: preset.work };
        onStatusChange(caseData.id, statuses, preset.note);
        // Auto-advance to next case after 500ms
        if (onAutoAdvance) {
            setTimeout(() => onAutoAdvance(), 500);
        }
    }, [caseData.id, onStatusChange, onAutoAdvance]);

    const saveCallback = useCallback(() => {
        if (!callbackTime) return;
        const existing = (() => { try { const s = localStorage.getItem('rv_callbacks'); return s ? JSON.parse(s) : []; } catch { return []; } })();
        const newCb = {
            id: `cb-${Date.now()}`,
            caseId: caseData.id,
            debtorName: caseData.debtor.name,
            officerId: currentUser.id,
            callbackTime: new Date(`${new Date().toISOString().split('T')[0]}T${callbackTime}`).toISOString(),
            note: callbackNote || `Call back ${caseData.debtor.name}`,
        };
        localStorage.setItem('rv_callbacks', JSON.stringify([...existing, newCb]));
        setShowCallbackForm(false);
        setCallbackTime('');
        setCallbackNote('');
        showToast(`Callback set for ${callbackTime}`);
    }, [callbackTime, callbackNote, caseData, currentUser.id]);

    const handleCrmStatusChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
        const newStatus = e.target.value as CRMStatus;
        setCrmStatus(newStatus);
        const available = STATUS_MAP[newStatus] || [];
        if (available.length === 1) {
            setSubStatus(available[0]);
            // Auto-generate remark using AI
            const remark = generateAutoRemark(caseData, newStatus, available[0], contactStatus);
            setNotes(remark.text);
        } else {
            setSubStatus(SubStatus.NONE);
        }
    }, [caseData, contactStatus]);

    // Pre-compute CRM status options once (not on every render)
    const crmStatusOptions = useMemo(() => Object.values(CRMStatus), []);

    // Memoize heavy data so dropdown changes don't re-compute
    const memoizedHistory = useMemo(() => history, [history]);
    const memoizedAuditLog = useMemo(() => auditLog, [auditLog]);

    // AI-powered smart remarks based on CRM status
    const smartRemarkTags: Record<string, string[]> = {
        [CRMStatus.CB]: ['Call back requested', 'Will call after work', 'Asked to call tomorrow', 'Busy right now', 'In meeting'],
        [CRMStatus.PTP]: ['Promised full payment', 'Promised partial payment', 'Will pay by salary date', 'Requested extension', 'Settlement discussion'],
        [CRMStatus.RTP]: ['Refused completely', 'Denies responsibility', 'Disputes amount', 'Claims already paid', 'Abusive language'],
        [CRMStatus.NIP]: ['No response', 'Number unreachable', 'Switched off', 'Number not connected', 'Left voicemail', 'Debtor abroad'],
        [CRMStatus.UTR]: ['Under tracing', 'New number found', 'Address verified', 'Employer contacted', 'Social media traced'],
        [CRMStatus.CLOSED]: ['Full payment received', 'Settlement accepted', 'Account closed by bank', 'Duplicate case'],
        [CRMStatus.NEW]: ['First contact attempt', 'No prior history', 'Assigned for review', 'Pending initial call'],
        [CRMStatus.WDS]: ['Bank recalled', 'Legal issue', 'Duplicate case', 'Customer dispute upheld'],
        [CRMStatus.DISPUTE]: ['Amount disputed', 'Identity fraud claim', 'Unauthorized charges', 'Legal notice received'],
        [CRMStatus.HOLD]: ['Legal hold', 'Bank instruction', 'Awaiting documents', 'Under investigation'],
    };
    const defaultRemarkTags = ['No response', 'RNR', 'Number unreachable', 'Switched off', 'Refused to pay', 'Promise to call back', 'Left voicemail', 'Debtor abroad', 'Number not connected'];

    const TabButton: React.FC<{label: string, count: number, value: typeof activeTab, activeTab: typeof activeTab, setActiveTab: (tab: typeof activeTab) => void}> = ({label, count, value, activeTab, setActiveTab}) => (
         <button
            onClick={() => setActiveTab(value)}
            className={`${activeTab === value ? 'border-primary text-primary dark:text-accent' : 'border-transparent text-text-secondary hover:text-text-primary hover:border-border'} whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm flex items-center gap-2`}
        >
            {label}
            {count > 0 && <span className="ml-2 bg-gray-600 text-gray-200 text-xs font-bold px-2 py-0.5 rounded-full">{count}</span>}
        </button>
    );

    return (
        <div className="bg-transparent dark:bg-transparent">
            {/* === STICKY TOP: Quick Dispositions + Phones === */}
            <div className="sticky top-[57px] z-30 bg-[var(--color-bg-secondary)] border-b border-[var(--color-border)] shadow-sm px-4 py-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-[var(--color-text-tertiary)] uppercase tracking-wide mr-1 font-semibold">Quick:</span>
                    {QUICK_DISPOSITIONS.map(d => (
                        <button key={d.short} type="button" onClick={() => handleQuickDisposition(d)} title={d.label}
                            className={`px-3 py-1.5 text-xs font-bold rounded-md transition hover:scale-105 active:scale-95 ${d.color}`}>
                            {d.short}
                        </button>
                    ))}
                    <div className="ml-auto flex items-center gap-2">
                        {(caseData.debtor.phones || []).filter(Boolean).map((phone, i) => (
                            <button key={i} type="button" onClick={() => copyToClipboard(phone, showToast)} title={`Click to copy: ${phone}`}
                                className="flex items-center gap-1 px-2 py-1 text-sm font-mono bg-[var(--color-bg-tertiary)] rounded border border-[var(--color-border)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] transition cursor-pointer">
                                {ICONS.phone('w-3.5 h-3.5')} {phone}
                            </button>
                        ))}
                        <div className="relative">
                            <button type="button" onClick={() => setShowCallbackForm(f => !f)}
                                className="flex items-center gap-1 px-2 py-1 text-sm font-bold rounded border transition bg-blue-100 text-blue-700 border-blue-200 hover:bg-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800 dark:hover:bg-blue-900/50">
                                {ICONS.calendar('w-3.5 h-3.5')} Set CB
                            </button>
                            {showCallbackForm && (
                                <div className="absolute right-0 top-full mt-1 z-[200] bg-[var(--glass-bg)] border border-[var(--color-border)] rounded-lg shadow-xl p-3 w-56">
                                    <p className="text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-2">Set Callback Time</p>
                                    <input type="time" value={callbackTime} onChange={e => setCallbackTime(e.target.value)}
                                        className="w-full text-sm border border-[var(--color-border)] rounded-md px-2 py-1.5 bg-[var(--color-bg-secondary)] mb-2" />
                                    <input type="text" value={callbackNote} onChange={e => setCallbackNote(e.target.value)}
                                        placeholder="Note (optional)"
                                        className="w-full text-xs border border-[var(--color-border)] rounded-md px-2 py-1.5 bg-[var(--color-bg-secondary)] mb-2" />
                                    <button onClick={saveCallback} disabled={!callbackTime}
                                        className="w-full px-2 py-1.5 text-xs font-bold text-white rounded-md disabled:opacity-40"
                                        style={{ background: 'var(--color-accent)' }}>
                                        Save Callback
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* DNC Warning Banner */}
            {caseData.debtor.isDnc && (
                <div className="px-4 py-2 bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-800 flex items-center gap-2">
                    <svg aria-hidden="true" className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                    </svg>
                    <p className="text-xs font-bold text-red-700 dark:text-red-300">
                        DO NOT CONTACT — Debtor is on DNC list
                        {caseData.debtor.dncReason && <span className="font-normal ml-1">({caseData.debtor.dncReason})</span>}
                    </p>
                </div>
            )}

            {/* === CASE HEADER CARD — premium hero block === */}
            <div className="px-6 py-6 border-b border-[var(--color-border)]" style={{ background: 'var(--color-bg-secondary)' }}>
                <div className="flex items-start gap-5">
                    {/* Large avatar */}
                    <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-white text-2xl font-black flex-shrink-0 shadow-lg"
                        style={{ background: 'linear-gradient(135deg, var(--gradient-start), var(--gradient-end))' }}>
                        {(caseData.debtor.name || '?').charAt(0).toUpperCase()}
                    </div>
                    {/* Name + identifiers */}
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                            <h1 className="text-2xl font-black text-[var(--color-text-primary)]">{caseData.debtor.name}</h1>
                            {caseData.debtor.isDnc && (
                                <span className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white">DNC</span>
                            )}
                            {caseData.cyber === 'Yes' && (
                                <span className="px-2 py-0.5 text-[11px] font-bold rounded bg-orange-500 text-white">CYBER</span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1.5">
                            <span className="font-mono text-xs bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] px-2 py-0.5 rounded text-[var(--color-text-secondary)]">
                                {caseData.loan.accountNumber || 'N/A'}
                            </span>
                            {caseData.loan.bank && <span className="text-sm text-[var(--color-text-secondary)] font-medium">{caseData.loan.bank}</span>}
                            {caseData.loan.product && <><span className="text-[var(--color-text-tertiary)] text-xs">·</span><span className="text-sm text-[var(--color-text-secondary)]">{caseData.loan.product}</span></>}
                            {caseData.loan.bucket && <><span className="text-[var(--color-text-tertiary)] text-xs">·</span><span className="text-sm text-[var(--color-text-secondary)]">{caseData.loan.bucket}</span></>}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-2.5">
                            <span className={`px-3 py-1 text-xs font-bold rounded-full ${caseData.contactStatus === 'Contact' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400'}`}>
                                {caseData.contactStatus}
                            </span>
                            <span className={`px-3 py-1 text-xs font-bold rounded-full ${caseData.workStatus === 'Work' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}`}>
                                {caseData.workStatus}
                            </span>
                            <span className="px-3 py-1 text-xs font-bold rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400">
                                {caseData.crmStatus}
                            </span>
                            {caseData.subStatus && (caseData.subStatus as string) !== '' && (
                                <span className="px-3 py-1 text-xs rounded-full bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">
                                    {caseData.subStatus}
                                </span>
                            )}
                            <span className="text-xs text-[var(--color-text-tertiary)] ml-auto">
                                {caseData.officer?.name || 'Unassigned'} · {formatDate(caseData.creationDate)}
                            </span>
                        </div>
                    </div>
                    {/* O/S Amount — big, right-aligned */}
                    <div className="text-right flex-shrink-0 pl-4 border-l border-[var(--color-border)]">
                        <p className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">Outstanding</p>
                        <p className="text-4xl font-black text-red-600 dark:text-red-400 leading-tight mt-0.5">
                            {formatCurrency(caseData.loan.currentBalance, caseData.loan.currency)}
                        </p>
                        <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                            Original: {formatCurrency(caseData.loan.originalAmount, caseData.loan.currency)}
                        </p>
                        {onDeleteCase && (currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER) && (
                            <button type="button" onClick={() => setShowDeletePanel(f => !f)}
                                className="mt-2 flex items-center gap-1 text-xs font-medium text-red-500 hover:text-red-700 dark:text-red-400 transition ml-auto">
                                {ICONS.trash('w-3.5 h-3.5')} Delete
                            </button>
                        )}
                    </div>
                </div>

                {/* KPI stats row */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mt-5">
                    <div className="rounded-xl bg-[var(--color-bg-tertiary)] p-3 border border-[var(--color-border)]">
                        <p className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">LPD</p>
                        <p className="text-sm font-bold text-[var(--color-text-primary)] mt-1">{formatDate(caseData.loan.lpd) || 'N/A'}</p>
                    </div>
                    <div className="rounded-xl bg-[var(--color-bg-tertiary)] p-3 border border-[var(--color-border)]">
                        <p className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">WOD</p>
                        <p className="text-sm font-bold text-[var(--color-text-primary)] mt-1">{formatDate(caseData.loan.wod) || 'N/A'}</p>
                    </div>
                    <div className="rounded-xl bg-[var(--color-bg-tertiary)] p-3 border border-[var(--color-border)]">
                        <p className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">Product</p>
                        <p className="text-sm font-bold text-[var(--color-text-primary)] mt-1">{caseData.loan.product || 'N/A'}</p>
                    </div>
                    <div className="rounded-xl bg-[var(--color-bg-tertiary)] p-3 border border-[var(--color-border)]">
                        <p className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">Bucket</p>
                        <p className="text-sm font-bold text-[var(--color-text-primary)] mt-1">{caseData.loan.bucket || 'N/A'}</p>
                    </div>
                </div>

                {/* Delete confirmation panel */}
                {showDeletePanel && (
                    <div className="mt-3 p-3 rounded-lg border border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-900/10 space-y-2">
                        <p className="text-xs font-bold text-red-600 dark:text-red-400">Permanently delete this case and all its history.</p>
                        <textarea value={deleteReason} onChange={e => setDeleteReason(e.target.value)}
                            placeholder="Reason for deletion (required)" rows={2}
                            className="w-full text-xs px-3 py-2 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-[var(--color-bg-secondary)]" />
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={() => { setShowDeletePanel(false); setDeleteReason(''); }}
                                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)] transition">Cancel</button>
                            <button type="button" disabled={!deleteReason.trim()}
                                onClick={() => { if (deleteReason.trim()) onDeleteCase!(caseData.id, deleteReason.trim()); }}
                                className="px-3 py-1.5 text-xs font-bold text-white rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 transition">Confirm Delete</button>
                        </div>
                    </div>
                )}

                {/* Flag as Duplicate panel */}
                {showFlagDuplicatePanel && (
                    <div className="mt-3 p-3 rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/10 space-y-2">
                        <p className="text-xs font-bold text-amber-700 dark:text-amber-400">Flag as Duplicate</p>
                        <input value={flagDuplicateRef} onChange={e => setFlagDuplicateRef(e.target.value)}
                            placeholder="Original case ID or account number (optional)"
                            className="w-full text-xs px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[var(--color-bg-secondary)]" />
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={() => { setShowFlagDuplicatePanel(false); setFlagDuplicateRef(''); }}
                                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)] transition">Cancel</button>
                            <button type="button"
                                onClick={async () => {
                                    try {
                                        await casesApi.flagDuplicate(caseData.id, flagDuplicateRef, flagDuplicateRef ? `Duplicate of account/case: ${flagDuplicateRef}` : 'Flagged as potential duplicate — pending admin review');
                                        setShowFlagDuplicatePanel(false);
                                        setFlagDuplicateRef('');
                                        showToast('Case flagged for admin review');
                                    } catch (e: any) {
                                        setToast({ message: e.message || 'Failed to flag case.', type: 'error' });
                                    }
                                }}
                                className="px-3 py-1.5 text-xs font-bold text-white rounded-lg bg-amber-600 hover:bg-amber-700 transition">Flag for Review</button>
                        </div>
                    </div>
                )}
            </div>

            {/* === AI RECOMMENDATION PANEL — always expanded, premium === */}
            <div className={`border-b border-[var(--color-border)] border-l-4 border-l-orange-500 ${aiUrgencyColors[aiPriority.urgency]}`}>
                <div className="px-6 py-4 flex items-center gap-3 flex-wrap">
                    <svg aria-hidden="true" className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    <span className="text-sm font-bold text-[var(--color-text-primary)] uppercase tracking-wider">AI Analysis</span>
                    <span className={`px-3 py-1 text-xs font-black rounded-full uppercase ${aiUrgencyBadge[aiPriority.urgency]}`}>
                        {aiPriority.urgency}
                    </span>
                    <span className={`px-3 py-1 text-xs font-semibold rounded-full ${aiProfileColors[aiProfile.type] || 'bg-gray-100 text-gray-700'}`}>
                        {aiProfile.type}
                    </span>
                    <span className="text-xs font-bold text-[var(--color-text-secondary)] hidden sm:block ml-auto">
                        Score: {aiPriority.score}/1000
                    </span>
                </div>

                <div className="px-6 pb-4 space-y-3">
                    {/* Primary recommendation */}
                    <div>
                        <p className="text-sm font-bold text-[var(--color-text-primary)]">{aiPriority.suggestedAction}</p>
                        <p className="text-xs text-[var(--color-text-secondary)] mt-1">
                            {aiProfile.suggestedStrategy}
                        </p>
                        {aiPriority.reasons.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {aiPriority.reasons.map((r, i) => (
                                    <span key={i} className="text-[11px] px-2 py-0.5 rounded bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">{r}</span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Stat chips: write-off risk + best channel + best time */}
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                            <span className="text-[var(--color-text-tertiary)] uppercase font-bold tracking-wider text-[11px]">Write-off Risk:</span>
                            <span className={`font-bold ${aiWriteOff.riskLevel === 'critical' || aiWriteOff.riskLevel === 'high' ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                {aiWriteOff.probability}% {aiWriteOff.riskLevel}
                            </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                            <span className="text-[var(--color-text-tertiary)] uppercase font-bold tracking-wider text-[11px]">Best Channel:</span>
                            <span className="font-semibold text-[var(--color-text-primary)] capitalize">{aiChannel.primaryChannel.replace('_', ' ')}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                            <span className="text-[var(--color-text-tertiary)] uppercase font-bold tracking-wider text-[11px]">Best Time:</span>
                            <span className="font-semibold text-[var(--color-text-primary)]">{aiCallTime.bestTimeSlot}</span>
                        </span>
                    </div>

                    {/* Call Script */}
                    <div className="flex items-start gap-3 p-3 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                        <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-[var(--color-text-tertiary)] uppercase mb-1 tracking-wider">Suggested Script</p>
                            <p className="text-sm text-[var(--color-text-primary)] italic leading-relaxed">{aiCallScript}</p>
                        </div>
                        <button type="button"
                            onClick={() => {
                                navigator.clipboard.writeText(aiCallScript.replace(/"/g, ''));
                                setAiScriptCopied(true);
                                setTimeout(() => setAiScriptCopied(false), 1500);
                            }}
                            className={`flex-shrink-0 px-3 py-1.5 text-xs font-bold rounded border transition ${aiScriptCopied ? 'bg-emerald-100 text-emerald-700 border-emerald-300' : 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-accent)]'}`}>
                            {aiScriptCopied ? 'Copied!' : 'Copy'}
                        </button>
                    </div>
                </div>
            </div>

            {/* === ACTION + ACTIVITY — two-column always-visible === */}
            <div className="border-b border-[var(--color-border)] bg-[var(--color-bg-muted)]">
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--color-border)]">
                    {/* LEFT: Log Action (always visible) */}
                    <div className="px-6 py-5 space-y-3">
                        <p className="text-sm font-bold text-[var(--color-text-primary)] uppercase tracking-wide flex items-center justify-between">
                            <span>Log Action</span>
                            <button type="button" onClick={() => setShowFlagDuplicatePanel(f => !f)}
                                className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline normal-case tracking-normal">
                                Flag Duplicate
                            </button>
                        </p>
                        <form onSubmit={handleLogAction} className="space-y-3">
                            <div className="flex items-center gap-2 flex-wrap">
                                <select value={contactStatus} onChange={e => setContactStatus(e.target.value as 'Contact' | 'Non Contact')} className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                                    <option>Contact</option>
                                    <option>Non Contact</option>
                                </select>
                                <select value={workStatus} onChange={e => setWorkStatus(e.target.value as 'Work' | 'Non Work')} disabled={contactStatus === 'Non Contact'} className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] disabled:opacity-50">
                                    <option>Work</option>
                                    <option>Non Work</option>
                                </select>
                                <select value={crmStatus} onChange={handleCrmStatusChange} className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                                    {crmStatusOptions.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                                <select value={subStatus} onChange={e => setSubStatus(e.target.value as SubStatus)} disabled={availableSubStatuses.length === 0} className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] disabled:opacity-50">
                                    <option value={SubStatus.NONE}>-- Sub --</option>
                                    {availableSubStatuses.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                                <input type="date" value={nextFollowUp} onChange={e => setNextFollowUp(e.target.value)} className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]" title="Follow-up date" />
                            </div>
                            {crmStatus === CRMStatus.PTP && subStatus === SubStatus.PROMISE_TO_PAY && (
                                <div className="flex items-center gap-2">
                                    <input type="number" value={promisedAmount} onChange={e => setPromisedAmount(e.target.value)} placeholder="PTP Amount" required className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] w-32"/>
                                    <input type="date" value={promisedDate} onChange={e => setPromisedDate(e.target.value)} required className="text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]" />
                                </div>
                            )}
                            <div className="flex flex-wrap gap-1.5">
                                {(smartRemarkTags[crmStatus] || defaultRemarkTags).map(tag => (
                                    <button key={tag} type="button" onClick={() => setNotes(prev => prev ? `${prev}. ${tag}` : tag)}
                                        className={`px-2.5 py-1 text-xs rounded-md border transition ${notes.includes(tag) ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]' : 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]'}`}>
                                        {tag}
                                    </button>
                                ))}
                            </div>
                            <div className="flex items-start gap-2">
                                <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Remark..." rows={2} className="flex-1 text-sm px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] resize-y" />
                                <button type="submit" className="text-sm px-4 py-2 font-bold text-white rounded-lg transition hover:brightness-110 whitespace-nowrap" style={{ background: 'var(--color-accent)' }}>
                                    Save
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* RIGHT: Recent Activity */}
                    <div className="px-6 py-5 space-y-3">
                        <p className="text-sm font-bold text-[var(--color-text-primary)] uppercase tracking-wide flex items-center justify-between">
                            <span>Recent Activity</span>
                            {history.length > 5 && (
                                <button onClick={() => setActiveTab('actionHistory')} className="text-xs font-medium text-[var(--color-text-accent)] hover:underline normal-case tracking-normal">
                                    View all {history.length}
                                </button>
                            )}
                        </p>
                        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                            {history.length > 0 ? history.slice(0, 6).map((h, i) => {
                                const officer = users.find(u => u.id === h.officerId);
                                return (
                                    <div key={h.id || i} className="flex gap-2.5 p-2.5 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                                        <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 mt-0.5" style={{ background: 'var(--color-primary)' }}>
                                            {(officer?.name || 'U').charAt(0)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="text-xs font-semibold text-[var(--color-text-primary)]">{officer?.name?.split(' ')[0] || 'Unknown'}</span>
                                                <span className="text-[11px] px-1.5 py-0.5 rounded font-bold bg-[var(--color-bg-tertiary)] text-[var(--color-text-tertiary)] border border-[var(--color-border)]">{h.type}</span>
                                                <span className="text-[11px] text-[var(--color-text-tertiary)] ml-auto shrink-0">{new Date(h.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span>
                                            </div>
                                            {h.notes && <p className="text-xs text-[var(--color-text-secondary)] mt-1 leading-snug truncate">{h.notes}</p>}
                                            {h.amountPaid != null && h.amountPaid > 0 && (
                                                <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">Paid: {formatCurrency(h.amountPaid, caseData.loan.currency)}</p>
                                            )}
                                            {h.promisedAmount != null && h.promisedAmount > 0 && (
                                                <p className="text-[11px] font-semibold mt-0.5" style={{ color: 'var(--color-accent)' }}>PTP: {formatCurrency(h.promisedAmount, caseData.loan.currency)}</p>
                                            )}
                                        </div>
                                    </div>
                                );
                            }) : (
                                <p className="text-center text-[var(--color-text-tertiary)] text-xs py-6">No activity yet. Use Quick Dispositions above or Log Action.</p>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* === TABS === */}
             <div className="border-b border-border">
                <nav className="-mb-px flex space-x-2 px-6 overflow-x-auto" aria-label="Tabs">
                    <TabButton label="Case Details" count={0} value="caseDetails" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="🧠 AI Coach" count={0} value="aiCoach" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="History" count={history.length} value="actionHistory" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Documents" count={0} value="documents" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Messages" count={0} value="messages" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Settlement" count={0} value="settlement" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Hardship" count={0} value="hardship" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Skip Trace" count={0} value="skipTrace" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Audit" count={auditLog.length} value="auditLog" activeTab={activeTab} setActiveTab={setActiveTab} />
                    <TabButton label="Related" count={relatedCases.length} value="relatedCases" activeTab={activeTab} setActiveTab={setActiveTab} />
                </nav>
            </div>

            {activeTab === 'caseDetails' && (
                <div className="p-0">
                    {/* Edit bar */}
                    <div className="flex items-center justify-between px-6 py-3 border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                        <h3 className="text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-widest">Case Record</h3>
                        <div className="flex items-center gap-2">
                            {isEditing ? (
                                <>
                                    <button onClick={() => { setIsEditing(false); setEditedDebtor({ ...caseData.debtor }); setEditedLoan({ ...caseData.loan }); }} className="px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)]">Cancel</button>
                                    <button onClick={handleSaveDetails} className="px-3 py-1.5 text-xs font-bold text-white rounded-md" style={{ background: 'var(--color-primary)' }}>Save Changes</button>
                                </>
                            ) : (
                                <button onClick={() => setIsEditing(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-300 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50">
                                    {ICONS.edit('w-3.5 h-3.5')} Edit
                                </button>
                            )}
                        </div>
                    </div>

                    {/* SECTION 1: Case Information */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center gap-3">
                            <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                            <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Case Information</p>
                        </div>
                        <div className="px-6 py-5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
                            <InfoPair label="Case Subject" value={caseData.debtor.name} className="sm:col-span-2" />
                            <InfoPair label="A/C Number" value={caseData.loan.accountNumber} />
                            <InfoPair label="Status" value={<span className={`px-2 py-0.5 text-xs font-bold rounded-full ${caseData.contactStatus === 'Contact' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400'}`}>{caseData.crmStatus}</span>} />
                            <InfoPair label="Assigned Officer" value={caseData.officer?.name || 'Unassigned'} />
                            <InfoPair label="Status Code" value={caseData.statusCode} />
                            <InfoPair label="Case Type" value={caseData.workStatus} />
                            <InfoPair label="Creation Date" value={formatDate(caseData.creationDate)} />
                            <InfoPair label="Cyber Flag" value={caseData.cyber} />
                        </div>
                    </div>

                    {/* SECTION 2: Credit / Financial Information */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center gap-3">
                            <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                            <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Credit Information</p>
                        </div>
                        <div className="px-6 py-5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
                            <InfoPair label="Total Outstanding (O/S)" value={<span className="text-red-600 dark:text-red-400 font-bold">{formatCurrency(caseData.loan.currentBalance, caseData.loan.currency)}</span>} />
                            <InfoPair label="Original Amount" value={formatCurrency(caseData.loan.originalAmount, caseData.loan.currency)} />
                            <InfoPair label="Currency" value={caseData.loan.currency} />
                            <InfoPair label="Last Payment Date (LPD)" value={formatDate(caseData.loan.lpd)} />
                            <InfoPair label="Write-off Date (WOD)" value={formatDate(caseData.loan.wod)} />
                            <InfoPair label="Bucket" value={caseData.loan.bucket} />
                            <InfoPair label="CIF Number" value={caseData.loan.cif} />
                            <InfoPair label="ICA Number" value={(caseData.loan as any).ica} />
                        </div>
                    </div>

                    {/* SECTION 3: Case Additional Information */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center gap-3">
                            <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                            <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Case Additional Information</p>
                        </div>
                        <div className="px-6 py-5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
                            <InfoPair label="Bank Name" value={caseData.loan.bank} />
                            <InfoPair label="Product" value={caseData.loan.product} />
                            <InfoPair label="Sub Product" value={caseData.loan.subProduct} />
                            <InfoPair label="Bank Coordinator" value={(caseData.loan as any).bankCoordinator} />
                            <InfoPair label="Tracing Status" value={caseData.tracingStatus} />
                            <InfoPair label="Sub Status" value={caseData.subStatus} />
                            <InfoPair label="Contact Status" value={caseData.contactStatus} />
                            <InfoPair label="Work Status" value={caseData.workStatus} />
                            {(caseData.loan as any).bankMetadata && Object.entries((caseData.loan as any).bankMetadata as Record<string, string>).map(([k, v]) => (
                                <InfoPair key={k} label={k} value={v} />
                            ))}
                        </div>
                    </div>

                    {/* SECTION 4: Contact Details */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center gap-3">
                            <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                            <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Contact Details</p>
                        </div>
                        <div className="px-6 py-5">
                            {isEditing ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-wide mb-1.5">Phone Numbers</p>
                                        <div className="space-y-1.5">
                                            {(editedDebtor.phones || []).map((phone, index) => (
                                                <div key={index} className="flex items-center gap-2">
                                                    <input type="tel" value={phone} onChange={(e) => handleDetailListChange('phones', index, e.target.value)} className="block w-full text-xs bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-md px-2.5 py-1.5"/>
                                                    <button type="button" aria-label="Remove phone number" onClick={() => handleRemoveDetailListItem('phones', index)} disabled={(editedDebtor.phones || []).length <= 1} className="p-1 text-red-500 disabled:opacity-40">{ICONS.trash('w-3.5 h-3.5')}</button>
                                                </div>
                                            ))}
                                            <button type="button" onClick={() => handleAddDetailListItem('phones')} className="text-xs text-[var(--color-text-accent)] flex items-center gap-1">{ICONS.plus('w-3 h-3')} Add Phone</button>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-wide mb-1.5">Email Addresses</p>
                                        <div className="space-y-1.5">
                                            {(editedDebtor.emails || []).map((email, index) => (
                                                <div key={index} className="flex items-center gap-2">
                                                    <input type="email" value={email} onChange={(e) => handleDetailListChange('emails', index, e.target.value)} className="block w-full text-xs bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-md px-2.5 py-1.5"/>
                                                    <button type="button" aria-label="Remove email" onClick={() => handleRemoveDetailListItem('emails', index)} disabled={(editedDebtor.emails || []).length <= 1} className="p-1 text-red-500 disabled:opacity-40">{ICONS.trash('w-3.5 h-3.5')}</button>
                                                </div>
                                            ))}
                                            <button type="button" onClick={() => handleAddDetailListItem('emails')} className="text-xs text-[var(--color-text-accent)] flex items-center gap-1">{ICONS.plus('w-3 h-3')} Add Email</button>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2">
                                    {(caseData.debtor.phones || []).filter(Boolean).map((phone, i) => (
                                        <div key={i}>
                                            <p className="text-xs text-[var(--color-text-tertiary)] uppercase tracking-wide">Mobile {i + 1}</p>
                                            <button type="button" onClick={() => copyToClipboard(phone, showToast)}
                                                className="text-sm font-semibold text-[var(--color-text-primary)] font-mono hover:text-[var(--color-accent)] transition flex items-center gap-1 mt-0.5">
                                                {phone} <span className="text-[11px] opacity-50">(copy)</span>
                                            </button>
                                        </div>
                                    ))}
                                    {(caseData.debtor.emails || []).filter(Boolean).map((email, i) => (
                                        <div key={i}>
                                            <p className="text-xs text-[var(--color-text-tertiary)] uppercase tracking-wide">Email {i + 1}</p>
                                            <p className="text-sm font-medium text-[var(--color-text-primary)] break-all mt-0.5">{email}</p>
                                        </div>
                                    ))}
                                    {(caseData.debtor.phones || []).length === 0 && (caseData.debtor.emails || []).length === 0 && (
                                        <p className="text-xs text-[var(--color-text-tertiary)] col-span-3">No contact details on file.</p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* SECTION 5: Personal Information */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center gap-3">
                            <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                            <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Personal Information</p>
                        </div>
                        <div className="px-6 py-5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
                            <EditableInfoPair label="Full Name" value={editedDebtor.name} isEditing={isEditing} name="name" onChange={(v) => handleDetailChange('name', v)} className="sm:col-span-2"/>
                            <EditableInfoPair label="Date of Birth" value={editedDebtor.dob} isEditing={isEditing} name="dob" onChange={(v) => handleDetailChange('dob', v)} type="date"/>
                            <EditableInfoPair label="Passport No." value={editedDebtor.passport} isEditing={isEditing} name="passport" onChange={(v) => handleDetailChange('passport', v)} />
                            <EditableInfoPair label="CNIC / ID" value={editedDebtor.cnic} isEditing={isEditing} name="cnic" onChange={(v) => handleDetailChange('cnic', v)} />
                            <EditableInfoPair label="Emirates ID" value={editedDebtor.eid} isEditing={isEditing} name="eid" onChange={(v) => handleDetailChange('eid', v)} />
                            <EditableInfoPair label="Address" value={editedDebtor.address} isEditing={isEditing} name="address" onChange={(v) => handleDetailChange('address', v)} className="col-span-2 sm:col-span-4"/>
                        </div>
                    </div>

                    {/* SECTION 6: Tracing / Skip Trace */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                                <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Skip Trace / Tracing Details</p>
                            </div>
                            <button onClick={() => setShowTracingModal(true)} className="flex items-center gap-1 text-xs font-medium text-[var(--color-text-accent)] hover:underline">
                                {ICONS.plus('w-3.5 h-3.5')} Add Note
                            </button>
                        </div>
                        <div className="px-6 py-5">
                            {(caseData.debtor.tracingHistory || []).length > 0 ? (
                                <div className="space-y-1.5">
                                    {[...(caseData.debtor.tracingHistory || [])].reverse().slice(0, 5).map((item, idx) => {
                                        const officer = users.find(u => u.id === item.officerId);
                                        return (
                                            <div key={idx} className="flex items-start gap-3 text-sm p-2.5 rounded-lg bg-[var(--color-bg-muted)] border border-[var(--color-border)]">
                                                <span className="text-[var(--color-text-tertiary)] shrink-0 w-20 text-xs">{new Date(item.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })}</span>
                                                <span className="text-[var(--color-text-primary)] flex-1">{item.note}</span>
                                                <span className="text-[var(--color-text-tertiary)] shrink-0 text-xs">{officer?.name?.split(' ')[0]}</span>
                                            </div>
                                        );
                                    })}
                                    {(caseData.debtor.tracingHistory || []).length > 5 && (
                                        <button onClick={() => setShowTracingModal(true)} className="text-xs text-[var(--color-text-accent)] hover:underline">View all {(caseData.debtor.tracingHistory || []).length}...</button>
                                    )}
                                </div>
                            ) : (
                                <p className="text-xs text-[var(--color-text-tertiary)] py-1">No tracing records.</p>
                            )}
                        </div>
                    </div>

                    {/* SECTION 7: Assign / Share Information */}
                    <div className="border-b border-[var(--color-border)]">
                        <div className="px-6 py-3 bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] flex items-center gap-3">
                            <div className="w-1 h-4 rounded-full" style={{ background: 'var(--color-accent)' }} />
                            <p className="text-xs font-bold text-[var(--color-text-primary)] uppercase tracking-widest">Assignment Information</p>
                        </div>
                        <div className="px-6 py-5 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
                            <InfoPair label="Assigned To" value={caseData.officer?.name || 'Unassigned'} />
                            <InfoPair label="Bank Coordinator" value={(caseData.loan as any).bankCoordinator} />
                            <InfoPair label="Case ID (short)" value={caseData.id?.slice(-8)?.toUpperCase()} />
                        </div>
                    </div>
                </div>
            )}
            
            {activeTab === 'actionHistory' && (
                <div className="p-4">
                    <div className="space-y-2 -ml-4">
                        {history.map(item => <TimelineItem key={item.id} item={item} users={users} currency={caseData.loan.currency} />)}
                            {history.length === 0 && <p className="text-center text-text-secondary p-4">No activities logged yet.</p>}
                    </div>
                </div>
            )}
            {activeTab === 'auditLog' && (
                <div className="p-4">
                    <div className="space-y-4">
                            {auditLog.map(item => <AuditLogItem key={item.id} item={item} users={users} />)}
                            {auditLog.length === 0 && <p className="text-center text-text-secondary p-4">No audit records found.</p>}
                    </div>
                </div>
            )}
            {activeTab === 'relatedCases' && (
                <div className="p-4">
                    {relatedCases.length > 0 ? (
                         <div className="space-y-4">
                            {relatedCases.map(c => (
                                <div key={c.id} className="p-4 border border-border rounded-lg bg-surface-muted">
                                    <p className="font-semibold text-text-primary">{c.loan.bank} - {c.loan.product}</p>
                                    <p className="text-sm text-text-secondary">Account: {c.loan.accountNumber}</p>
                                    <p className="text-sm font-bold text-red-500 mt-1">O/S: {formatCurrency(c.loan.currentBalance, c.loan.currency)}</p>
                                    <p className="text-xs text-text-secondary mt-1">Assigned to: {c.officer.name}</p>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center text-text-secondary">
                            <p>No other cases found for this debtor.</p>
                        </div>
                    )}
                </div>
            )}
            {activeTab === 'documents' && (
                <div className="p-4">
                    <DocumentAttachments caseId={caseData.id} debtorName={caseData.debtor.name} currentUser={currentUser} />
                </div>
            )}
            {activeTab === 'messages' && (
                <div className="p-4">
                    <MessageTemplates caseData={caseData} currentUser={currentUser} />
                </div>
            )}
            {activeTab === 'settlement' && (
                <div className="p-4">
                    <SettlementCalculator caseData={caseData} currentUser={currentUser} />
                </div>
            )}
            {activeTab === 'hardship' && (
                <div className="p-4">
                    <HardshipAssessment caseData={caseData} currentUser={currentUser} />
                </div>
            )}
            {activeTab === 'skipTrace' && (
                <div className="p-4">
                    <SkipTracing caseData={caseData} currentUser={currentUser} />
                </div>
            )}

            {activeTab === 'aiCoach' && (
                <div className="p-4">
                    <RecoveryCoachPanel case={caseData} allCases={allCases} compact />
                </div>
            )}

            {/* Fix 12: component-state toast — screen-reader accessible, no DOM injection */}
            {toast && (
                <div
                    role="status"
                    aria-live="polite"
                    style={{
                        position: 'fixed', bottom: 16, right: 16,
                        background: toast.type === 'success' ? '#10B981' : '#EF4444',
                        color: '#fff', padding: '8px 16px', borderRadius: 8,
                        fontSize: 13, fontWeight: 600, zIndex: 9999,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                        display: 'flex', alignItems: 'center', gap: 8,
                    }}
                >
                    {toast.message}
                    <button
                        onClick={() => setToast(null)}
                        aria-label="Dismiss notification"
                        className="ml-3 text-white/60 hover:text-white"
                    >
                        <svg className="w-4 h-4" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            )}

            {/* === TRACING DETAILS MODAL === */}
            {showTracingModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4" onClick={() => setShowTracingModal(false)}>
                    <div className="bg-[var(--color-bg-secondary)] rounded-2xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden border border-[var(--color-border)]" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--color-border)]" style={{ background: 'linear-gradient(135deg, var(--gradient-start), var(--gradient-end))' }}>
                            <div className="flex items-center gap-2">
                                {ICONS.search('w-4 h-4 text-white/70')}
                                <h3 className="text-sm font-bold text-white">Tracing Details — {caseData.debtor.name}</h3>
                            </div>
                            <button onClick={() => setShowTracingModal(false)} aria-label="Close tracing" className="text-white/60 hover:text-white p-1">
                                {ICONS.close('w-4 h-4')}
                            </button>
                        </div>
                        <div className="p-5 space-y-4 overflow-y-auto flex-1">
                            <div>
                                <label className="text-[11px] font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wide">Add New Tracing Note</label>
                                <textarea
                                    value={newTracingNote}
                                    onChange={(e) => setNewTracingNote(e.target.value)}
                                    placeholder="e.g., Found new contact via MOL, Debtor relocated to Sharjah, Employer verified at XYZ Co..."
                                    rows={3}
                                    className="mt-1.5 block w-full text-sm rounded-lg"
                                />
                                <button
                                    onClick={() => { handleAddTracingNote(); }}
                                    disabled={!newTracingNote.trim()}
                                    className="mt-2 w-full py-2 text-xs font-bold rounded-lg text-white disabled:opacity-40 transition"
                                    style={{ background: 'var(--color-primary)' }}
                                >
                                    Add to Tracing Log
                                </button>
                            </div>
                            <hr className="border-[var(--color-border)]" />
                            <div>
                                <p className="text-[11px] font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wide mb-2">
                                    Tracing History ({(caseData.debtor.tracingHistory || []).length})
                                </p>
                                <div className="space-y-2">
                                    {[...(caseData.debtor.tracingHistory || [])].reverse().map((item, idx) => {
                                        const officer = users.find(u => u.id === item.officerId);
                                        return (
                                            <div key={idx} className="p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-muted)]">
                                                <div className="flex items-center justify-between mb-1">
                                                    <span className="text-[11px] font-semibold text-[var(--color-text-primary)]">{officer?.name || 'Unknown'}</span>
                                                    <span className="text-[10px] text-[var(--color-text-tertiary)]">{new Date(item.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                                </div>
                                                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">{item.note}</p>
                                            </div>
                                        );
                                    })}
                                    {(caseData.debtor.tracingHistory || []).length === 0 && (
                                        <p className="text-center text-[var(--color-text-tertiary)] text-xs py-6">No tracing records yet.</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

export default CaseDetailView;