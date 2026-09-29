import { CsvRow, cleanDate, parseAmount } from '../cases/cases-import.service';

/** Statement fields we look for. Either `amount` or `credit` is required. */
export const STATEMENT_FIELDS = ['date', 'amount', 'credit', 'debit', 'reference', 'description', 'accountRef', 'currency'] as const;
export type StatementField = (typeof STATEMENT_FIELDS)[number];
export type StatementMapping = Partial<Record<StatementField, string>>;

const ALIASES: Record<StatementField, string[]> = {
  date: ['date', 'txn date', 'transaction date', 'value date', 'posting date', 'post date', 'booking date', 'trans date', 'tran date'],
  credit: ['credit', 'credit amount', 'credits', 'cr', 'cr amount', 'deposit', 'deposits', 'paid in', 'money in', 'amount credited'],
  debit: ['debit', 'debit amount', 'debits', 'dr', 'dr amount', 'withdrawal', 'withdrawals', 'paid out', 'money out'],
  amount: ['amount', 'txn amount', 'transaction amount', 'amount aed', 'amount (aed)', 'amount pkr', 'amount (pkr)'],
  reference: ['reference', 'ref', 'ref no', 'reference no', 'reference number', 'transaction reference', 'txn ref', 'cheque no', 'instrument no'],
  description: ['description', 'narration', 'narrative', 'details', 'transaction details', 'particulars', 'remarks', 'memo', 'payment details'],
  accountRef: ['account', 'account no', 'account number', 'acct no', 'acc no', 'customer account', 'payer account', 'from account', 'remitter account', 'beneficiary account'],
  currency: ['currency', 'ccy', 'curr'],
};
/** Detection order matters: credit/debit before the generic "amount" so "Credit Amount" is not taken as amount. */
const DETECT_ORDER: StatementField[] = ['date', 'credit', 'debit', 'amount', 'currency', 'accountRef', 'reference', 'description'];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normalize = (h: string) => h.toLowerCase().replace(/[_\s]+/g, ' ').trim();

/** Auto-detect statement columns (exact header first, then whole-word containment). Client overrides win. */
export function detectStatementColumns(headers: string[], overrides?: Record<string, string> | null): StatementMapping {
  const mapping: StatementMapping = {};
  const used = new Set<string>();
  for (const [field, header] of Object.entries(overrides ?? {})) {
    if ((STATEMENT_FIELDS as readonly string[]).includes(field) && headers.includes(header) && !used.has(header)) {
      mapping[field as StatementField] = header;
      used.add(header);
    }
  }
  const normalized = headers.map(normalize);
  const passes: ((h: string, alias: string) => boolean)[] = [
    (h, alias) => h === alias,
    (h, alias) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(alias)}($|[^a-z0-9])`).test(h),
  ];
  for (const matches of passes) {
    for (const field of DETECT_ORDER) {
      if (mapping[field]) continue;
      for (const alias of ALIASES[field]) {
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

/** Human-readable problems that stop an upload. */
export function missingStatementColumns(mapping: StatementMapping): string[] {
  return mapping.amount || mapping.credit ? [] : ['Amount or Credit column'];
}

export interface ParsedStatementLine {
  lineNo: number;
  txnDate: string | null;
  amount: number;
  currency: string | null;
  reference: string;
  accountRef: string | null;
  raw: CsvRow;
}

export interface ParsedStatement {
  lines: ParsedStatementLine[];
  /** Debits, zero rows and unparseable amounts: not payments into the collection account. */
  skippedRows: number;
  periodFrom: string | null;
  periodTo: string | null;
  creditTotal: number;
}

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Turn CSV rows into credit lines. With a Credit column only credits count; with a single signed
 * Amount column negatives are debits. A row whose Debit column has a value and no credit is skipped.
 * lineNo is the 1-based data row number in the file (header excluded), so Finance can find it.
 */
export function parseStatementRows(rows: CsvRow[], mapping: StatementMapping): ParsedStatement {
  const lines: ParsedStatementLine[] = [];
  let skippedRows = 0;
  rows.forEach((row, i) => {
    const amount = mapping.credit ? parseAmount(row[mapping.credit]) : parseAmount(mapping.amount ? row[mapping.amount] : undefined);
    if (!(amount > 0)) {
      skippedRows++;
      return;
    }
    const reference = [mapping.reference, mapping.description]
      .filter((h): h is string => !!h)
      .map(h => (row[h] ?? '').trim())
      .filter(Boolean)
      .join(' | ');
    const currency = (mapping.currency ? row[mapping.currency] ?? '' : '').trim().toUpperCase();
    lines.push({
      lineNo: i + 1,
      txnDate: mapping.date ? cleanDate(row[mapping.date]) : null,
      amount: Math.round(amount * 100) / 100,
      currency: CURRENCY.test(currency) ? currency : null,
      reference: reference.slice(0, 2000),
      accountRef: mapping.accountRef ? (row[mapping.accountRef] ?? '').trim().slice(0, 255) || null : null,
      raw: row,
    });
  });
  const dates = lines.map(l => l.txnDate).filter((d): d is string => !!d).sort();
  const creditTotal = Math.round(lines.reduce((sum, l) => sum + l.amount * 100, 0)) / 100;
  return { lines, skippedRows, periodFrom: dates[0] ?? null, periodTo: dates[dates.length - 1] ?? null, creditTotal };
}
