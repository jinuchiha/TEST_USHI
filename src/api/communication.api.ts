import { apiClient } from './client';

export type MessageChannel = 'sms' | 'whatsapp';
export type MessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'undelivered' | 'received' | 'blocked';

/** One stored SMS/WhatsApp message (GET /api/communication/messages). */
export interface CaseMessage {
  id: string;
  caseId: string;
  debtorId: string | null;
  direction: 'outbound' | 'inbound';
  channel: MessageChannel;
  toNumber: string;
  fromNumber: string | null;
  body: string;
  status: MessageStatus;
  providerMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  templateId: string | null;
  sentBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  type: string;
}

export interface SendMessageInput {
  caseId: string;
  channel: MessageChannel;
  to: string;
  message?: string;
  templateId?: string;
  variables?: Record<string, string>;
}

export interface BulkSendInput {
  channel: MessageChannel;
  caseIds: string[];
  templateId?: string;
  message?: string;
}

export interface BulkSendResult {
  caseId: string;
  status: 'sent' | 'blocked' | 'failed';
  reason?: string;
  messageId?: string;
}

/** Bulk sends run one case after another server-side (up to 200 cases), so allow far longer than the 30s default. */
const BULK_TIMEOUT_MS = 15 * 60_000;

export const communicationApi = {
  getTemplates(): Promise<{ data: MessageTemplate[] }> {
    return apiClient.get('/api/communication/templates');
  },
  renderTemplate(templateId: string, variables: Record<string, string>): Promise<{ data: { subject: string; body: string } }> {
    return apiClient.post('/api/communication/render-template', { templateId, variables });
  },
  sendEmail(body: { to: string; subject: string; body: string; caseId: string }): Promise<{ data: any }> {
    return apiClient.post('/api/communication/send/email', body);
  },
  /** Compliance-guarded SMS/WhatsApp. Blocks reject with ApiError 403/422, provider failures 502, not configured 503. */
  send(body: SendMessageInput): Promise<{ data: CaseMessage }> {
    return apiClient.post('/api/communication/send', body);
  },
  sendBulk(body: BulkSendInput): Promise<{ data: BulkSendResult[] }> {
    return apiClient.post('/api/communication/send/bulk', body, { timeoutMs: BULK_TIMEOUT_MS });
  },
  getMessages(caseId: string): Promise<{ data: CaseMessage[] }> {
    return apiClient.get('/api/communication/messages', { caseId });
  },
  logCall(body: { phoneNumber: string; caseId: string; duration?: number; outcome?: string }): Promise<{ message: string }> {
    return apiClient.post('/api/communication/log-call', body);
  },
  generateFormalNote(body: {
    shortNote: string;
    debtorName: string;
    crmStatus: string;
    balance: number;
    currency: string;
  }): Promise<{ data: { formalNote: string } }> {
    return apiClient.post('/api/communication/ai/formal-note', body);
  },
  suggestStrategy(body: any): Promise<{ data: any }> {
    return apiClient.post('/api/communication/ai/contact-strategy', body);
  },
};
