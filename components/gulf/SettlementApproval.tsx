import React, { useState, useMemo } from 'react';
import { SettlementRequest, SETTLEMENT_AUTHORITY, EnrichedCase, User, Role } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { ICONS } from '../../constants';

interface SettlementApprovalProps {
    caseData: EnrichedCase;
    currentUser: User;
    onSubmitSettlement: (request: Omit<SettlementRequest, 'id' | 'status' | 'requestedAt'>) => void;
    pendingRequests?: SettlementRequest[];
    onApprove?: (requestId: string) => void;
    onReject?: (requestId: string, reason: string) => void;
}

const SettlementApproval: React.FC<SettlementApprovalProps> = ({ caseData, currentUser, onSubmitSettlement, pendingRequests = [], onApprove, onReject }) => {
    const [proposedAmount, setProposedAmount] = useState('');
    const [notes, setNotes] = useState('');
    const [rejectReason, setRejectReason] = useState('');
    const [rejectingId, setRejectingId] = useState<string | null>(null);

    const balance = caseData.loan.currentBalance;
    const currency = caseData.loan.currency;
    const maxDiscount = SETTLEMENT_AUTHORITY[currentUser.role] || 0;
    const minAcceptable = balance * (1 - maxDiscount / 100);

    const discountPercent = useMemo(() => {
        const amt = parseFloat(proposedAmount);
        if (isNaN(amt) || amt <= 0 || amt >= balance) return 0;
        return Math.round(((balance - amt) / balance) * 100);
    }, [proposedAmount, balance]);

    const needsApproval = discountPercent > maxDiscount;
    const canAutoApprove = discountPercent <= maxDiscount && discountPercent > 0;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const amt = parseFloat(proposedAmount);
        if (isNaN(amt) || amt <= 0) return;
        onSubmitSettlement({
            caseId: caseData.id,
            debtorName: caseData.debtor.name,
            accountNumber: caseData.loan.accountNumber,
            bank: caseData.loan.bank,
            originalBalance: balance,
            proposedAmount: amt,
            discountPercent,
            currency,
            requestedBy: currentUser.id,
            notes,
        });
        setProposedAmount('');
        setNotes('');
    };

    const hasProposal = !!proposedAmount && parseFloat(proposedAmount) > 0;
    const LABEL_CLASS = 'text-[12px] text-text-tertiary';

    return (
        <div className="space-y-4">
            {/* Settlement calculator */}
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
                <h3 className="text-sm font-semibold text-text-primary">Settlement calculator</h3>
                <div className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)]">
                    <div className="bg-[var(--color-bg-secondary)] px-3 py-2.5">
                        <p className={LABEL_CLASS}>Outstanding</p>
                        <p className="mt-0.5 truncate font-mono text-sm font-medium text-text-primary">{formatCurrency(balance, currency)}</p>
                    </div>
                    <div className="bg-[var(--color-bg-secondary)] px-3 py-2.5">
                        <p className={LABEL_CLASS}>Your authority</p>
                        <p className="mt-0.5 truncate font-mono text-sm font-medium text-text-primary">Up to {maxDiscount}% off</p>
                    </div>
                    <div className="bg-[var(--color-bg-secondary)] px-3 py-2.5">
                        <p className={LABEL_CLASS}>Minimum acceptable</p>
                        <p className="mt-0.5 truncate font-mono text-sm font-medium text-text-primary">{formatCurrency(minAcceptable, currency)}</p>
                    </div>
                </div>

                <form onSubmit={handleSubmit} className="mt-4 space-y-3">
                    <div>
                        <label className="text-xs font-medium text-text-secondary">Proposed settlement amount ({currency})</label>
                        <input
                            type="number"
                            value={proposedAmount}
                            onChange={e => setProposedAmount(e.target.value)}
                            placeholder={`Min: ${minAcceptable.toFixed(0)}`}
                            className="mt-1 w-full rounded-md px-3 py-2 font-mono text-sm"
                            min="1"
                            max={balance}
                            step="0.01"
                            required
                        />
                    </div>

                    {hasProposal && (
                        <div className={`rounded-md border px-3 py-2 text-xs ${
                            canAutoApprove ? 'border-transparent bg-[var(--color-success-light)] text-[var(--color-success)]' :
                            needsApproval ? 'border-transparent bg-[var(--color-warning-light)] text-[var(--color-warning)]' :
                            'border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-text-secondary'
                        }`}>
                            {canAutoApprove && <span>{discountPercent}% discount, within your authority. Approved on submit.</span>}
                            {needsApproval && <span>{discountPercent}% discount exceeds your {maxDiscount}% limit. Needs manager approval.</span>}
                            {discountPercent === 0 && <span>Full amount, no discount applied.</span>}
                        </div>
                    )}

                    <textarea
                        value={notes}
                        onChange={e => setNotes(e.target.value)}
                        placeholder="Settlement notes (reason for discount)"
                        rows={2}
                        className="w-full rounded-md px-3 py-2 text-xs"
                    />

                    <button
                        type="submit"
                        disabled={!proposedAmount || parseFloat(proposedAmount) <= 0}
                        className="btn-primary w-full py-2 text-xs"
                    >
                        {canAutoApprove ? 'Approve and create settlement' : needsApproval ? 'Submit for approval' : 'Create settlement offer'}
                    </button>
                </form>
            </div>

            {/* Pending approvals (manager/CEO only) */}
            {(currentUser.role === Role.MANAGER || currentUser.role === Role.CEO) && pendingRequests.length > 0 && (
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
                    <h3 className="text-sm font-semibold text-text-primary">
                        Pending settlement approvals <span className="font-mono text-text-tertiary">{pendingRequests.length}</span>
                    </h3>
                    <div className="mt-3 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
                        {pendingRequests.map(req => (
                            <div key={req.id} className="p-3">
                                <div className="flex items-start justify-between">
                                    <div>
                                        <p className="text-xs font-medium text-text-primary">{req.debtorName}</p>
                                        <p className="text-[11px] text-text-tertiary">{req.accountNumber} · {req.bank}</p>
                                    </div>
                                    <span className="font-mono text-xs text-text-primary">{req.discountPercent}% off</span>
                                </div>
                                <div className="mt-2 flex items-center justify-between">
                                    <div className="font-mono text-[11px] text-text-secondary">
                                        {formatCurrency(req.originalBalance, req.currency)} → <strong className="font-medium text-text-primary">{formatCurrency(req.proposedAmount, req.currency)}</strong>
                                    </div>
                                    {rejectingId === req.id ? (
                                        <div className="flex items-center gap-1">
                                            <input
                                                value={rejectReason}
                                                onChange={e => setRejectReason(e.target.value)}
                                                placeholder="Reason"
                                                className="w-32 rounded-md px-2 py-1 text-[11px]"
                                            />
                                            <button onClick={() => { onReject?.(req.id, rejectReason); setRejectingId(null); setRejectReason(''); }} className="rounded-md bg-[var(--color-danger-light)] px-2 py-1 text-[11px] font-medium text-[var(--color-danger)]">Confirm</button>
                                            <button onClick={() => setRejectingId(null)} className="btn-secondary px-2 py-1 text-[11px]">Cancel</button>
                                        </div>
                                    ) : (
                                        <div className="flex gap-1">
                                            <button onClick={() => onApprove?.(req.id)} className="btn-primary px-2.5 py-1 text-[11px]">Approve</button>
                                            <button onClick={() => setRejectingId(req.id)} className="rounded-md bg-[var(--color-danger-light)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-danger)]">Reject</button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export default SettlementApproval;
