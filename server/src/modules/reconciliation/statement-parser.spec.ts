import { detectStatementColumns, missingStatementColumns, parseStatementRows } from './statement-parser';
import { CasesImportService } from '../cases/cases-import.service';

// The RFC 4180 parser lives on CasesImportService and uses no repositories.
const parser = new CasesImportService(null as never, null as never, null as never, null as never, null as never, null as never);

describe('detectStatementColumns', () => {
  it('detects a typical UAE bank export (separate debit / credit)', () => {
    const headers = ['Transaction Date', 'Value Date', 'Narration', 'Reference No', 'Debit', 'Credit', 'Balance'];
    expect(detectStatementColumns(headers)).toEqual({
      date: 'Transaction Date', credit: 'Credit', debit: 'Debit', reference: 'Reference No', description: 'Narration',
    });
  });

  it('detects a single signed amount column and an account column', () => {
    expect(detectStatementColumns(['Date', 'Amount', 'Currency', 'Payer Account', 'Description'])).toEqual({
      date: 'Date', amount: 'Amount', currency: 'Currency', accountRef: 'Payer Account', description: 'Description',
    });
  });

  it('prefers credit over the generic amount alias for "Credit Amount"', () => {
    const m = detectStatementColumns(['Posting Date', 'Debit Amount', 'Credit Amount', 'Details']);
    expect(m.credit).toBe('Credit Amount');
    expect(m.debit).toBe('Debit Amount');
    expect(m.amount).toBeUndefined();
  });

  it('is case/whitespace insensitive and matches whole words in longer headers', () => {
    expect(detectStatementColumns(['  TXN_DATE ', 'Payment Amount (AED)', 'Customer Reference']).date).toBe('  TXN_DATE ');
    const m = detectStatementColumns(['Booking Date', 'Payment Amount (AED)', 'Customer Reference']);
    expect(m.amount).toBe('Payment Amount (AED)');
    expect(m.reference).toBe('Customer Reference');
  });

  it('lets the client override a mapping, only with headers that exist', () => {
    const m = detectStatementColumns(['Date', 'Amount', 'Col7', 'Memo'], { reference: 'Col7', accountRef: 'Nope', bogus: 'Date' });
    expect(m.reference).toBe('Col7');
    expect(m.accountRef).toBeUndefined();
    expect(m.description).toBe('Memo');
  });

  it('reports a missing amount/credit column', () => {
    expect(missingStatementColumns({ date: 'Date' })).toEqual(['Amount or Credit column']);
    expect(missingStatementColumns({ credit: 'Credit' })).toEqual([]);
  });
});

describe('parseStatementRows', () => {
  const csv = [
    'Txn Date,Narration,Ref,Debit,Credit,Account No',
    '10/09/2026,"CASH DEP, RASHID QURESHI",R-1,,"5,000.00",4000123456',
    '11/09/2026,Bank charges,R-2,25.00,,',
    '12/09/2026,IPI TRF,R-3,,AED 1200.50,',
    ',Opening balance,,,,',
  ].join('\n');

  it('keeps only credits, reads day-first dates and combines reference + narration', () => {
    const { headers, rows } = parser.parseCsv(csv);
    const parsed = parseStatementRows(rows, detectStatementColumns(headers));
    expect(parsed.skippedRows).toBe(2);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0]).toMatchObject({
      lineNo: 1, txnDate: '2026-09-10', amount: 5000, reference: 'R-1 | CASH DEP, RASHID QURESHI', accountRef: '4000123456',
    });
    expect(parsed.lines[1]).toMatchObject({ lineNo: 3, txnDate: '2026-09-12', amount: 1200.5, accountRef: null });
    expect(parsed.lines[0].raw['Narration']).toBe('CASH DEP, RASHID QURESHI');
    expect(parsed).toMatchObject({ periodFrom: '2026-09-10', periodTo: '2026-09-12', creditTotal: 6200.5 });
  });

  it('treats negative and bracketed amounts in a signed column as debits', () => {
    const rows = [{ Date: '2026-09-01', Amount: '-300' }, { Date: '2026-09-02', Amount: '(40)' }, { Date: '2026-09-03', Amount: '700' }];
    const parsed = parseStatementRows(rows, { date: 'Date', amount: 'Amount' });
    expect(parsed.lines.map(l => l.amount)).toEqual([700]);
    expect(parsed.skippedRows).toBe(2);
  });

  it('keeps an unreadable date as null (line still matchable by amount)', () => {
    const parsed = parseStatementRows([{ Date: 'yesterday-ish', Amount: '10' }], { date: 'Date', amount: 'Amount' });
    expect(parsed.lines[0].txnDate).toBeNull();
    expect(parsed.periodFrom).toBeNull();
  });

  it('accepts only 3-letter currency codes', () => {
    const parsed = parseStatementRows([{ A: '1', C: 'aed' }, { A: '2', C: 'Dirhams' }], { amount: 'A', currency: 'C' });
    expect(parsed.lines.map(l => l.currency)).toEqual(['AED', null]);
  });

  it('rounds amounts to cents and totals without float drift', () => {
    const parsed = parseStatementRows([{ A: '0.1' }, { A: '0.2' }, { A: '10.005' }], { amount: 'A' });
    expect(parsed.creditTotal).toBe(10.31);
  });
});
