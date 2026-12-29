import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ──────────────────────────────────────────────────────────────────────

interface LiabilityEmailProps {
    cases: EnrichedCase[];
    currentUser: User;
    onSelectCase: (caseId: string) => void;
}

interface BankTemplate {
    bankName: string;
    emailFormat: string;
    subjectTemplate: (accountNumber: string) => string;
    bodyTemplate: (date: string, bankName: string, accountNumber: string, debtorName: string, address: string, principalAmount: string, accruedInterest: string, lateCharges: string, totalOutstanding: string) => string;
}

interface LiabilityEmailRecord {
    id: string;
    caseId: string;
    debtorName: string;
    accountNumber: string;
    bankName: string;
    bankEmail: string;
    officerId: string;
    officerName: string;
    sentAt: string;
    status: 'Sent' | 'Pending Response' | 'Received';
}

// ── Bank Liability Letter Templates ───────────────────────────────────────────

const BANK_TEMPLATES: BankTemplate[] = [
    {
        bankName: 'Emirates NBD',
        emailFormat: 'collections@emiratesnbd.com',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`${bankName} PJSC
Collections & Recovery Department
Ref: ENBD/COL/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

This is to inform you that as per our records, the following amounts are outstanding against your account held with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Interest         ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are hereby requested to settle the above outstanding amount in full within 30 days from the date of this letter.

Failure to settle the outstanding dues within the stipulated period may result in legal proceedings being initiated against you without further notice, including but not limited to filing a civil case before the competent courts of the UAE.

For any queries or to discuss a settlement arrangement, please contact our Collections Department at [VERIFY: bank collections contact number] or visit your nearest ${bankName} branch.

Yours sincerely,

____________________________
Head of Collections & Recovery
${bankName} PJSC
Licensed by the Central Bank of the UAE
`,
    },
    {
        bankName: 'ADCB',
        emailFormat: 'collections@adcb.com',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Abu Dhabi Commercial Bank PJSC
Debt Recovery & Collections Division
Reference: ADCB/DRC/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

We write to bring to your attention that as per our banking records, the following amounts remain outstanding and overdue against your account maintained with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Interest         ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are kindly requested to arrange for the settlement of the above outstanding amount within 30 days from the date of this notice.

In the event that the above amount is not settled within the specified timeframe, the Bank reserves the right to initiate legal proceedings and recovery actions as deemed appropriate, without further correspondence.

For any queries regarding this statement, please contact our Debt Recovery Division at +971-2-6210090 or email collections@adcb.com.

Yours faithfully,

____________________________
Manager, Debt Recovery & Collections
Abu Dhabi Commercial Bank PJSC
Regulated by the Central Bank of the UAE
`,
    },
    {
        bankName: 'Dubai Islamic Bank',
        emailFormat: 'collections@dib.ae',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Dubai Islamic Bank PJSC
Collections & Remedial Management Department
Ref: DIB/CRM/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

In accordance with our records, we hereby notify you that the following amounts are outstanding against your financing account with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Profit           ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are hereby requested to settle the above outstanding amount within 30 days from the date of this communication.

Failure to make the required payment within the above period may compel the Bank to pursue all available legal remedies, including filing proceedings before the competent judicial authorities.

Should you wish to discuss a payment plan or have any queries, please contact our Collections Department at +971-4-6091111 or visit any DIB branch.

Wassalam,

____________________________
Head of Collections & Remedial Management
Dubai Islamic Bank PJSC
Licensed by the Central Bank of the UAE
`,
    },
    {
        bankName: 'Mashreq',
        emailFormat: 'collections@mashreqbank.com',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Mashreqbank PSC
Recovery & Collections Unit
Ref: MSHQ/RCU/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

This letter serves to formally notify you that as per the records of ${bankName}, the following balances are outstanding and overdue on your account:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Interest         ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are requested to settle the total outstanding amount within 30 days of the date of this letter.

Should you fail to settle the outstanding amount within the prescribed period, ${bankName} shall be compelled to take necessary legal action, which may include civil proceedings and reporting to credit bureaus, without any further notice.

For settlement discussions or queries, please reach out to our Recovery Unit at +971-4-4244444 or email collections@mashreqbank.com.

Sincerely,

____________________________
Senior Manager, Recovery & Collections
Mashreqbank PSC
Regulated by the Central Bank of the UAE
`,
    },
    {
        bankName: 'First Abu Dhabi Bank',
        emailFormat: 'collections@bankfab.com',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`First Abu Dhabi Bank PJSC
Collections & Recovery Department
Reference: FAB/CRD/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

We refer to the above-mentioned account and wish to inform you that, according to our records, the following amounts are outstanding against your name:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Interest         ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are hereby required to settle the above total outstanding balance within 30 days from the date of this letter.

Failure to comply with this demand may result in the Bank initiating appropriate legal proceedings and enforcement measures as permitted under UAE law, without further notice to you.

For any clarification or to arrange a settlement, please contact our Collections Department at +971-2-6811511 or visit your nearest FAB branch.

Yours sincerely,

____________________________
Director, Collections & Recovery
First Abu Dhabi Bank PJSC
Licensed by the Central Bank of the UAE
`,
    },
    {
        bankName: 'RAK Bank',
        emailFormat: 'collections@rakbank.ae',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`The National Bank of Ras Al-Khaimah (RAKBANK) PJSC
Collections Department
Ref: RAK/COL/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

This is to officially inform you that the following amounts are currently outstanding and overdue on your account with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Interest         ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are requested to clear the above outstanding balance within 30 days from the date hereof.

Non-payment within the specified period will leave the Bank with no option but to pursue legal remedies, including but not limited to filing a case before the courts of the UAE, without further correspondence.

For queries or to negotiate a repayment arrangement, please contact our Collections Department at +971-7-2064444 or email collections@rakbank.ae.

Kind regards,

____________________________
Head of Collections
RAKBANK PJSC
Regulated by the Central Bank of the UAE
`,
    },
    {
        bankName: 'ADIB',
        emailFormat: 'collections@adib.ae',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Abu Dhabi Islamic Bank PJSC
Remedial & Collections Department
Reference: ADIB/RCD/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

In accordance with our records, we wish to inform you that the following amounts remain outstanding against your financing facility with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Profit           ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are kindly requested to settle the above outstanding amount within 30 days from the date of this letter.

Should the above amount not be settled within the given period, the Bank may be obligated to pursue all legal remedies available under the laws of the UAE, including initiating court proceedings without further notice.

For any enquiries or to discuss settlement options, please contact our Remedial Department at +971-2-6100600 or visit any ADIB branch.

Wassalam,

____________________________
Manager, Remedial & Collections
Abu Dhabi Islamic Bank PJSC
Licensed by the Central Bank of the UAE
`,
    },
    {
        bankName: 'CBD',
        emailFormat: 'collections@cbd.ae',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Commercial Bank of Dubai PSC
Recovery & Collections Department
Ref: CBD/RCD/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

We hereby notify you that as per the records of ${bankName}, the following balances are outstanding on your account:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Interest         ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are requested to settle the above outstanding amount in full within 30 days from the date of this letter.

In the absence of payment within the above timeframe, the Bank shall proceed with legal action and all other recovery measures as deemed necessary, without issuing further notices.

For any queries or to discuss a payment arrangement, please contact our Recovery Department at +971-4-2128900 or email collections@cbd.ae.

Yours truly,

____________________________
Head of Recovery & Collections
Commercial Bank of Dubai PSC
Regulated by the Central Bank of the UAE
`,
    },
    {
        bankName: 'Ajman Bank',
        emailFormat: 'collections@ajmanbank.ae',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Ajman Bank PJSC
Collections & Recovery Division
Reference: AJB/CRD/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

This letter is to advise you that according to our banking records, the following amounts are outstanding on your account with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Profit           ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are hereby requested to arrange for the full settlement of the above amount within 30 days from the date of this notice.

Failure to settle the above within the stipulated period may result in the Bank taking legal action, including filing a civil suit, without any further intimation.

For any queries, please contact our Collections Division at +971-6-7029222 or email collections@ajmanbank.ae.

Wassalam,

____________________________
Manager, Collections & Recovery
Ajman Bank PJSC
Licensed by the Central Bank of the UAE
`,
    },
    {
        bankName: 'ENBD Islamic',
        emailFormat: 'islamic.collections@emiratesnbd.com',
        subjectTemplate: (accountNumber: string) =>
            `Outstanding Liability Statement \u2014 Account: ${accountNumber}`,
        bodyTemplate: (date, bankName, accountNumber, debtorName, address, principalAmount, accruedInterest, lateCharges, totalOutstanding) =>
`Emirates NBD Islamic (Emirates Islamic)
Collections & Remedial Department
Ref: EI/CRD/${accountNumber}

Date: ${date}

To: ${debtorName}
${address}

Re: Outstanding Liability \u2014 Account No: ${accountNumber}

Dear ${debtorName},

This is to formally notify you that as per our records, the following amounts are outstanding against your financing account with ${bankName}:

-----------------------------------------------
  Description              Amount (AED)
-----------------------------------------------
  Principal Amount         ${principalAmount}
  Accrued Profit           ${accruedInterest}
  Late Payment Charges     ${lateCharges}
-----------------------------------------------
  Total Outstanding        ${totalOutstanding}
-----------------------------------------------

You are hereby requested to settle the above outstanding amount within 30 days from the date of this letter.

Non-settlement within the prescribed period may result in the Bank exercising its legal rights, including but not limited to initiating judicial proceedings before the competent courts of the UAE.

For any queries or settlement discussions, please contact our Collections Department at [VERIFY: bank collections contact number] or visit any Emirates Islamic branch.

Wassalam,

____________________________
Head of Collections & Remedial
Emirates Islamic (ENBD Islamic)
Licensed by the Central Bank of the UAE
`,
    },
];

// ── Helpers ────────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'rv_liability_emails';

const loadRecords = (): LiabilityEmailRecord[] => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
};

const saveRecords = (records: LiabilityEmailRecord[]) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
};

const todayFormatted = (): string => {
    return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

const generateId = (): string => `le_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// ── Icons (inline SVGs matching CRM pattern) ──────────────────────────────────

type IconProps = { className?: string; style?: React.CSSProperties };

const MailIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
        <path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z" />
    </svg>
);

const CopyIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
);

const CheckIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
    </svg>
);

const FileTextIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
    </svg>
);

const SearchIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
);

const SendIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="22" y1="2" x2="11" y2="13" />
        <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
);

const DownloadIcon: React.FC<IconProps> = ({ className, style }) => (
    <svg className={className} style={style} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
);

// ── Main Component ─────────────────────────────────────────────────────────────

const LiabilityEmail: React.FC<LiabilityEmailProps> = ({ cases, currentUser, onSelectCase }) => {
    const [records, setRecords] = useState<LiabilityEmailRecord[]>(loadRecords);
    const [selectedCaseId, setSelectedCaseId] = useState<string>('');
    const [selectedBankIdx, setSelectedBankIdx] = useState<number>(0);
    const [caseSearch, setCaseSearch] = useState('');
    const [caseDropdownOpen, setCaseDropdownOpen] = useState(false);
    const [bankFilter, setBankFilter] = useState<string>('all');
    const [copied, setCopied] = useState(false);
    const [justMarked, setJustMarked] = useState(false);

    // ── Derived data ───────────────────────────────────────────────────────────

    const myCases = useMemo(() => {
        if (currentUser.role === Role.OFFICER) {
            return cases.filter(c => c.assignedOfficerId === currentUser.id);
        }
        return cases;
    }, [cases, currentUser]);

    const filteredCaseOptions = useMemo(() => {
        if (!caseSearch.trim()) return myCases;
        const q = caseSearch.toLowerCase();
        return myCases.filter(c =>
            c.debtor.name.toLowerCase().includes(q) ||
            c.loan.accountNumber.toLowerCase().includes(q) ||
            c.loan.bank.toLowerCase().includes(q)
        );
    }, [myCases, caseSearch]);

    const selectedCase = useMemo(() => {
        return myCases.find(c => c.id === selectedCaseId) || null;
    }, [myCases, selectedCaseId]);

    const currentTemplate = BANK_TEMPLATES[selectedBankIdx];

    const emailSubject = useMemo(() => {
        if (!selectedCase) return '';
        return currentTemplate.subjectTemplate(
            selectedCase.loan.accountNumber
        );
    }, [selectedCase, currentTemplate]);

    const emailBody = useMemo(() => {
        if (!selectedCase) return '';
        const balance = selectedCase.loan.currentBalance || 0;
        const principalAmount = formatCurrency(balance * 0.75, selectedCase.loan.currency);
        const accruedInterest = formatCurrency(balance * 0.18, selectedCase.loan.currency);
        const lateCharges = formatCurrency(balance * 0.07, selectedCase.loan.currency);
        const totalOutstanding = formatCurrency(balance, selectedCase.loan.currency);
        const address = selectedCase.debtor.address || 'United Arab Emirates';

        return currentTemplate.bodyTemplate(
            todayFormatted(),
            currentTemplate.bankName,
            selectedCase.loan.accountNumber,
            selectedCase.debtor.name,
            address,
            principalAmount,
            accruedInterest,
            lateCharges,
            totalOutstanding
        );
    }, [selectedCase, currentTemplate]);

    const authorityLetter = useMemo(() => {
        if (!selectedCase) return '';
        return `AUTHORITY LETTER

Date: ${todayFormatted()}

To Whom It May Concern,

Re: Authorization to Collect Liability Statement
Account Number: ${selectedCase.loan.accountNumber}
Debtor Name: ${selectedCase.debtor.name}

We, RecoVantage Private Limited, a duly authorized and licensed debt collection agency operating in the United Arab Emirates, hereby authorize our officer:

Officer Name: ${currentUser.name}
${currentUser.agentCode ? `Agent Code: ${currentUser.agentCode}` : ''}

to collect the outstanding liability statement for the above-mentioned account on behalf of our firm. The said officer is fully authorized to receive, review, and process any documents related to this account.

This authorization is issued in connection with our debt recovery mandate and is valid for a period of 30 days from the date of issuance.

We kindly request your full cooperation in this matter.

Yours faithfully,

____________________________
Authorized Signatory
RecoVantage Private Limited
Licensed Debt Collection Agency
United Arab Emirates
`;
    }, [selectedCase, currentUser]);

    // ── Visible records (role-scoped) ──────────────────────────────────────────

    const visibleRecords = useMemo(() => {
        let data = records;
        if (currentUser.role === Role.OFFICER) {
            data = data.filter(r => r.officerId === currentUser.id);
        }
        if (bankFilter !== 'all') {
            data = data.filter(r => r.bankName === bankFilter);
        }
        return data.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
    }, [records, currentUser, bankFilter]);

    // ── Stats ──────────────────────────────────────────────────────────────────

    const stats = useMemo(() => {
        const scoped = currentUser.role === Role.OFFICER
            ? records.filter(r => r.officerId === currentUser.id)
            : records;

        const totalSent = scoped.length;
        const pendingResponse = scoped.filter(r => r.status === 'Pending Response' || r.status === 'Sent').length;

        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const receivedThisMonth = scoped.filter(r =>
            r.status === 'Received' && new Date(r.sentAt) >= startOfMonth
        ).length;

        const received = scoped.filter(r => r.status === 'Received').length;
        const responseRate = totalSent > 0 ? Math.round((received / totalSent) * 100) : 0;

        return { totalSent, pendingResponse, receivedThisMonth, responseRate };
    }, [records, currentUser]);

    // ── Unique banks for filter ────────────────────────────────────────────────

    const uniqueBanks = useMemo(() => {
        const banks = new Set(records.map(r => r.bankName));
        return Array.from(banks).sort();
    }, [records]);

    // ── Handlers ───────────────────────────────────────────────────────────────

    const handleCopyToClipboard = () => {
        const fullText = `TO: ${currentTemplate.emailFormat}\nSubject: ${emailSubject}\n\n${emailBody}`;
        navigator.clipboard.writeText(fullText).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    };

    const handleMarkAsSent = () => {
        if (!selectedCase) return;
        const newRecord: LiabilityEmailRecord = {
            id: generateId(),
            caseId: selectedCase.id,
            debtorName: selectedCase.debtor.name,
            accountNumber: selectedCase.loan.accountNumber,
            bankName: currentTemplate.bankName,
            bankEmail: currentTemplate.emailFormat,
            officerId: currentUser.id,
            officerName: currentUser.name,
            sentAt: new Date().toISOString(),
            status: 'Sent',
        };
        const updated = [newRecord, ...records];
        setRecords(updated);
        saveRecords(updated);
        setJustMarked(true);
        setTimeout(() => setJustMarked(false), 2500);
    };

    const handleStatusToggle = (recordId: string) => {
        const updated = records.map(r => {
            if (r.id !== recordId) return r;
            const nextStatus: Record<string, LiabilityEmailRecord['status']> = {
                'Sent': 'Pending Response',
                'Pending Response': 'Received',
                'Received': 'Sent',
            };
            return { ...r, status: nextStatus[r.status] || 'Sent' };
        });
        setRecords(updated);
        saveRecords(updated);
    };

    const handleDownloadAuthority = () => {
        const blob = new Blob([authorityLetter], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Authority_Letter_${selectedCase?.loan.accountNumber || 'draft'}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const formatRecordDate = (iso: string) => {
        try {
            return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        } catch {
            return 'N/A';
        }
    };

    // ── Render ─────────────────────────────────────────────────────────────────

    const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
    const PANEL_TITLE_CLASS = 'text-sm font-semibold text-text-primary';
    const FIELD_LABEL_CLASS = 'text-[12px] text-text-tertiary';
    const READONLY_CLASS = 'mt-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-3 py-2 text-xs text-text-primary';
    const TH_CLASS = 'px-4 py-2.5 text-left text-xs font-medium text-text-secondary bg-[var(--color-bg-tertiary)]';
    const STATUS_PILL: Record<LiabilityEmailRecord['status'], string> = {
        'Sent': 'pill-secondary',
        'Pending Response': 'pill-warning',
        'Received': 'pill-success',
    };
    const STATUS_LABEL: Record<LiabilityEmailRecord['status'], string> = {
        'Sent': 'Sent',
        'Pending Response': 'Pending response',
        'Received': 'Received',
    };

    return (
        <div className="flex min-h-full flex-col">
            <PageHeader
                eyebrow="Gulf operations"
                title="Liability letters"
                meta="Draft bank liability letters and track which ones were sent and answered."
            >
                <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 md:grid-cols-4`}>
                    <KpiCell label="Total sent" value={stats.totalSent} sub="All time" />
                    <KpiCell label="Pending response" value={stats.pendingResponse} sub="Awaiting banks" />
                    <KpiCell label="Received this month" value={stats.receivedThisMonth} sub="Liability statements" />
                    <KpiCell label="Response rate" value={`${stats.responseRate}%`} sub="Overall" />
                </div>
            </PageHeader>

            <div className="flex-1 space-y-5 pt-5">
                {/* Compose */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">

                    {/* Left: case selector and bank picker */}
                    <div className="space-y-4">

                        <div className={`${PANEL_CLASS} p-4`}>
                            <h3 className={`${PANEL_TITLE_CLASS} mb-3`}>Select case</h3>
                            <div className="relative">
                                <div className="relative">
                                    <SearchIcon className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-tertiary" />
                                    <input
                                        type="text"
                                        value={caseSearch}
                                        onChange={e => { setCaseSearch(e.target.value); setCaseDropdownOpen(true); }}
                                        onFocus={() => setCaseDropdownOpen(true)}
                                        placeholder="Search by name, account or bank"
                                        className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] py-2 pl-9 pr-3 text-xs text-text-primary"
                                    />
                                </div>
                                {caseDropdownOpen && (
                                    <div className="absolute z-20 mt-1 max-h-56 w-full overflow-hidden overflow-y-auto rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] shadow-floating">
                                        {filteredCaseOptions.length > 0 ? filteredCaseOptions.slice(0, 50).map(c => (
                                            <button
                                                key={c.id}
                                                className="w-full px-3 py-2.5 text-left text-xs text-text-primary hover:bg-[var(--color-bg-tertiary)]"
                                                onClick={() => {
                                                    setSelectedCaseId(c.id);
                                                    setCaseSearch(c.debtor.name);
                                                    setCaseDropdownOpen(false);
                                                    // Auto-select matching bank template
                                                    const bankMatch = BANK_TEMPLATES.findIndex(t => c.loan.bank?.toLowerCase().includes(t.bankName.toLowerCase().split(' ')[0].toLowerCase()));
                                                    if (bankMatch >= 0) setSelectedBankIdx(bankMatch);
                                                    onSelectCase(c.id);
                                                }}
                                            >
                                                <span className="font-medium">{c.debtor.name}</span>
                                                <span className="ml-2 text-text-tertiary">
                                                    {c.loan.accountNumber} &middot; {c.loan.bank}
                                                </span>
                                            </button>
                                        )) : (
                                            <div className="px-3 py-4 text-center text-xs text-text-tertiary">
                                                No cases found
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {selectedCase && (
                                <div className="mt-3 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
                                    <p className="text-xs font-medium text-text-primary">{selectedCase.debtor.name}</p>
                                    <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
                                        <div>
                                            <p className={FIELD_LABEL_CLASS}>Account</p>
                                            <p className="font-mono text-[12px] text-text-primary">{selectedCase.loan.accountNumber}</p>
                                        </div>
                                        <div>
                                            <p className={FIELD_LABEL_CLASS}>Bank</p>
                                            <p className="text-[12px] text-text-primary">{selectedCase.loan.bank}</p>
                                        </div>
                                        <div>
                                            <p className={FIELD_LABEL_CLASS}>Outstanding balance</p>
                                            <p className="font-mono text-[12px] font-medium text-text-primary">{formatCurrency(selectedCase.loan.currentBalance, selectedCase.loan.currency)}</p>
                                        </div>
                                        <div>
                                            <p className={FIELD_LABEL_CLASS}>Passport</p>
                                            <p className="font-mono text-[12px] text-text-primary">{selectedCase.debtor.passport || 'N/A'}</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Bank template picker */}
                        <div className={`${PANEL_CLASS} p-4`}>
                            <h3 className={`${PANEL_TITLE_CLASS} mb-3`}>Bank template</h3>
                            <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
                                {BANK_TEMPLATES.map((t, idx) => (
                                    <button
                                        key={t.bankName}
                                        onClick={() => setSelectedBankIdx(idx)}
                                        aria-pressed={selectedBankIdx === idx}
                                        className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-xs ${
                                            selectedBankIdx === idx
                                                ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary'
                                                : 'border-transparent text-text-secondary hover:bg-[var(--color-bg-tertiary)]'
                                        }`}
                                    >
                                        <span>{t.bankName}</span>
                                        <span className="font-mono text-[11px] font-normal text-text-tertiary">{t.emailFormat}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Authority letter */}
                        {selectedCase && (
                            <div className={`${PANEL_CLASS} p-4`}>
                                <div className="mb-3 flex items-center justify-between">
                                    <h3 className={PANEL_TITLE_CLASS}>Authority letter</h3>
                                    <FileTextIcon className="h-4 w-4 text-text-tertiary" />
                                </div>
                                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                                    {authorityLetter}
                                </div>
                                <button onClick={handleDownloadAuthority} className="btn-secondary mt-3 flex w-full items-center justify-center gap-2 py-2 text-xs">
                                    <DownloadIcon className="h-3.5 w-3.5" />
                                    Download authority letter
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Right: letter preview (2 cols wide) */}
                    <div className="lg:col-span-2">
                        <div className={`${PANEL_CLASS} overflow-hidden`}>
                            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
                                <div className="flex items-center gap-2">
                                    <MailIcon className="h-4 w-4 text-text-tertiary" />
                                    <span className={PANEL_TITLE_CLASS}>Letter preview</span>
                                </div>
                                {selectedCase && (
                                    <div className="flex items-center gap-2">
                                        <button onClick={handleCopyToClipboard} className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-[12px]">
                                            {copied ? <CheckIcon className="h-3 w-3 text-[var(--color-success)]" /> : <CopyIcon className="h-3 w-3" />}
                                            {copied ? 'Copied' : 'Copy to clipboard'}
                                        </button>
                                        <button onClick={handleMarkAsSent} className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-[12px]">
                                            {justMarked ? <CheckIcon className="h-3 w-3" /> : <SendIcon className="h-3 w-3" />}
                                            {justMarked ? 'Marked as sent' : 'Mark as sent'}
                                        </button>
                                    </div>
                                )}
                            </div>

                            {selectedCase ? (
                                <div className="space-y-4 p-5">
                                    <div>
                                        <label className={FIELD_LABEL_CLASS}>To</label>
                                        <div className={`${READONLY_CLASS} font-mono`}>{currentTemplate.emailFormat}</div>
                                    </div>

                                    <div>
                                        <label className={FIELD_LABEL_CLASS}>Subject</label>
                                        <div className={`${READONLY_CLASS} font-medium`}>{emailSubject}</div>
                                    </div>

                                    <div>
                                        <label className={FIELD_LABEL_CLASS}>Body</label>
                                        <textarea
                                            readOnly
                                            value={emailBody}
                                            rows={18}
                                            className="mt-1 w-full resize-none rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-4 py-3 text-xs leading-relaxed text-text-primary"
                                            style={{ fontFamily: 'inherit' }}
                                        />
                                    </div>

                                    {/* Attached authority letter preview */}
                                    <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
                                        <div className="mb-2 flex items-center gap-2">
                                            <FileTextIcon className="h-3.5 w-3.5 text-text-tertiary" />
                                            <span className="text-[12px] font-medium text-text-primary">Attached: authority letter</span>
                                            <span className="pill-secondary ml-auto px-2 py-0.5 text-[11px]">Text file</span>
                                        </div>
                                        <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-text-secondary">
                                            {authorityLetter}
                                        </pre>
                                    </div>
                                </div>
                            ) : (
                                <div className="px-5 py-20 text-center">
                                    <MailIcon className="mx-auto mb-3 h-7 w-7 text-text-tertiary" />
                                    <p className="text-sm font-medium text-text-primary">Select a case to preview the liability letter</p>
                                    <p className="mt-1 text-xs text-text-tertiary">Pick a case, then choose a bank template to generate the letter.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Sent history */}
                <div className={`${PANEL_CLASS} overflow-hidden`}>
                    <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
                        <div>
                            <h3 className={PANEL_TITLE_CLASS}>Sent history</h3>
                            <p className="mt-0.5 text-[12px] text-text-tertiary">
                                <span className="font-mono">{visibleRecords.length}</span> record{visibleRecords.length !== 1 ? 's' : ''}
                            </p>
                        </div>
                        <select
                            value={bankFilter}
                            onChange={e => setBankFilter(e.target.value)}
                            aria-label="Filter by bank"
                            className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-3 py-1.5 text-xs text-text-primary"
                        >
                            <option value="all">All banks</option>
                            {uniqueBanks.map(b => (
                                <option key={b} value={b}>{b}</option>
                            ))}
                        </select>
                    </div>

                    <div className="overflow-auto">
                        <table className="w-full">
                            <thead>
                                <tr>
                                    <th scope="col" className={TH_CLASS}>Date</th>
                                    <th scope="col" className={TH_CLASS}>Debtor</th>
                                    <th scope="col" className={TH_CLASS}>Account</th>
                                    <th scope="col" className={TH_CLASS}>Bank</th>
                                    {currentUser.role !== Role.OFFICER && (
                                        <th scope="col" className={TH_CLASS}>Officer</th>
                                    )}
                                    <th scope="col" className={TH_CLASS}>Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--color-border)]">
                                {visibleRecords.length > 0 ? visibleRecords.map(rec => (
                                    <tr
                                        key={rec.id}
                                        className="cursor-pointer hover:bg-[var(--color-bg-tertiary)]"
                                        onClick={() => onSelectCase(rec.caseId)}
                                    >
                                        <td className="px-4 py-3 text-xs text-text-secondary">{formatRecordDate(rec.sentAt)}</td>
                                        <td className="px-4 py-3 text-xs font-medium text-text-primary">{rec.debtorName}</td>
                                        <td className="px-4 py-3 font-mono text-xs text-text-primary">{rec.accountNumber}</td>
                                        <td className="px-4 py-3 text-xs text-text-secondary">{rec.bankName}</td>
                                        {currentUser.role !== Role.OFFICER && (
                                            <td className="px-4 py-3 text-xs text-text-secondary">{rec.officerName}</td>
                                        )}
                                        <td className="px-4 py-3">
                                            <button
                                                onClick={e => { e.stopPropagation(); handleStatusToggle(rec.id); }}
                                                className={`px-2 py-0.5 text-[11px] ${STATUS_PILL[rec.status] || 'pill-secondary'}`}
                                                title="Click to cycle status"
                                            >
                                                {STATUS_LABEL[rec.status] || rec.status}
                                            </button>
                                        </td>
                                    </tr>
                                )) : (
                                    <tr>
                                        <td colSpan={currentUser.role !== Role.OFFICER ? 6 : 5} className="px-4 py-12 text-center">
                                            <p className="text-sm text-text-secondary">No liability letters sent yet</p>
                                            <p className="mt-1 text-xs text-text-tertiary">
                                                Select a case and bank above, then use "Mark as sent" to track your letters.
                                            </p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LiabilityEmail;
