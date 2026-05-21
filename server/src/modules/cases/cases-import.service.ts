import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { Case } from './entities/case.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Loan } from '../loans/entities/loan.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Action } from '../actions/entities/action.entity';
import { User } from '../users/entities/user.entity';

/**
 * Bulk Import Service with AI-powered field mapping
 *
 * Accepts CSV data, auto-detects column mapping, creates debtors + loans + cases.
 */

export interface CsvRow {
  [key: string]: string;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: string[];
  mapping: Record<string, string>;
  byOfficer?: { officerId: string; officerName: string; count: number }[];
}

// Known column name variations → our field names (case-insensitive match)
const FIELD_ALIASES: Record<string, string[]> = {
  name: ['name', 'case name', 'debtor name', 'customer name', 'borrower', 'full name', 'debtor'],
  accountNumber: ['account', 'account no', 'account number', 'acct no', 'acc no', 'loan no', 'ref no', 'reference'],
  originalAmount: ['original amount', 'loan amount', 'principal', 'original os', 'sanctioned amount', 'disbursed amount'],
  currentBalance: ['o/s', 'os', 'remaining os', 'outstanding', 'current balance', 'balance', 'os amount', 'outstanding balance'],
  product: ['product', 'product type', 'loan type', 'facility'],
  subProduct: ['sub product', 'sub-product', 'subproduct', 'category'],
  bank: ['bank', 'bank name', 'lender', 'institution', 'fi name'],
  bucket: ['bucket / recovery', 'bucket', 'bucketrecovery', 'bucket recovery', 'dpd bucket', 'aging'],
  phone: ['number', 'phone', 'mobile', 'contact number', 'phone number', 'mobile no', 'tel', 'cell'],
  email: ['email', 'email address', 'e-mail'],
  eid: ['eid', 'emirates id', 'emirates id number'],
  cnic: ['cnic', 'id card', 'national id'],
  passport: ['passport', 'passport no', 'passport number'],
  currency: ['currency', 'ccy', 'curr'],
  statusCode: ['status code', 'case status code', 'case status'],
  contactStatus: ['contact / non contact', 'contact status'],
  workStatus: ['work / non work', 'work status'],
  crmStatus: ['crm status', 'status'],
  subStatus: ['sub status', 'substatus'],
  tracingStatus: ['tracing status', 'tracing'],
  cyber: ['cyber', 'cyber flag', 'fraud'],
  cif: ['cif', 'customer cif'],
  ica: ['ica', 'ica no', 'ica number', 'ica code'],
  bankCoordinator: ['bank cord', 'bank coordinator', 'bank coord', 'cord', 'coordinator'],
  lpd: ['lpd', 'last payment date'],
  dob: ['dob', 'date of birth', 'birthday'],
  wod: ['wod', 'write off date', 'writeoff'],
  address: ['address', 'street', 'location'],
  date: ['date', 'creation date', 'case date', 'received date'],
  officer: ['nc', 'officer', 'agent', 'assigned to', 'assigned officer', 'agent code', 'collector', 'rm', 'representative'],
};

// Extra bank-specific columns we'll preserve as JSONB metadata (not lost)
const BANK_META_HEADERS = ['bce', 'tle', 'next iws', 'ko', 'sd', 'uea', 'call status', 'nc'];

@Injectable()
export class CasesImportService {
  constructor(
    @InjectRepository(Case) private casesRepo: Repository<Case>,
    @InjectRepository(Debtor) private debtorsRepo: Repository<Debtor>,
    @InjectRepository(Loan) private loansRepo: Repository<Loan>,
    @InjectRepository(AuditLog) private auditRepo: Repository<AuditLog>,
    @InjectRepository(Action) private actionsRepo: Repository<Action>,
    @InjectRepository(User) private usersRepo: Repository<User>,
  ) {}

  /** Build officer lookup map: code → user.id, name → user.id (case-insensitive) */
  private async buildOfficerMap(): Promise<Map<string, string>> {
    const officers = await this.usersRepo.createQueryBuilder('u')
      .where('u.role IN (:...roles)', { roles: ['Officer', 'Manager'] })
      .getMany();
    const map = new Map<string, string>();
    for (const o of officers) {
      if (o.agentCode) map.set(o.agentCode.toLowerCase().trim(), o.id);
      if (o.name) map.set(o.name.toLowerCase().trim(), o.id);
      if (o.email) map.set(o.email.toLowerCase().trim(), o.id);
      // First name only (e.g. "Aleena Khan" → also matches "aleena")
      const firstName = (o.name || '').split(' ')[0].toLowerCase().trim();
      if (firstName) map.set(firstName, o.id);
    }
    return map;
  }

  /**
   * Auto-detect column mapping from CSV headers
   */
  detectFieldMapping(headers: string[]): Record<string, string> {
    const mapping: Record<string, string> = {};
    const normalizedHeaders = headers.map(h => h.toLowerCase().trim());

    for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
      for (const alias of aliases) {
        const idx = normalizedHeaders.findIndex(h => h === alias || h.includes(alias));
        if (idx !== -1) {
          mapping[field] = headers[idx];
          break;
        }
      }
    }

    return mapping;
  }

  /**
   * Import cases from parsed CSV rows — bulk insert version (4 DB calls total)
   */
  async importCases(
    rows: CsvRow[],
    mapping: Record<string, string>,
    assignedOfficerId: string,
    userId: string,
  ): Promise<ImportResult> {
    const result: ImportResult = { imported: 0, skipped: 0, errors: [], mapping };

    // Pre-fetch existing accounts + CNICs for dedup (2 calls)
    const existingAccounts = new Set(
      (await this.loansRepo.createQueryBuilder('l').select(['l.accountNumber', 'l.bank']).getMany())
        .map(l => `${(l.accountNumber || '').toLowerCase().trim()}|${(l.bank || '').toLowerCase().trim()}`)
    );
    const existingCnics = new Set(
      (await this.debtorsRepo.createQueryBuilder('d').select('d.cnic').getMany())
        .map(d => (d.cnic || '').replace(/\D/g, ''))
        .filter(c => c.length >= 10)
    );

    const officerMap = await this.buildOfficerMap();
    const perOfficerCounts = new Map<string, number>();
    const fileSeenKeys = new Set<string>();
    const fileSeenCnics = new Set<string>();

    const cleanDate = (s: string): string | null => {
      if (!s) return null;
      const d = new Date(s.replace(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/, (_m, a, b, c) => {
        const yr = c.length === 2 ? '20' + c : c;
        if (parseInt(a) > 12) return `${yr}-${b.padStart(2, '0')}-${a.padStart(2, '0')}`;
        return `${yr}-${a.padStart(2, '0')}-${b.padStart(2, '0')}`;
      }));
      return isNaN(d.getTime()) ? null : d.toISOString().split('T')[0];
    };

    // Phase 1: validate + build insert batches (pure JS, zero DB calls)
    const debtorBatch: object[] = [];
    const loanBatch: object[] = [];
    const caseBatch: object[] = [];
    const actionBatch: object[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = row[mapping.name];
      const accountNumber = row[mapping.accountNumber];

      if (!name || !accountNumber) {
        result.errors.push(`Row ${i + 1}: Missing name or account number`);
        result.skipped++;
        continue;
      }

      const accBank = `${accountNumber.toLowerCase().trim()}|${(row[mapping.bank] || '').toLowerCase().trim()}`;
      const cnicClean = (row[mapping.cnic] || '').replace(/\D/g, '');

      if (existingAccounts.has(accBank)) {
        result.errors.push(`Row ${i + 1}: ${name} — Account ${accountNumber} already in DB`);
        result.skipped++;
        continue;
      }
      if (cnicClean.length >= 10 && existingCnics.has(cnicClean)) {
        result.errors.push(`Row ${i + 1}: ${name} — CNIC already exists`);
        result.skipped++;
        continue;
      }
      if (fileSeenKeys.has(accBank)) {
        result.errors.push(`Row ${i + 1}: ${name} — duplicate within file`);
        result.skipped++;
        continue;
      }
      if (cnicClean.length >= 10 && fileSeenCnics.has(cnicClean)) {
        result.errors.push(`Row ${i + 1}: ${name} — CNIC duplicated within file`);
        result.skipped++;
        continue;
      }
      fileSeenKeys.add(accBank);
      if (cnicClean.length >= 10) fileSeenCnics.add(cnicClean);

      const debtorId = uuidv4();
      const loanId = uuidv4();
      const caseId = uuidv4();

      const phoneRaw = row[mapping.phone] || '';
      const phones = phoneRaw ? phoneRaw.split(/[,;]/).map(p => p.trim()).filter(Boolean) : [];
      const emailRaw = row[mapping.email] || '';
      const emails = emailRaw ? emailRaw.split(/[,;]/).map(p => p.trim()).filter(Boolean) : [];

      const bankMeta: Record<string, string> = {};
      for (const csvCol of Object.keys(row)) {
        const lower = csvCol.toLowerCase().trim();
        if (BANK_META_HEADERS.some(h => lower === h || lower.includes(h)) && row[csvCol]) {
          bankMeta[csvCol] = row[csvCol];
        }
      }

      // Resolve officer: CSV code → UUID, fallback to default assignee, then importer
      let rowOfficerId: string = userId;
      if (assignedOfficerId && /^[0-9a-f-]{36}$/i.test(assignedOfficerId)) {
        rowOfficerId = assignedOfficerId;
      }
      if (mapping.officer && row[mapping.officer]) {
        const found = officerMap.get(row[mapping.officer].toLowerCase().trim());
        if (found) rowOfficerId = found;
      }
      perOfficerCounts.set(rowOfficerId, (perOfficerCounts.get(rowOfficerId) || 0) + 1);

      const contactRaw = (row[mapping.contactStatus] || '').trim().toLowerCase();
      const workRaw = (row[mapping.workStatus] || '').trim().toLowerCase();

      debtorBatch.push({
        id: debtorId,
        name,
        phones,
        emails,
        address: row[mapping.address] || null,
        eid: row[mapping.eid] || null,
        cnic: row[mapping.cnic] || null,
        passport: row[mapping.passport] || null,
        dob: cleanDate(row[mapping.dob]),
        tracingHistory: [],
      });

      loanBatch.push({
        id: loanId,
        debtorId,
        accountNumber,
        originalAmount: parseFloat((row[mapping.originalAmount] || '0').replace(/[,\s]/g, '')) || 0,
        currentBalance: parseFloat((row[mapping.currentBalance] || '0').replace(/[,\s]/g, '')) || 0,
        product: row[mapping.product] || null,
        subProduct: row[mapping.subProduct] || null,
        bank: row[mapping.bank] || null,
        bucket: row[mapping.bucket] || null,
        currency: (row[mapping.currency] as any) || 'AED',
        cif: row[mapping.cif] || null,
        ica: row[mapping.ica] || null,
        bankCoordinator: row[mapping.bankCoordinator] || null,
        bankMetadata: Object.keys(bankMeta).length > 0 ? bankMeta : null,
        lpd: cleanDate(row[mapping.lpd]),
        wod: cleanDate(row[mapping.wod]),
      });

      caseBatch.push({
        id: caseId,
        debtorId,
        loanId,
        assignedOfficerId: rowOfficerId,
        crmStatus: (row[mapping.crmStatus] || 'CB').trim() || 'CB',
        subStatus: (row[mapping.subStatus] || '').trim(),
        contactStatus: contactRaw.includes('non') ? 'Non Contact' : 'Contact',
        workStatus: workRaw.includes('non') ? 'Non Work' : 'Work',
        statusCode: row[mapping.statusCode] || 'NEW',
        tracingStatus: row[mapping.tracingStatus] || null,
        cyber: (row[mapping.cyber] || '').toLowerCase().startsWith('y') ? 'Yes' : 'No',
        creationDate: cleanDate(row[mapping.date]) || new Date().toISOString().split('T')[0],
      });

      actionBatch.push({
        id: uuidv4(),
        caseId,
        type: 'Case Created',
        officerId: rowOfficerId,
        notes: 'Imported from CSV',
      });

      result.imported++;
    }

    // Phase 2: bulk insert — 4 DB calls total regardless of file size
    if (debtorBatch.length > 0) {
      const CHUNK = 200;
      for (let i = 0; i < debtorBatch.length; i += CHUNK) {
        await this.debtorsRepo.createQueryBuilder()
          .insert().into(Debtor).values(debtorBatch.slice(i, i + CHUNK))
          .orIgnore().execute();
        await this.loansRepo.createQueryBuilder()
          .insert().into(Loan).values(loanBatch.slice(i, i + CHUNK))
          .orIgnore().execute();
        await this.casesRepo.createQueryBuilder()
          .insert().into(Case).values(caseBatch.slice(i, i + CHUNK))
          .orIgnore().execute();
        await this.actionsRepo.createQueryBuilder()
          .insert().into(Action).values(actionBatch.slice(i, i + CHUNK))
          .orIgnore().execute();
      }
    }

    // Per-officer breakdown
    if (perOfficerCounts.size > 0) {
      const officerIds = Array.from(perOfficerCounts.keys()).filter(id => id !== 'unassigned');
      const officers = officerIds.length > 0
        ? await this.usersRepo.createQueryBuilder('u').where('u.id IN (:...ids)', { ids: officerIds }).getMany()
        : [];
      const officerNameMap = new Map(officers.map(o => [o.id, o.name]));
      result.byOfficer = Array.from(perOfficerCounts.entries()).map(([id, count]) => ({
        officerId: id,
        officerName: id === 'unassigned' ? 'Unassigned' : (officerNameMap.get(id) || 'Unknown'),
        count,
      })).sort((a, b) => b.count - a.count);
    }

    await this.auditRepo.save(
      this.auditRepo.create({
        userId,
        caseId: null,
        details: `Bulk import: ${result.imported} cases imported, ${result.skipped} skipped`,
      }),
    );

    return result;
  }

  /**
   * Parse CSV string into rows
   */
  parseCsv(csvContent: string): { headers: string[]; rows: CsvRow[] } {
    const lines = csvContent.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) throw new BadRequestException('CSV must have header + at least 1 row');

    const headers = this.parseCsvLine(lines[0]);
    const rows: CsvRow[] = [];

    for (let i = 1; i < lines.length; i++) {
      const values = this.parseCsvLine(lines[i]);
      const row: CsvRow = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx] || '';
      });
      rows.push(row);
    }

    return { headers, rows };
  }

  private parseCsvLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (const char of line) {
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim());
    return result;
  }
}
