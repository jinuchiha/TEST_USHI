import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Action, ActionType, User, Role, CRMStatus, SubStatus, AuditLogEntry, CaseDetailViewProps, Debtor, Loan, TracingLogEntry } from '../../types';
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
import { HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar, TabItem } from '../shared/TabBar';
import { useFeedback } from '../../src/contexts/FeedbackContext';

type CaseTab = 'caseDetails' | 'actionHistory' | 'auditLog' | 'relatedCases' | 'documents' | 'messages' | 'settlement' | 'hardship' | 'skipTrace' | 'aiCoach';

const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary disabled:opacity-50';
const PILL = 'inline-flex items-center rounded-sm border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary';
const DANGER_PILL = 'inline-flex items-center rounded-sm bg-[var(--color-danger-light)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-danger)]';
const QUIET_BTN = 'inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 text-[12px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:opacity-50';
const LINK_BTN = 'flex items-center gap-1 text-[12px] font-medium text-text-secondary hover:text-text-primary hover:underline';
const SECTION_GRID = 'grid grid-cols-2 gap-x-6 gap-y-4 px-6 py-4 sm:grid-cols-4';
const EMPTY_TEXT = 'py-6 text-center text-[13px] text-text-tertiary';
const TIMELINE_DOT = 'flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-text-secondary';

const SectionHead: React.FC<{ title: string; action?: React.ReactNode }> = ({ title, action }) => (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-6 py-2">
        <h3 className="text-[12px] font-medium text-text-secondary">{title}</h3>
        {action}
    </div>
);

const InfoPair: React.FC<{ label: string; value: React.ReactNode; className?: string }> = ({ label, value, className = '' }) => (
    <div className={className}>
        <p className="text-[12px] text-text-tertiary">{label}</p>
        <p className="mt-0.5 break-words text-[13.5px] text-text-primary">{value || '—'}</p>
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
        <p className="text-[12px] text-text-tertiary">{label}</p>
        {isEditing ? (
            <input
                type={type}
                name={name}
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                aria-label={label}
                className={`${FIELD} mt-0.5 block w-full`}
            />
        ) : (
            <p className="mt-0.5 break-words text-[13.5px] text-text-primary">{value || '—'}</p>
        )}
    </div>
);


const actionTypeIcons: Record<ActionType, React.ReactNode> = {
    [ActionType.SOFT_CALL]: ICONS.phone('w-4 h-4'),
    [ActionType.EMAIL_NOTICE]: ICONS.email('w-4 h-4'),
    [ActionType.LEGAL_ASSESSMENT]: ICONS.legal('w-4 h-4'),
    [ActionType.PAYMENT_PLAN_AGREED]: ICONS.calendar('w-4 h-4'),
    [ActionType.PAYMENT_RECEIVED]: ICONS.money('w-4 h-4'),
    [ActionType.CASE_CREATED]: ICONS.case('w-4 h-4'),
    [ActionType.STATUS_UPDATE]: ICONS.interaction('w-4 h-4'),
};

const TimelineItem: React.FC<{ item: Action; users: User[]; currency: string; }> = ({ item, users, currency }) => {
    const officer = users.find(u => u.id === item.officerId);
    return (
        <div className="flex gap-4">
            <div className="flex flex-col items-center">
                <div className={TIMELINE_DOT}>
                    {actionTypeIcons[item.type] || ICONS.general('w-4 h-4')}
                </div>
                <div className="h-full w-px bg-[var(--color-border)]"></div>
            </div>
            <div className="pb-6 w-full">
                <div className="flex flex-wrap justify-between items-start gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className={PILL}>
                            {item.type}
                        </span>
                        <span className="text-[13px] font-medium text-text-primary">{officer?.name || 'Unknown'}</span>
                    </div>
                    <p className="shrink-0 font-mono text-[11px] text-text-tertiary">{new Date(item.timestamp).toLocaleString()}</p>
                </div>
                {item.notes && (
                    <p className="mt-1 text-[13px] leading-relaxed text-text-primary">{item.notes}</p>
                )}
                {item.amountPaid != null && item.amountPaid > 0 && (
                    <p className="mt-1.5 text-[13px] text-[var(--color-success)]">
                        Paid <span className="font-mono">{formatCurrency(item.amountPaid, currency)}</span>
                        {item.paymentType && <span className="ml-1 text-text-tertiary">({item.paymentType})</span>}
                    </p>
                )}
                {item.promisedAmount != null && item.promisedAmount > 0 && item.promisedDate && (
                    <p className="mt-1.5 text-[13px] text-text-secondary">
                        Promise to pay <span className="font-mono text-text-primary">{formatCurrency(item.promisedAmount, currency)}</span> by {formatDate(item.promisedDate)}
                    </p>
                )}
            </div>
        </div>
    );
};

const AuditLogItem: React.FC<{ item: AuditLogEntry; users: User[] }> = ({ item, users }) => {
     const user = users.find(u => u.id === item.userId);
    return (
        <div className="py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-medium text-text-primary">{user?.name || 'System'}</p>
                <p className="font-mono text-[11px] text-text-tertiary">{new Date(item.timestamp).toLocaleString()}</p>
            </div>
            <p className="mt-0.5 text-[13px] text-text-secondary">{item.details}</p>
        </div>
    );
}

// One-click disposition presets — each auto-fills all statuses + notes in ONE click
const QUICK_DISPOSITIONS: { label: string; short: string; contact: 'Contact' | 'Non Contact'; work: 'Work' | 'Non Work'; crm: CRMStatus; sub: SubStatus; note: string }[] = [
    { label: 'RNR', short: 'RNR', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.RNR, note: 'Ring no response' },
    { label: 'Switched Off', short: 'SO', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.SWITCHED_OFF, note: 'Phone switched off' },
    { label: 'Not Connected', short: 'NC', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.NOT_CONNECTED, note: 'Number not connected' },
    { label: 'Call Back', short: 'CB', contact: 'Contact', work: 'Work', crm: CRMStatus.CB, sub: SubStatus.CALL_BACK, note: 'Debtor requested call back' },
    { label: 'PTP', short: 'PTP', contact: 'Contact', work: 'Work', crm: CRMStatus.PTP, sub: SubStatus.PROMISE_TO_PAY, note: 'Promise to pay' },
    { label: 'Refused', short: 'RTP', contact: 'Contact', work: 'Work', crm: CRMStatus.RTP, sub: SubStatus.REFUSE_TO_PAY, note: 'Debtor refused to pay' },
    { label: 'Dispute', short: 'DSP', contact: 'Contact', work: 'Work', crm: CRMStatus.DISPUTE, sub: SubStatus.DISPUTE_AMOUNT, note: 'Debtor disputes the amount' },
    { label: 'Left VM', short: 'LVM', contact: 'Non Contact', work: 'Non Work', crm: CRMStatus.NCC, sub: SubStatus.LEFT_MESSAGE, note: 'Left voicemail' },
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
    const [showCallbackForm, setShowCallbackForm] = useState(false);
    const [callbackTime, setCallbackTime] = useState('');
    const [callbackNote, setCallbackNote] = useState('');
    const [newTracingNote, setNewTracingNote] = useState('');
    const [showTracingModal, setShowTracingModal] = useState(false);
    const [showDeletePanel, setShowDeletePanel] = useState(false);
    const [showFlagDuplicatePanel, setShowFlagDuplicatePanel] = useState(false);
    const [flagDuplicateRef, setFlagDuplicateRef] = useState('');
    const [deleteReason, setDeleteReason] = useState('');

    const [activeTab, setActiveTab] = useState<CaseTab>('caseDetails');
    const [isEditing, setIsEditing] = useState(false);
    // Fix 10: split into two state objects to avoid id collision between Debtor and Loan
    const [editedDebtor, setEditedDebtor] = useState({ ...caseData.debtor });
    const [editedLoan, setEditedLoan] = useState({ ...caseData.loan });
    const { showToast } = useFeedback();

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
                    showToast('Please provide a valid positive promised amount and date for PTP.', 'error');
                    return;
                }
                ptpDetails = { promisedAmount: pAmount, promisedDate };
            }
            // Notes are required only for legal escalation and settlement — optional for others
            const requiresNotes = [CRMStatus.DISPUTE].includes(crmStatus) || subStatus === SubStatus.REFUSE_OR_SETTLE;
            if (requiresNotes && !notes.trim() && !ptpDetails) {
                showToast('Please add notes for legal/settlement actions.', 'error');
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
    }, [callbackTime, callbackNote, caseData, currentUser.id, showToast]);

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


    const tabs: TabItem<CaseTab>[] = [
        { id: 'caseDetails', label: 'Case details' },
        { id: 'aiCoach', label: 'AI coach' },
        { id: 'actionHistory', label: 'History', count: history.length },
        { id: 'documents', label: 'Documents' },
        { id: 'messages', label: 'Messages' },
        { id: 'settlement', label: 'Settlement' },
        { id: 'hardship', label: 'Hardship' },
        { id: 'skipTrace', label: 'Skip trace' },
        { id: 'auditLog', label: 'Audit', count: auditLog.length },
        { id: 'relatedCases', label: 'Related', count: relatedCases.length },
    ];
    const tracingHistory = caseData.debtor.tracingHistory || [];
    const canDelete = Boolean(onDeleteCase) && (currentUser.role === Role.ADMIN || currentUser.role === Role.MANAGER);

    return (
        <div className="bg-transparent">
            {/* Sticky bar: one-click dispositions, phones, callback */}
            <div className="sticky top-[57px] z-30 border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[12px] text-text-tertiary">Quick log</span>
                    {QUICK_DISPOSITIONS.map(d => (
                        <button key={d.short} type="button" onClick={() => handleQuickDisposition(d)} title={d.label}
                            className={`${QUIET_BTN} font-mono`}>
                            {d.short}
                        </button>
                    ))}
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                        {(caseData.debtor.phones || []).filter(Boolean).map((phone, i) => (
                            <button key={i} type="button" onClick={() => copyToClipboard(phone, showToast)} title={`Copy ${phone}`}
                                className={`${QUIET_BTN} font-mono`}>
                                {ICONS.phone('w-3.5 h-3.5')} {phone}
                            </button>
                        ))}
                        <div className="relative">
                            <button type="button" onClick={() => setShowCallbackForm(f => !f)} className={QUIET_BTN}>
                                {ICONS.calendar('w-3.5 h-3.5')} Set callback
                            </button>
                            {showCallbackForm && (
                                <div className="absolute right-0 top-full z-[200] mt-1 w-60 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-3 shadow-floating">
                                    <p className="mb-2 text-[12px] font-medium text-text-secondary">Callback time today</p>
                                    <input type="time" aria-label="Callback time" value={callbackTime} onChange={e => setCallbackTime(e.target.value)}
                                        className={`${FIELD} mb-2 w-full`} />
                                    <input type="text" aria-label="Callback note" value={callbackNote} onChange={e => setCallbackNote(e.target.value)}
                                        placeholder="Note (optional)" className={`${FIELD} mb-2 w-full`} />
                                    <HeaderButton primary onClick={saveCallback} disabled={!callbackTime} className="w-full justify-center">
                                        Save callback
                                    </HeaderButton>
                                    <p className="mt-2 text-[12px] text-[var(--color-warning)]">
                                        Saved in this browser only. Not shared with your team and lost if browser data is cleared.
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {caseData.debtor.isDnc && (
                <div role="alert" className="border-b border-[var(--color-border)] bg-[var(--color-danger-light)] px-6 py-2 text-[13px] font-medium text-[var(--color-danger)]">
                    Do not contact. Debtor is on the DNC list
                    {caseData.debtor.dncReason && <span className="ml-1 font-normal">({caseData.debtor.dncReason})</span>}
                </div>
            )}

            {/* Case header */}
            <header className="border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-6 py-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-text-primary">{caseData.debtor.name}</h1>
                            {caseData.debtor.isDnc && <span className={DANGER_PILL}>DNC</span>}
                            {caseData.cyber === 'Yes' && (
                                <span className="inline-flex items-center rounded-sm bg-[var(--color-warning-light)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-warning)]">Cyber</span>
                            )}
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-text-secondary">
                            <span className="font-mono text-text-primary">{caseData.loan.accountNumber || '—'}</span>
                            {caseData.loan.bank && <span>· {caseData.loan.bank}</span>}
                            {caseData.loan.product && <span>· {caseData.loan.product}</span>}
                            {caseData.loan.bucket && <span>· {caseData.loan.bucket}</span>}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span className={PILL}>{caseData.crmStatus}</span>
                            {caseData.subStatus && (caseData.subStatus as string) !== '' && <span className={PILL}>{caseData.subStatus}</span>}
                            <span className={PILL}>{caseData.contactStatus}</span>
                            <span className={PILL}>{caseData.workStatus}</span>
                        </div>
                    </div>
                    <div className="shrink-0 text-right">
                        <p className="text-[12px] text-text-tertiary">Outstanding</p>
                        <p className="font-mono text-[26px] font-medium leading-tight text-text-primary">
                            {formatCurrency(caseData.loan.currentBalance, caseData.loan.currency)}
                        </p>
                        {canDelete && (
                            <button type="button" onClick={() => setShowDeletePanel(f => !f)}
                                className="ml-auto mt-1.5 flex items-center gap-1 text-[12px] font-medium text-[var(--color-danger)] hover:underline">
                                {ICONS.trash('w-3.5 h-3.5')} Delete case
                            </button>
                        )}
                    </div>
                </div>

                <div className={`${KPI_GRID_CLASS} mt-4 grid-cols-2 sm:grid-cols-4`}>
                    <KpiCell label="Original amount" value={formatCurrency(caseData.loan.originalAmount, caseData.loan.currency)} />
                    <KpiCell label="Last payment date" value={formatDate(caseData.loan.lpd) || '—'} />
                    <KpiCell label="Write-off date" value={formatDate(caseData.loan.wod) || '—'} />
                    <KpiCell label="Assigned officer" value={caseData.officer?.name || 'Unassigned'} sub={`Created ${formatDate(caseData.creationDate)}`} />
                </div>

                {showDeletePanel && (
                    <div className="mt-3 space-y-2 rounded-lg border border-[var(--color-danger)] bg-[var(--color-danger-light)] p-3">
                        <p className="text-[13px] font-medium text-[var(--color-danger)]">Permanently delete this case and all its history.</p>
                        <textarea aria-label="Reason for deletion" value={deleteReason} onChange={e => setDeleteReason(e.target.value)}
                            placeholder="Reason for deletion (required)" rows={2} className={`${FIELD} w-full`} />
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={() => { setShowDeletePanel(false); setDeleteReason(''); }} className={QUIET_BTN}>Cancel</button>
                            <button type="button" disabled={!deleteReason.trim()}
                                onClick={() => { if (deleteReason.trim()) onDeleteCase!(caseData.id, deleteReason.trim()); }}
                                className="inline-flex h-8 items-center rounded-md bg-[var(--color-danger)] px-2.5 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-40">Confirm delete</button>
                        </div>
                    </div>
                )}

                {showFlagDuplicatePanel && (
                    <div className="mt-3 space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
                        <p className="text-[13px] font-medium text-text-primary">Flag as duplicate</p>
                        <input aria-label="Original case ID or account number" value={flagDuplicateRef} onChange={e => setFlagDuplicateRef(e.target.value)}
                            placeholder="Original case ID or account number (optional)" className={`${FIELD} w-full`} />
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={() => { setShowFlagDuplicatePanel(false); setFlagDuplicateRef(''); }} className={QUIET_BTN}>Cancel</button>
                            <HeaderButton primary className="!h-8 !text-[12px]"
                                onClick={async () => {
                                    try {
                                        await casesApi.flagDuplicate(caseData.id, flagDuplicateRef, flagDuplicateRef ? `Duplicate of account/case: ${flagDuplicateRef}` : 'Flagged as potential duplicate — pending admin review');
                                        setShowFlagDuplicatePanel(false);
                                        setFlagDuplicateRef('');
                                        showToast('Case flagged for admin review');
                                    } catch (e: any) {
                                        showToast(e.message || 'Failed to flag case.', 'error');
                                    }
                                }}>Flag for review</HeaderButton>
                        </div>
                    </div>
                )}
            </header>

            {/* Rule-based guidance computed in the browser from this case's history */}
            <section className="border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-6 py-4">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[13px] font-semibold text-text-primary">Suggested next step</h2>
                    <span className={PILL}>{aiPriority.urgency} priority</span>
                    <span className={PILL}>{aiProfile.type}</span>
                    <span className="ml-auto hidden text-[12px] text-text-tertiary sm:block">
                        Priority score <span className="font-mono text-text-primary">{aiPriority.score}/1000</span>
                    </span>
                </div>
                <p className="mt-0.5 text-[12px] text-text-tertiary">Rule-based estimate from this case&apos;s status, dates and history. Not a trained prediction.</p>
                <p className="mt-2 text-[13.5px] font-medium text-text-primary">{aiPriority.suggestedAction}</p>
                <p className="mt-0.5 text-[13px] text-text-secondary">{aiProfile.suggestedStrategy}</p>
                {aiPriority.reasons.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {aiPriority.reasons.map((r, i) => <span key={i} className={PILL}>{r}</span>)}
                    </div>
                )}
                <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
                    <div className="flex gap-1.5">
                        <dt className="text-text-tertiary">Write-off risk score</dt>
                        <dd className="font-mono text-text-primary">{aiWriteOff.probability}/100 ({aiWriteOff.riskLevel})</dd>
                    </div>
                    <div className="flex gap-1.5">
                        <dt className="text-text-tertiary">Suggested channel</dt>
                        <dd className="capitalize text-text-primary">{aiChannel.primaryChannel.replace('_', ' ')}</dd>
                    </div>
                    <div className="flex gap-1.5">
                        <dt className="text-text-tertiary">Suggested time</dt>
                        <dd className="text-text-primary">{aiCallTime.bestTimeSlot}</dd>
                    </div>
                </dl>
                <div className="mt-3 flex items-start gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
                    <div className="min-w-0 flex-1">
                        <p className="mb-1 text-[12px] text-text-tertiary">Suggested script</p>
                        <p className="text-[13.5px] leading-relaxed text-text-primary">{aiCallScript}</p>
                    </div>
                    <button type="button" className={`${QUIET_BTN} shrink-0`}
                        onClick={() => {
                            navigator.clipboard.writeText(aiCallScript.replace(/"/g, ''));
                            setAiScriptCopied(true);
                            setTimeout(() => setAiScriptCopied(false), 1500);
                        }}>
                        {aiScriptCopied ? 'Copied' : 'Copy'}
                    </button>
                </div>
            </section>

            {/* Log action + recent activity */}
            <div className="border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                <div className="grid grid-cols-1 divide-y divide-[var(--color-border)] md:grid-cols-2 md:divide-x md:divide-y-0">
                    <div className="space-y-3 px-6 py-4">
                        <div className="flex items-center justify-between">
                            <h2 className="text-[13px] font-semibold text-text-primary">Log action</h2>
                            <button type="button" onClick={() => setShowFlagDuplicatePanel(f => !f)}
                                className="text-[12px] font-medium text-text-secondary hover:text-text-primary hover:underline">
                                Flag duplicate
                            </button>
                        </div>
                        <form onSubmit={handleLogAction} className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <select aria-label="Contact status" value={contactStatus} onChange={e => setContactStatus(e.target.value as 'Contact' | 'Non Contact')} className={FIELD}>
                                    <option>Contact</option>
                                    <option>Non Contact</option>
                                </select>
                                <select aria-label="Work status" value={workStatus} onChange={e => setWorkStatus(e.target.value as 'Work' | 'Non Work')} disabled={contactStatus === 'Non Contact'} className={FIELD}>
                                    <option>Work</option>
                                    <option>Non Work</option>
                                </select>
                                <select aria-label="CRM status" value={crmStatus} onChange={handleCrmStatusChange} className={FIELD}>
                                    {crmStatusOptions.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                                <select aria-label="Sub status" value={subStatus} onChange={e => setSubStatus(e.target.value as SubStatus)} disabled={availableSubStatuses.length === 0} className={FIELD}>
                                    <option value={SubStatus.NONE}>Sub status</option>
                                    {availableSubStatuses.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                            {crmStatus === CRMStatus.PTP && subStatus === SubStatus.PROMISE_TO_PAY && (
                                <div className="flex items-center gap-2">
                                    <input type="number" aria-label="Promised amount" value={promisedAmount} onChange={e => setPromisedAmount(e.target.value)} placeholder="Promised amount" required className={`${FIELD} w-40 font-mono`} />
                                    <input type="date" aria-label="Promised date" value={promisedDate} onChange={e => setPromisedDate(e.target.value)} required className={FIELD} />
                                </div>
                            )}
                            <div className="flex flex-wrap gap-1.5">
                                {(smartRemarkTags[crmStatus] || defaultRemarkTags).map(tag => (
                                    <button key={tag} type="button" onClick={() => setNotes(prev => prev ? `${prev}. ${tag}` : tag)}
                                        className={`rounded-md border px-2 py-1 text-[12px] ${notes.includes(tag) ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary'}`}>
                                        {tag}
                                    </button>
                                ))}
                            </div>
                            <div className="flex items-start gap-2">
                                <textarea aria-label="Remark" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Remark" rows={2} className={`${FIELD} flex-1 resize-y`} />
                                <HeaderButton primary type="submit">Save</HeaderButton>
                            </div>
                        </form>
                    </div>

                    <div className="px-6 py-4">
                        <div className="mb-2 flex items-center justify-between">
                            <h2 className="text-[13px] font-semibold text-text-primary">Recent activity</h2>
                            {history.length > 5 && (
                                <button type="button" onClick={() => setActiveTab('actionHistory')} className="text-[12px] font-medium text-text-secondary hover:text-text-primary hover:underline">
                                    View all {history.length}
                                </button>
                            )}
                        </div>
                        <div className="max-h-56 divide-y divide-[var(--color-border)] overflow-y-auto pr-1">
                            {history.length > 0 ? history.slice(0, 6).map((h, i) => {
                                const officer = users.find(u => u.id === h.officerId);
                                return (
                                    <div key={h.id || i} className="py-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[12px] font-medium text-text-primary">{officer?.name?.split(' ')[0] || 'Unknown'}</span>
                                            <span className={PILL}>{h.type}</span>
                                            <span className="ml-auto shrink-0 font-mono text-[11px] text-text-tertiary">{new Date(h.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span>
                                        </div>
                                        {h.notes && <p className="mt-0.5 truncate text-[12px] leading-snug text-text-secondary">{h.notes}</p>}
                                        {h.amountPaid != null && h.amountPaid > 0 && (
                                            <p className="mt-0.5 text-[12px] text-[var(--color-success)]">Paid <span className="font-mono">{formatCurrency(h.amountPaid, caseData.loan.currency)}</span></p>
                                        )}
                                        {h.promisedAmount != null && h.promisedAmount > 0 && (
                                            <p className="mt-0.5 text-[12px] text-text-secondary">Promised <span className="font-mono text-text-primary">{formatCurrency(h.promisedAmount, caseData.loan.currency)}</span></p>
                                        )}
                                    </div>
                                );
                            }) : (
                                <p className="py-6 text-center text-[12px] text-text-tertiary">No activity yet.</p>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <div className="border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-6 pt-2">
                <TabBar<CaseTab> tabs={tabs} active={activeTab} onChange={setActiveTab} label="Case sections" />
            </div>

            {activeTab === 'caseDetails' && (
                <div className="bg-[var(--color-bg-secondary)]">
                    <div className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-2.5">
                        <h2 className="text-[13px] font-semibold text-text-primary">Case record</h2>
                        <div className="flex items-center gap-2">
                            {isEditing ? (
                                <>
                                    <button type="button" onClick={() => { setIsEditing(false); setEditedDebtor({ ...caseData.debtor }); setEditedLoan({ ...caseData.loan }); }} className={QUIET_BTN}>Cancel</button>
                                    <HeaderButton primary onClick={handleSaveDetails} className="!h-8 !text-[12px]">Save changes</HeaderButton>
                                </>
                            ) : (
                                <button type="button" onClick={() => setIsEditing(true)} className={QUIET_BTN}>
                                    {ICONS.edit('w-3.5 h-3.5')} Edit
                                </button>
                            )}
                        </div>
                    </div>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Case information" />
                        <div className={SECTION_GRID}>
                            <InfoPair label="Case subject" value={caseData.debtor.name} className="sm:col-span-2" />
                            <InfoPair label="Account number" value={<span className="font-mono">{caseData.loan.accountNumber || '—'}</span>} />
                            <InfoPair label="Status" value={<span className={PILL}>{caseData.crmStatus}</span>} />
                            <InfoPair label="Assigned officer" value={caseData.officer?.name || 'Unassigned'} />
                            <InfoPair label="Status code" value={caseData.statusCode} />
                            <InfoPair label="Case type" value={caseData.workStatus} />
                            <InfoPair label="Creation date" value={formatDate(caseData.creationDate)} />
                            <InfoPair label="Cyber flag" value={caseData.cyber} />
                        </div>
                    </section>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Credit information" />
                        <div className={SECTION_GRID}>
                            <InfoPair label="Total outstanding" value={<span className="font-mono">{formatCurrency(caseData.loan.currentBalance, caseData.loan.currency)}</span>} />
                            <InfoPair label="Original amount" value={<span className="font-mono">{formatCurrency(caseData.loan.originalAmount, caseData.loan.currency)}</span>} />
                            <InfoPair label="Currency" value={caseData.loan.currency} />
                            <InfoPair label="Last payment date (LPD)" value={formatDate(caseData.loan.lpd)} />
                            <InfoPair label="Write-off date (WOD)" value={formatDate(caseData.loan.wod)} />
                            <InfoPair label="Bucket" value={caseData.loan.bucket} />
                            <InfoPair label="CIF number" value={caseData.loan.cif} />
                            <InfoPair label="ICA number" value={(caseData.loan as any).ica} />
                        </div>
                    </section>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Additional information" />
                        <div className={SECTION_GRID}>
                            <InfoPair label="Bank name" value={caseData.loan.bank} />
                            <InfoPair label="Product" value={caseData.loan.product} />
                            <InfoPair label="Sub product" value={caseData.loan.subProduct} />
                            <InfoPair label="Bank coordinator" value={(caseData.loan as any).bankCoordinator} />
                            <InfoPair label="Tracing status" value={caseData.tracingStatus} />
                            <InfoPair label="Sub status" value={caseData.subStatus} />
                            <InfoPair label="Contact status" value={caseData.contactStatus} />
                            <InfoPair label="Work status" value={caseData.workStatus} />
                            {(caseData.loan as any).bankMetadata && Object.entries((caseData.loan as any).bankMetadata as Record<string, string>).map(([k, v]) => (
                                <InfoPair key={k} label={k} value={v} />
                            ))}
                        </div>
                    </section>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Contact details" />
                        <div className="px-6 py-4">
                            {isEditing ? (
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                    <div>
                                        <p className="mb-1.5 text-[12px] text-text-tertiary">Phone numbers</p>
                                        <div className="space-y-1.5">
                                            {(editedDebtor.phones || []).map((phone, index) => (
                                                <div key={index} className="flex items-center gap-2">
                                                    <input type="tel" aria-label={`Phone ${index + 1}`} value={phone} onChange={(e) => handleDetailListChange('phones', index, e.target.value)} className={`${FIELD} block w-full font-mono`} />
                                                    <button type="button" aria-label="Remove phone number" onClick={() => handleRemoveDetailListItem('phones', index)} disabled={(editedDebtor.phones || []).length <= 1} className="p-1 text-[var(--color-danger)] disabled:opacity-40">{ICONS.trash('w-3.5 h-3.5')}</button>
                                                </div>
                                            ))}
                                            <button type="button" onClick={() => handleAddDetailListItem('phones')} className={LINK_BTN}>{ICONS.plus('w-3 h-3')} Add phone</button>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-1.5 text-[12px] text-text-tertiary">Email addresses</p>
                                        <div className="space-y-1.5">
                                            {(editedDebtor.emails || []).map((email, index) => (
                                                <div key={index} className="flex items-center gap-2">
                                                    <input type="email" aria-label={`Email ${index + 1}`} value={email} onChange={(e) => handleDetailListChange('emails', index, e.target.value)} className={`${FIELD} block w-full`} />
                                                    <button type="button" aria-label="Remove email" onClick={() => handleRemoveDetailListItem('emails', index)} disabled={(editedDebtor.emails || []).length <= 1} className="p-1 text-[var(--color-danger)] disabled:opacity-40">{ICONS.trash('w-3.5 h-3.5')}</button>
                                                </div>
                                            ))}
                                            <button type="button" onClick={() => handleAddDetailListItem('emails')} className={LINK_BTN}>{ICONS.plus('w-3 h-3')} Add email</button>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                                    {(caseData.debtor.phones || []).filter(Boolean).map((phone, i) => (
                                        <div key={i}>
                                            <p className="text-[12px] text-text-tertiary">Mobile {i + 1}</p>
                                            <button type="button" onClick={() => copyToClipboard(phone, showToast)} title={`Copy ${phone}`}
                                                className="mt-0.5 font-mono text-[13.5px] text-text-primary hover:underline">
                                                {phone}
                                            </button>
                                        </div>
                                    ))}
                                    {(caseData.debtor.emails || []).filter(Boolean).map((email, i) => (
                                        <div key={i}>
                                            <p className="text-[12px] text-text-tertiary">Email {i + 1}</p>
                                            <p className="mt-0.5 break-all text-[13.5px] text-text-primary">{email}</p>
                                        </div>
                                    ))}
                                    {(caseData.debtor.phones || []).length === 0 && (caseData.debtor.emails || []).length === 0 && (
                                        <p className="col-span-3 text-[12px] text-text-tertiary">No contact details on file.</p>
                                    )}
                                </div>
                            )}
                        </div>
                    </section>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Personal information" />
                        <div className={SECTION_GRID}>
                            <EditableInfoPair label="Full name" value={editedDebtor.name} isEditing={isEditing} name="name" onChange={(v) => handleDetailChange('name', v)} className="sm:col-span-2"/>
                            <EditableInfoPair label="Date of birth" value={editedDebtor.dob} isEditing={isEditing} name="dob" onChange={(v) => handleDetailChange('dob', v)} type="date"/>
                            <EditableInfoPair label="Passport no." value={editedDebtor.passport} isEditing={isEditing} name="passport" onChange={(v) => handleDetailChange('passport', v)} />
                            <EditableInfoPair label="CNIC / ID" value={editedDebtor.cnic} isEditing={isEditing} name="cnic" onChange={(v) => handleDetailChange('cnic', v)} />
                            <EditableInfoPair label="Emirates ID" value={editedDebtor.eid} isEditing={isEditing} name="eid" onChange={(v) => handleDetailChange('eid', v)} />
                            <EditableInfoPair label="Address" value={editedDebtor.address} isEditing={isEditing} name="address" onChange={(v) => handleDetailChange('address', v)} className="col-span-2 sm:col-span-4"/>
                        </div>
                    </section>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Tracing notes" action={
                            <button type="button" onClick={() => setShowTracingModal(true)} className={LINK_BTN}>
                                {ICONS.plus('w-3.5 h-3.5')} Add note
                            </button>
                        } />
                        <div className="px-6 py-3">
                            {tracingHistory.length > 0 ? (
                                <div className="divide-y divide-[var(--color-border)]">
                                    {[...tracingHistory].reverse().slice(0, 5).map((item, idx) => {
                                        const officer = users.find(u => u.id === item.officerId);
                                        return (
                                            <div key={idx} className="flex items-start gap-3 py-2 text-[13px]">
                                                <span className="w-20 shrink-0 font-mono text-[12px] text-text-tertiary">{new Date(item.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })}</span>
                                                <span className="flex-1 text-text-primary">{item.note}</span>
                                                <span className="shrink-0 text-[12px] text-text-tertiary">{officer?.name?.split(' ')[0]}</span>
                                            </div>
                                        );
                                    })}
                                    {tracingHistory.length > 5 && (
                                        <button type="button" onClick={() => setShowTracingModal(true)} className={`${LINK_BTN} pt-2`}>View all {tracingHistory.length}</button>
                                    )}
                                </div>
                            ) : (
                                <p className="py-1 text-[12px] text-text-tertiary">No tracing records.</p>
                            )}
                        </div>
                    </section>

                    <section className="border-b border-[var(--color-border)]">
                        <SectionHead title="Assignment" />
                        <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-6 py-4 sm:grid-cols-3">
                            <InfoPair label="Assigned to" value={caseData.officer?.name || 'Unassigned'} />
                            <InfoPair label="Bank coordinator" value={(caseData.loan as any).bankCoordinator} />
                            <InfoPair label="Case ID (short)" value={<span className="font-mono">{caseData.id?.slice(-8)?.toUpperCase()}</span>} />
                        </div>
                    </section>
                </div>
            )}

            {activeTab === 'actionHistory' && (
                <div className="p-4">
                    {history.map(item => <TimelineItem key={item.id} item={item} users={users} currency={caseData.loan.currency} />)}
                    {history.length === 0 && <p className={EMPTY_TEXT}>No activities logged yet.</p>}
                </div>
            )}
            {activeTab === 'auditLog' && (
                <div className="divide-y divide-[var(--color-border)] px-4">
                    {auditLog.map(item => <AuditLogItem key={item.id} item={item} users={users} />)}
                    {auditLog.length === 0 && <p className={EMPTY_TEXT}>No audit records found.</p>}
                </div>
            )}
            {activeTab === 'relatedCases' && (
                <div className="p-4">
                    {relatedCases.length > 0 ? (
                        <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                            {relatedCases.map(c => (
                                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                                    <div>
                                        <p className="text-[13.5px] font-medium text-text-primary">{c.loan.bank} · {c.loan.product}</p>
                                        <p className="text-[12px] text-text-secondary">Account <span className="font-mono">{c.loan.accountNumber}</span> · Assigned to {c.officer.name}</p>
                                    </div>
                                    <p className="font-mono text-[13.5px] text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</p>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className={EMPTY_TEXT}>No other cases found for this debtor.</p>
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

            {showTracingModal && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4" onClick={() => setShowTracingModal(false)}>
                    <div role="dialog" aria-modal="true" aria-labelledby="tracing-title"
                        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-floating" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
                            <h3 id="tracing-title" className="text-[15px] font-semibold text-text-primary">Tracing notes: {caseData.debtor.name}</h3>
                            <button type="button" onClick={() => setShowTracingModal(false)} aria-label="Close tracing" className="p-1 text-text-tertiary hover:text-text-primary">
                                {ICONS.close('w-4 h-4')}
                            </button>
                        </div>
                        <div className="flex-1 space-y-4 overflow-y-auto p-5">
                            <div>
                                <label htmlFor="new-tracing-note" className="text-[12px] text-text-tertiary">New tracing note</label>
                                <textarea
                                    id="new-tracing-note"
                                    value={newTracingNote}
                                    onChange={(e) => setNewTracingNote(e.target.value)}
                                    placeholder="What was found, where, and how it was verified"
                                    rows={3}
                                    className={`${FIELD} mt-1.5 block w-full`}
                                />
                                <HeaderButton primary onClick={handleAddTracingNote} disabled={!newTracingNote.trim()} className="mt-2 w-full justify-center">
                                    Add to tracing log
                                </HeaderButton>
                            </div>
                            <div className="border-t border-[var(--color-border)] pt-3">
                                <p className="mb-1 text-[12px] text-text-tertiary">
                                    Tracing history (<span className="font-mono">{tracingHistory.length}</span>)
                                </p>
                                <div className="divide-y divide-[var(--color-border)]">
                                    {[...tracingHistory].reverse().map((item, idx) => {
                                        const officer = users.find(u => u.id === item.officerId);
                                        return (
                                            <div key={idx} className="py-2.5">
                                                <div className="mb-0.5 flex items-center justify-between">
                                                    <span className="text-[12px] font-medium text-text-primary">{officer?.name || 'Unknown'}</span>
                                                    <span className="font-mono text-[11px] text-text-tertiary">{new Date(item.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                                </div>
                                                <p className="text-[13px] leading-relaxed text-text-secondary">{item.note}</p>
                                            </div>
                                        );
                                    })}
                                    {tracingHistory.length === 0 && <p className={EMPTY_TEXT}>No tracing records yet.</p>}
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
