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
import { Currency } from '../../common/enums/currency.enum';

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
  /** Accounts already in the CRM whose O/S in the file differs (reported, never overwritten). */
  balanceChanges: BalanceChange[];
  balanceChangeCount: number;
}

export interface BalanceChange {
  accountNumber: string;
  bank: string | null;
  name: string;
  crmBalance: number;
  sheetBalance: number;
}

/** Fields an import cannot work without. */
export const REQUIRED_FIELDS = ['name', 'accountNumber', 'currentBalance'] as const;
export const REQUIRED_FIELD_LABELS: Record<string, string> = { name: 'Debtor name', accountNumber: 'Account no.', currentBalance: 'O/S balance' };

const KNOWN_CURRENCIES = new Set<string>(Object.values(Currency));
const MAX_BALANCE_CHANGES_LISTED = 200;

/** "AED 12,345.50" / "12 345" / "(1,200)" -> number; unparseable -> 0. */
export function parseAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const negative = /^\s*\(.*\)\s*$/.test(raw);
  // Take the first number, so a currency prefix's dot ("Dhs. 5,000", "Rs. 12,000") is not read as a decimal point.
  const match = raw.replace(/[,\s]/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const n = parseFloat(match[0]);
  return negative ? -Math.abs(n) : n;
}

const pad2 = (n: number | string) => String(n).padStart(2, '0');

/** A real calendar date: rejects 31/02 or 30/02, which Postgres refuses (and would fail a whole insert chunk). */
function isRealDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Two-digit years: up to this year's yy means 20yy, anything later is 19yy ("85" → 1985 for a DOB). */
function expandYear(yy: string): number {
  if (yy.length === 4) return +yy;
  const currentYY = new Date().getFullYear() % 100;
  return +yy <= currentYY ? 2000 + +yy : 1900 + +yy;
}

/**
 * Parse a sheet date to YYYY-MM-DD. Numeric d/m/y is read DAY first (UAE / Pakistan convention);
 * only when the second part cannot be a month (>12) is it read as US month-first.
 */
export function cleanDate(s: string | undefined): string | null {
  if (!s || !s.trim()) return null;
  const text = s.trim();

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const [, y, mo, d] = iso;
    return isRealDate(+y, +mo, +d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  const m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (m) {
    const [, a, b, c] = m;
    const year = expandYear(c);
    const [day, month] = +b > 12 ? [+b, +a] : [+a, +b];
    return isRealDate(year, month, day) ? `${year}-${pad2(month)}-${pad2(day)}` : null;
  }

  // Text dates ("12 Jan 2026"): JS parses them in local time, so format with local getters too —
  // mixing local parse with UTC formatting shifts the day on UTC+ servers (Dubai, Karachi).
  const d = new Date(text);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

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
  detectFieldMapping(headers: string[], overrides?: Record<string, string> | null): Record<string, string> {
    const mapping: Record<string, string> = {};
    const used = new Set<string>();
    const normalized = headers.map(h => h.toLowerCase().replace(/\s+/g, ' ').trim());

    // Admin overrides win, but only for headers the sheet still has.
    for (const [field, header] of Object.entries(overrides ?? {})) {
      if (FIELD_ALIASES[field] && headers.includes(header) && !used.has(header)) {
        mapping[field] = header;
        used.add(header);
      }
    }

    // Pass 1: exact header match, so "Sub Status" is never claimed by "status" nor "Bank Name" by "name".
    // Pass 2: whole-word containment ("Customer Full Name" -> name; "Cost" no longer matches "os").
    const passes: ((h: string, alias: string) => boolean)[] = [
      (h, alias) => h === alias,
      (h, alias) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(alias)}($|[^a-z0-9])`).test(h),
    ];
    for (const matches of passes) {
      for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
        if (mapping[field]) continue;
        for (const alias of aliases) {
          const idx = normalized.findIndex((h, i) => !used.has(headers[i]) && matches(h, alias));
          if (idx !== -1) {
            mapping[field] = headers[idx];
            used.add(headers[idx]);
            break;
          }
        }
      }
    }

    return mapping;
  }

  missingRequired(mapping: Record<string, string>): string[] {
    return REQUIRED_FIELDS.filter(f => !mapping[f]);
  }

  /** Everything the Import Center needs to show and correct the column mapping. */
  buildPreview(headers: string[], rows: CsvRow[], overrides: Record<string, string> | null) {
    const mapping = this.detectFieldMapping(headers, overrides);
    return {
      headers,
      mapping,
      sampleRows: rows.slice(0, 5),
      rowCount: rows.length,
      unmappedFields: headers.filter(h => !Object.values(mapping).includes(h)),
      missingRequired: this.missingRequired(mapping),
      fields: Object.keys(FIELD_ALIASES),
      requiredFields: [...REQUIRED_FIELDS],
    };
  }

  /**
   * Import cases from parsed CSV rows — bulk insert version (4 DB calls total)
   */
  async importCases(
    rows: CsvRow[],
    mapping: Record<string, string>,
    assignedOfficerId: string,
    userId: string,
    sourceLabel = 'CSV',
  ): Promise<ImportResult> {
    const result: ImportResult = { imported: 0, skipped: 0, errors: [], mapping, balanceChanges: [], balanceChangeCount: 0 };

    // Pre-fetch existing accounts + CNICs for dedup (2 calls)
    // ponytail: loads every loan key into memory; scope the query to the file's accounts past ~500k loans.
    const existingAccounts = new Map<string, number>(
      (await this.loansRepo.createQueryBuilder('l').select(['l.accountNumber', 'l.bank', 'l.currentBalance']).getMany())
        .map(l => [`${(l.accountNumber || '').toLowerCase().trim()}|${(l.bank || '').toLowerCase().trim()}`, Number(l.currentBalance) || 0])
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
        const crmBalance = existingAccounts.get(accBank)!;
        const sheetBalance = parseAmount(row[mapping.currentBalance]);
        if (mapping.currentBalance && Math.abs(crmBalance - sheetBalance) >= 1) {
          result.balanceChangeCount++;
          if (result.balanceChanges.length < MAX_BALANCE_CHANGES_LISTED) {
            result.balanceChanges.push({ accountNumber, bank: row[mapping.bank] || null, name, crmBalance, sheetBalance });
          }
        }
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
        // Whole words only: short keys like "nc" / "tle" must not pull in "Balance" or "Title".
        if (BANK_META_HEADERS.some(h => new RegExp(`(^|[^a-z0-9])${escapeRegExp(h)}($|[^a-z0-9])`).test(lower)) && row[csvCol]) {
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
        originalAmount: parseAmount(row[mapping.originalAmount]),
        currentBalance: parseAmount(row[mapping.currentBalance]),
        product: row[mapping.product] || null,
        subProduct: row[mapping.subProduct] || null,
        bank: row[mapping.bank] || null,
        bucket: row[mapping.bucket] || null,
        // Column is varchar(3): one bad value like "Dirham" would fail the whole 200-row insert chunk.
        currency: KNOWN_CURRENCIES.has((row[mapping.currency] || '').trim().toUpperCase())
          ? (row[mapping.currency] || '').trim().toUpperCase()
          : Currency.AED,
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
        notes: `Imported from ${sourceLabel}`,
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
        details: `Bulk import (${sourceLabel}): ${result.imported} cases imported, ${result.skipped} skipped`,
      }),
    );

    return result;
  }

  /**
   * Parse CSV string into rows
   */
  parseCsv(csvContent: string): { headers: string[]; rows: CsvRow[] } {
    const records = this.parseCsvRecords(csvContent.replace(/^﻿/, ''))
      .filter(r => r.some(v => v !== ''));
    if (records.length < 2) throw new BadRequestException('CSV must have header + at least 1 row');

    const headers = records[0];
    const rows: CsvRow[] = records.slice(1).map(values => {
      const row: CsvRow = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx] || '';
      });
      return row;
    });

    return { headers, rows };
  }

  /** RFC 4180: quoted fields may contain commas, newlines and "" escapes (Google Sheets exports all three). */
  private parseCsvRecords(text: string): string[][] {
    const records: string[][] = [];
    let record: string[] = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (inQuotes) {
        if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (char === '"') inQuotes = false;
        else field += char;
      } else if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        record.push(field.trim());
        field = '';
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && text[i + 1] === '\n') i++;
        record.push(field.trim());
        records.push(record);
        record = [];
        field = '';
      } else {
        field += char;
      }
    }
    if (field || record.length) {
      record.push(field.trim());
      records.push(record);
    }
    return records;
  }
}
