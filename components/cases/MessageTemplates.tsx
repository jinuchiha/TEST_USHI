import React, { useMemo } from 'react';
import { EnrichedCase, User } from '../../types';
import CaseMessages from '../communication/CaseMessages';

interface MessageTemplatesProps {
  caseData: EnrichedCase;
  currentUser: User;
}

/**
 * Case messaging panel. SMS and WhatsApp go through the server (Twilio) with compliance guards and a
 * stored history; nothing is marked "sent" locally. Email has no provider configured yet.
 */
const MessageTemplates: React.FC<MessageTemplatesProps> = ({ caseData, currentUser }) => {
  const { debtor, loan } = caseData;

  const templateVariables = useMemo(() => ({
    debtorName: debtor.name,
    accountNumber: loan.accountNumber,
    balance: new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(loan.currentBalance),
    currency: loan.currency || 'AED',
    bank: loan.bank,
    officerName: caseData.officer?.name || currentUser.name,
  }), [debtor.name, loan.accountNumber, loan.currentBalance, loan.currency, loan.bank, caseData.officer?.name, currentUser.name]);

  return (
    <div className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary">Messages</h3>
        <span className="text-[10px] text-text-secondary">SMS · WhatsApp</span>
      </div>
      <CaseMessages
        caseId={caseData.id}
        debtorName={debtor.name}
        phones={debtor.phones || []}
        isDnc={Boolean(debtor.isDnc)}
        templateVariables={templateVariables}
      />
      <p className="mt-2 text-[10px] text-text-tertiary">Email to debtors is not available yet: no email provider is configured.</p>
    </div>
  );
};

export default MessageTemplates;
