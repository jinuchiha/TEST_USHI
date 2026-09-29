import { apiClient } from './client';

export type ComplianceOutcome = 'success' | 'failed' | 'blocked' | 'denied';

export interface ComplianceEvent {
  id: string;
  /** bigint on the server: arrives as a string. */
  seq: string;
  occurredAt: string;
  actorId: string | null;
  actorRole: string | null;
  actorName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  caseId: string | null;
  outcome: ComplianceOutcome;
  ip: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
  prevHash: string;
  hash: string;
}

export interface ComplianceFilters {
  actorId?: string;
  caseId?: string;
  action?: string;
  outcome?: ComplianceOutcome | '';
  /** ISO timestamps */
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface CompliancePage {
  data: ComplianceEvent[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  brokenAtSeq?: number;
  reason?: string;
}

export interface ChainHead {
  seq: number;
  hash: string;
  occurredAt: string | null;
}

type Params = Record<string, string | number | undefined>;
const toParams = (f: ComplianceFilters = {}): Params => ({ ...f, outcome: f.outcome || undefined });

export const complianceApi = {
  events(filters?: ComplianceFilters): Promise<CompliancePage> {
    return apiClient.get('/api/compliance/events', toParams(filters));
  },

  /** Optional anchor: a {seq, hash} copied off-system earlier — detects deletion of the newest events. */
  verify(anchor?: { seq: number; hash: string }): Promise<{ data: ChainVerification }> {
    return apiClient.get('/api/compliance/verify', anchor ? { anchorSeq: anchor.seq, anchorHash: anchor.hash } : undefined);
  },

  head(): Promise<{ data: ChainHead }> {
    return apiClient.get('/api/compliance/head');
  },

  /** CSV of the filtered trail, fetched with the Bearer token and returned as a Blob (never a tokenised URL). */
  exportCsv(filters?: ComplianceFilters): Promise<{ blob: Blob; filename: string | null }> {
    const { page: _page, limit: _limit, ...rest } = filters ?? {};
    return apiClient.download('/api/compliance/export', toParams(rest));
  },
};
