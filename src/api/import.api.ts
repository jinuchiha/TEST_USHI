import { apiClient } from './client';

export type ColumnMapping = Record<string, string>;

export interface ImportPreview {
  headers: string[];
  rowCount: number;
  mapping: ColumnMapping;
  sampleRows: Record<string, string>[];
  unmappedFields: string[];
  missingRequired: string[];
  fields: string[];
  requiredFields: string[];
}

export interface BalanceChange {
  accountNumber: string;
  bank: string | null;
  name: string;
  crmBalance: number;
  sheetBalance: number;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: string[];
  mapping: ColumnMapping;
  byOfficer?: { officerId: string; officerName: string; count: number }[];
  balanceChanges: BalanceChange[];
  balanceChangeCount: number;
}

export interface SheetSource {
  id: string;
  name: string;
  url: string;
  assignedOfficerId: string | null;
  mapping: ColumnMapping | null;
  autoSync: boolean;
  intervalMinutes: number;
  lastSyncAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
  lastResult: {
    rowCount: number;
    imported: number;
    skipped: number;
    balanceChanges: number;
    unchanged?: boolean;
  } | null;
  createdAt: string;
}

export interface SheetSyncOutcome {
  source: SheetSource;
  /** null when the sheet was byte-identical to the last sync. */
  result: ImportResult | null;
}

export type SheetSourceInput = Partial<Pick<SheetSource, 'name' | 'url' | 'assignedOfficerId' | 'mapping' | 'autoSync' | 'intervalMinutes'>>;

const SHEET_TIMEOUT_MS = 180_000;

export const importApi = {
  preview(file: File): Promise<{ data: ImportPreview }> {
    const fd = new FormData();
    fd.append('file', file);
    return apiClient.post('/api/cases/import/preview', fd);
  },
  importCases(file: File, assignedOfficerId?: string, mapping?: ColumnMapping): Promise<{ data: ImportResult }> {
    const fd = new FormData();
    fd.append('file', file);
    if (assignedOfficerId) fd.append('assignedOfficerId', assignedOfficerId);
    if (mapping) fd.append('mapping', JSON.stringify(mapping));
    return apiClient.post('/api/cases/import', fd);
  },
};

export const sheetSourcesApi = {
  list(): Promise<{ data: SheetSource[] }> {
    return apiClient.get('/api/sheet-sources');
  },
  preview(url: string, mapping?: ColumnMapping | null): Promise<{ data: ImportPreview }> {
    return apiClient.post('/api/sheet-sources/preview', { url, mapping }, { timeoutMs: SHEET_TIMEOUT_MS });
  },
  create(input: SheetSourceInput): Promise<{ data: SheetSource }> {
    return apiClient.post('/api/sheet-sources', input);
  },
  update(id: string, input: SheetSourceInput): Promise<{ data: SheetSource }> {
    return apiClient.patch(`/api/sheet-sources/${id}`, input);
  },
  remove(id: string): Promise<{ data: { ok: true } }> {
    return apiClient.delete(`/api/sheet-sources/${id}`);
  },
  sync(id: string): Promise<{ data: SheetSyncOutcome }> {
    return apiClient.post(`/api/sheet-sources/${id}/sync`, {}, { timeoutMs: SHEET_TIMEOUT_MS });
  },
};
