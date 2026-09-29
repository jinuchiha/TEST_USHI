import { apiClient } from './client';

/** What the payment modal hands to App (files arrive as data URLs). */
export interface LogPaymentInput {
  amountPaid: number;
  paymentType: 'Full Payment' | 'Settlement' | 'Installment';
  confirmationMethod: 'Slip' | 'Bank Confirmation';
  notes?: string;
  attributionDate?: string;
  receipt?: { name: string; dataUrl: string };
  settlementLetter?: { name: string; dataUrl: string };
}

export interface VerifyPaymentResponse {
  data: {
    action: { id: string; caseId: string; amountPaid: number | string | null; paymentVerifiedByFinanceAt: string | null };
    /** loan.currentBalance after verification: the balance only moves when Finance verifies. */
    loanBalance: number;
    /** true when the payment had already been verified (balance not decremented again). */
    alreadyVerified: boolean;
  };
}

/** data:[mime];base64,xxx -> Blob, without fetch() (a CSP connect-src may not allow data: URLs). */
function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',', 2);
  const mime = head.match(/^data:([^;]+)/)?.[1] || 'application/octet-stream';
  const isBase64 = /;base64$/.test(head);
  const text = isBase64 ? atob(body) : decodeURIComponent(body);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function buildPaymentForm(data: LogPaymentInput): FormData {
  const fd = new FormData();
  fd.append('amountPaid', String(data.amountPaid));
  fd.append('paymentType', data.paymentType);
  fd.append('confirmationMethod', data.confirmationMethod);
  if (data.notes) fd.append('notes', data.notes);
  if (data.attributionDate) fd.append('attributionDate', data.attributionDate);
  if (data.receipt) fd.append('receipt', dataUrlToBlob(data.receipt.dataUrl), data.receipt.name);
  if (data.settlementLetter) fd.append('settlementLetter', dataUrlToBlob(data.settlementLetter.dataUrl), data.settlementLetter.name);
  return fd;
}

export const actionsApi = {
  getByCaseId(caseId: string): Promise<any> {
    return apiClient.get(`/api/cases/${caseId}/actions`);
  },

  create(caseId: string, data: {
    type: string;
    notes?: string;
    nextFollowUp?: string;
    promisedAmount?: number;
    promisedDate?: string;
  }): Promise<any> {
    return apiClient.post(`/api/cases/${caseId}/actions`, data);
  },

  logPayment(caseId: string, data: FormData): Promise<any> {
    return apiClient.post(`/api/cases/${caseId}/actions/payment`, data);
  },

  /** Log a payment from the modal's data. The loan balance is unchanged until Finance verifies it. */
  logPaymentFrom(caseId: string, data: LogPaymentInput): Promise<{ data: { id: string } }> {
    return apiClient.post(`/api/cases/${caseId}/actions/payment`, buildPaymentForm(data));
  },

  verifyPayment(actionId: string): Promise<VerifyPaymentResponse> {
    return apiClient.patch(`/api/actions/${actionId}/verify-payment`);
  },
};
