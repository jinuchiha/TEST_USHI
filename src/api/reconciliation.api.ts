import { apiClient } from './client';

export type LineStatus = 'unmatched' | 'auto_matched' | 'suggested' | 'confirmed' | 'ignored';

export interface LineCandidate {
  actionId: string;
  caseId: string;
  score: number;
  reasons: string[];
  amount: number;
  debtorName: string | null;
  accountNumber: string | null;
  loggedAt: string;
  officerId: string | null;
}

export interface StatementLine {
  id: string;
  statementId: string;
  lineNo: number;
  txnDate: string | null;
  amount: number;
  currency: string | null;
  reference: string;
  accountRef: string | null;
  matchStatus: LineStatus;
  matchedActionId: string | null;
  matchScore: number | null;
  matchReason: string | null;
  candidates: LineCandidate[] | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

export interface StatementSummary {
  lines: number;
  autoMatched: number;
  suggested: number;
  unmatched: number;
  confirmed: number;
  ignored: number;
  totalAmount: number;
  autoMatchedAmount: number;
  suggestedAmount: number;
  unmatchedAmount: number;
  confirmedAmount: number;
  matchedAmount: number;
}

export interface BankStatement {
  id: string;
  fileName: string;
  uploadedBy: string;
  uploadedByName: string | null;
  lineCount: number;
  skippedRows: number;
  creditTotal: number;
  periodFrom: string | null;
  periodTo: string | null;
  mapping: Record<string, string>;
  createdAt: string;
}

export interface MissingPayment {
  actionId: string;
  caseId: string;
  amount: number;
  loggedAt: string;
  attributionDate: string | null;
  officerId: string | null;
  accountNumber: string | null;
  debtorName: string | null;
  currency: string | null;
  /** The line this payment is only a suggestion on, if any. */
  suggestedOnLine: number | null;
}

export interface StatementDetail {
  statement: BankStatement;
  summary: StatementSummary;
  lines: StatementLine[];
  missingPayments: MissingPayment[];
  missingAmount: number;
}

export interface ConfirmAutoResult {
  confirmed: number;
  confirmedAmount: number;
  failed: { lineId: string; lineNo: number; error: string }[];
  detail: StatementDetail;
}

const UPLOAD_TIMEOUT_MS = 180_000;

export const reconciliationApi = {
  upload(file: File, mapping?: Record<string, string>): Promise<{ data: StatementDetail }> {
    const fd = new FormData();
    fd.append('file', file);
    if (mapping && Object.keys(mapping).length) fd.append('mapping', JSON.stringify(mapping));
    return apiClient.post('/api/reconciliation/statements', fd, { timeoutMs: UPLOAD_TIMEOUT_MS });
  },
  list(): Promise<{ data: (BankStatement & { summary: StatementSummary })[] }> {
    return apiClient.get('/api/reconciliation/statements');
  },
  get(id: string): Promise<{ data: StatementDetail }> {
    return apiClient.get(`/api/reconciliation/statements/${id}`);
  },
  confirmLine(lineId: string, actionId: string): Promise<{ data: { line: StatementLine; loanBalance: number | null; alreadyConfirmed: boolean } }> {
    return apiClient.post(`/api/reconciliation/lines/${lineId}/confirm`, { actionId });
  },
  ignoreLine(lineId: string): Promise<{ data: StatementLine }> {
    return apiClient.post(`/api/reconciliation/lines/${lineId}/ignore`, {});
  },
  confirmAutoMatched(statementId: string): Promise<{ data: ConfirmAutoResult }> {
    return apiClient.post(`/api/reconciliation/statements/${statementId}/confirm-auto`, {}, { timeoutMs: UPLOAD_TIMEOUT_MS });
  },
};
