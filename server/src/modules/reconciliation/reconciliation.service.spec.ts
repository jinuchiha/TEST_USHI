import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, FindOperator, Repository } from 'typeorm';
import { ReconciliationService, summarize } from './reconciliation.service';
import { BankStatement } from './entities/bank-statement.entity';
import { BankStatementLine } from './entities/bank-statement-line.entity';
import { CasesImportService } from '../cases/cases-import.service';
import { ActionsService, Actor } from '../actions/actions.service';
import { Action } from '../actions/entities/action.entity';
import { ComplianceService } from '../compliance/compliance.service';
import { Role } from '../../common/enums';

const FINANCE: Actor = { id: 'f1', role: Role.FINANCE, name: 'Fatima' };
const STATEMENT_ID = '11111111-1111-4111-8111-111111111111';

type Line = Partial<BankStatementLine> & { id: string };

/** Match a TypeORM where clause against a row (supports plain values and In(...)). */
function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([k, v]) =>
    v instanceof FindOperator ? (v.value as unknown[]).includes(row[k]) : row[k] === v);
}

function chain(rows: unknown[]) {
  const qb: Record<string, jest.Mock> = {};
  for (const m of ['innerJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy', 'groupBy', 'addGroupBy']) {
    qb[m] = jest.fn(() => qb);
  }
  qb.getRawMany = jest.fn(async () => rows);
  return qb;
}

function setup(opts: { lines?: Line[]; payments?: Record<string, unknown>[]; statement?: Partial<BankStatement> | null } = {}) {
  const lines = new Map<string, Line>((opts.lines ?? []).map(l => [l.id, { statementId: STATEMENT_ID, ...l }]));
  const inserted: Record<string, unknown>[] = [];
  const statement = opts.statement === null ? null : {
    id: STATEMENT_ID, fileName: 's.csv', periodFrom: '2026-09-01', periodTo: '2026-09-30', ...opts.statement,
  };

  const statementsRepo = {
    findOne: jest.fn(async () => statement),
    find: jest.fn(async () => (statement ? [statement] : [])),
  };
  const linesRepo = {
    findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const hit = [...lines.values()].find(l => matches(l, where));
      return hit ? { ...hit } : null;
    }),
    find: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
      [...lines.values()].filter(l => matches(l, where)).map(l => ({ ...l }))),
    save: jest.fn(async (l: Line) => { lines.set(l.id, { ...l }); return l; }),
    createQueryBuilder: jest.fn(() => chain([])),
  };
  const actionsRepo = { createQueryBuilder: jest.fn(() => chain(opts.payments ?? [])) };

  const txStatements = { create: jest.fn((x: unknown) => x), save: jest.fn(async (x: object) => ({ id: STATEMENT_ID, ...x })) };
  const txLines = { insert: jest.fn(async (rows: Record<string, unknown>[]) => { inserted.push(...rows); }) };
  const manager = { getRepository: jest.fn((e: unknown) => (e === BankStatement ? txStatements : txLines)) };
  const dataSource = { transaction: jest.fn(async (fn: (m: unknown) => unknown) => fn(manager)), query: jest.fn() };

  const actionsService = {
    verifyPayment: jest.fn(async (actionId: string) => ({
      action: { id: actionId, caseId: 'case-1', amountPaid: 5000 }, loanBalance: 5000, alreadyVerified: false,
    })),
  };
  const compliance = { record: jest.fn(async () => undefined) };
  const importService = new CasesImportService(null as never, null as never, null as never, null as never, null as never, null as never);

  const service = new ReconciliationService(
    statementsRepo as unknown as Repository<BankStatement>,
    linesRepo as unknown as Repository<BankStatementLine>,
    actionsRepo as unknown as Repository<Action>,
    importService,
    actionsService as unknown as ActionsService,
    compliance as unknown as ComplianceService,
    dataSource as unknown as DataSource,
  );
  return { service, lines, inserted, actionsService, compliance, linesRepo, txStatements, dataSource };
}

const payment = (over: Record<string, unknown> = {}) => ({
  actionId: 'a1', caseId: 'case-1', amount: '5000.00', loggedAt: new Date('2026-09-10T08:00:00Z'), attributionDate: null,
  officerId: 'o1', accountNumber: '4000123456', cif: null, currency: 'AED', debtorName: 'Rashid Qureshi', ...over,
});

describe('ReconciliationService.uploadStatement', () => {
  const csv = (body: string) => ({ buffer: Buffer.from(body), originalname: 'enbd-sep.csv' });

  it('parses, matches and stores the statement and its lines in one transaction', async () => {
    const { service, inserted, dataSource, txStatements, compliance } = setup({
      payments: [payment(), payment({ actionId: 'a2', caseId: 'case-2', amount: '750', accountNumber: '4999999999', debtorName: 'Sana Iqbal' })],
    });
    const file = csv([
      'Date,Description,Credit,Debit',
      '10/09/2026,CDM 4000123456 RASHID,"5,000.00",',
      '11/09/2026,IPI SANA IQBAL,750,',
      '12/09/2026,Unknown sender,999,',
      '12/09/2026,Charges,,25',
    ].join('\n'));
    const result = await service.uploadStatement(file, null, FINANCE);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(txStatements.save).toHaveBeenCalledWith(expect.objectContaining({
      fileName: 'enbd-sep.csv', uploadedBy: FINANCE.id, lineCount: 3, skippedRows: 1, creditTotal: 6749,
      periodFrom: '2026-09-10', periodTo: '2026-09-12', mapping: { date: 'Date', description: 'Description', credit: 'Credit', debit: 'Debit' },
    }));
    expect(inserted.map(l => [l.lineNo, l.matchStatus, l.matchedActionId])).toEqual([
      [1, 'auto_matched', 'a1'],
      [2, 'suggested', null],
      [3, 'unmatched', null],
    ]);
    expect(inserted[1].candidates).toEqual([expect.objectContaining({ actionId: 'a2', debtorName: 'Sana Iqbal', amount: 750, accountNumber: '4999999999' })]);
    expect(inserted[0].matchReason).toMatch(/^Auto-matched/);
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'reconciliation.statement.uploaded', actorId: FINANCE.id, entityId: STATEMENT_ID,
      details: expect.objectContaining({ lines: 3, auto_matched: 1, suggested: 1, unmatched: 1 }),
    }));
    expect(result.statement.id).toBe(STATEMENT_ID);
  });

  it('honours a client mapping override', async () => {
    const { service, inserted } = setup();
    await service.uploadStatement(csv('When,Col B,Money\n2026-09-01,REF,100'), { date: 'When', reference: 'Col B', amount: 'Money' }, FINANCE);
    expect(inserted[0]).toMatchObject({ txnDate: '2026-09-01', reference: 'REF', amount: 100 });
  });

  it('rejects a file without an amount or credit column and names the columns found', async () => {
    const { service } = setup();
    await expect(service.uploadStatement(csv('Date,Memo\n2026-09-01,x'), null, FINANCE))
      .rejects.toThrow('Map these columns first: Amount or Credit column. Columns in the file: Date, Memo');
  });

  it('rejects a statement with no credit lines', async () => {
    const { service } = setup();
    await expect(service.uploadStatement(csv('Date,Debit,Credit\n2026-09-01,50,'), null, FINANCE)).rejects.toThrow('No credit lines');
  });

  it('rejects an empty CSV via the shared parser', async () => {
    const { service } = setup();
    await expect(service.uploadStatement(csv('Date,Amount'), null, FINANCE)).rejects.toThrow(BadRequestException);
  });
});

describe('ReconciliationService.confirmLine', () => {
  const suggested: Line = { id: 'L1', lineNo: 1, amount: 5000, matchStatus: 'suggested', matchedActionId: null, matchReason: 'x' };

  it('verifies the payment exactly once through ActionsService.verifyPayment and confirms the line', async () => {
    const { service, actionsService, lines, compliance } = setup({ lines: [suggested] });
    const res = await service.confirmLine('L1', 'a1', FINANCE);

    expect(actionsService.verifyPayment).toHaveBeenCalledTimes(1);
    expect(actionsService.verifyPayment).toHaveBeenCalledWith('a1', FINANCE, expect.objectContaining({ via: 'reconciliation', lineId: 'L1', statementId: STATEMENT_ID }));
    expect(lines.get('L1')).toMatchObject({ matchStatus: 'confirmed', matchedActionId: 'a1', resolvedBy: FINANCE.id });
    expect(res).toMatchObject({ loanBalance: 5000, alreadyConfirmed: false });
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'reconciliation.line.confirmed', entityId: 'L1', caseId: 'case-1',
      details: expect.objectContaining({ previousStatus: 'suggested', bankAmount: 5000, paymentAmount: 5000, alreadyVerified: false }),
    }));
  });

  it('is idempotent: confirming an already-confirmed line with the same payment does not verify again', async () => {
    const { service, actionsService } = setup({ lines: [{ ...suggested, matchStatus: 'confirmed', matchedActionId: 'a1' }] });
    const res = await service.confirmLine('L1', 'a1', FINANCE);
    expect(res.alreadyConfirmed).toBe(true);
    expect(actionsService.verifyPayment).not.toHaveBeenCalled();
  });

  it('confirms a line whose payment Finance already verified elsewhere, without moving the balance again', async () => {
    const { service, actionsService, lines, compliance } = setup({ lines: [suggested] });
    actionsService.verifyPayment.mockResolvedValueOnce({ action: { id: 'a1', caseId: 'case-1', amountPaid: 5000 }, loanBalance: 3000, alreadyVerified: true });
    const res = await service.confirmLine('L1', 'a1', FINANCE);
    expect(res.loanBalance).toBe(3000);
    expect(lines.get('L1')!.matchStatus).toBe('confirmed');
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({ details: expect.objectContaining({ alreadyVerified: true }) }));
  });

  it('flags an amount mismatch in the compliance event', async () => {
    const { service, compliance } = setup({ lines: [{ ...suggested, amount: 4990 }] });
    await service.confirmLine('L1', 'a1', FINANCE);
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({ details: expect.objectContaining({ amountMismatch: true }) }));
  });

  it('409s when the line is confirmed against another payment', async () => {
    const { service, actionsService } = setup({ lines: [{ ...suggested, matchStatus: 'confirmed', matchedActionId: 'a9' }] });
    await expect(service.confirmLine('L1', 'a1', FINANCE)).rejects.toThrow(ConflictException);
    expect(actionsService.verifyPayment).not.toHaveBeenCalled();
  });

  it('409s when the payment is already claimed by another line, before any money moves', async () => {
    const { service, actionsService } = setup({
      lines: [suggested, { id: 'L2', lineNo: 7, amount: 5000, matchStatus: 'auto_matched', matchedActionId: 'a1' }],
    });
    await expect(service.confirmLine('L1', 'a1', FINANCE)).rejects.toThrow('That payment is already auto-matched on line 7');
    expect(actionsService.verifyPayment).not.toHaveBeenCalled();
  });

  it('maps a unique-index race on save to 409', async () => {
    const { service, linesRepo } = setup({ lines: [suggested] });
    linesRepo.save.mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }));
    await expect(service.confirmLine('L1', 'a1', FINANCE)).rejects.toThrow(ConflictException);
  });

  it('leaves the line untouched when verification is refused (e.g. not a payment)', async () => {
    const { service, actionsService, lines } = setup({ lines: [suggested] });
    actionsService.verifyPayment.mockRejectedValueOnce(new BadRequestException('Only payment actions can be verified'));
    await expect(service.confirmLine('L1', 'a1', FINANCE)).rejects.toThrow(BadRequestException);
    expect(lines.get('L1')!.matchStatus).toBe('suggested');
  });

  it('404s an unknown line', async () => {
    const { service } = setup();
    await expect(service.confirmLine('nope', 'a1', FINANCE)).rejects.toThrow(NotFoundException);
  });
});

describe('ReconciliationService.ignoreLine', () => {
  it('ignores a line and releases its auto-matched payment', async () => {
    const { service, lines, compliance } = setup({ lines: [{ id: 'L1', lineNo: 1, amount: 10, matchStatus: 'auto_matched', matchedActionId: 'a1' }] });
    await service.ignoreLine('L1', FINANCE);
    expect(lines.get('L1')).toMatchObject({ matchStatus: 'ignored', matchedActionId: null });
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'reconciliation.line.ignored', details: expect.objectContaining({ releasedActionId: 'a1', previousStatus: 'auto_matched' }),
    }));
  });

  it('refuses to ignore a confirmed line', async () => {
    const { service } = setup({ lines: [{ id: 'L1', lineNo: 1, amount: 10, matchStatus: 'confirmed', matchedActionId: 'a1' }] });
    await expect(service.ignoreLine('L1', FINANCE)).rejects.toThrow(BadRequestException);
  });
});

describe('ReconciliationService.confirmAutoMatched', () => {
  it('confirms every auto-matched line once and reports failures per line', async () => {
    const { service, actionsService, lines, compliance } = setup({
      lines: [
        { id: 'L1', lineNo: 1, amount: 5000, matchStatus: 'auto_matched', matchedActionId: 'a1' },
        { id: 'L2', lineNo: 2, amount: 700, matchStatus: 'auto_matched', matchedActionId: 'a2' },
        { id: 'L3', lineNo: 3, amount: 50, matchStatus: 'suggested', matchedActionId: null },
      ],
    });
    actionsService.verifyPayment
      .mockResolvedValueOnce({ action: { id: 'a1', caseId: 'case-1', amountPaid: 5000 }, loanBalance: 0, alreadyVerified: false })
      .mockRejectedValueOnce(new NotFoundException('Action not found'));

    const res = await service.confirmAutoMatched(STATEMENT_ID, FINANCE);

    expect(actionsService.verifyPayment).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ confirmed: 1, confirmedAmount: 5000, failed: [{ lineId: 'L2', lineNo: 2, error: 'Action not found' }] });
    expect(lines.get('L1')!.matchStatus).toBe('confirmed');
    expect(lines.get('L2')!.matchStatus).toBe('auto_matched');
    expect(lines.get('L3')!.matchStatus).toBe('suggested');
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'reconciliation.statement.auto_confirmed', details: expect.objectContaining({ confirmed: 1, confirmedAmount: 5000 }),
    }));
  });

  it('does nothing twice: a second run finds no auto-matched lines left', async () => {
    const { service, actionsService } = setup({ lines: [{ id: 'L1', lineNo: 1, amount: 5000, matchStatus: 'auto_matched', matchedActionId: 'a1' }] });
    await service.confirmAutoMatched(STATEMENT_ID, FINANCE);
    await service.confirmAutoMatched(STATEMENT_ID, FINANCE);
    expect(actionsService.verifyPayment).toHaveBeenCalledTimes(1);
  });

  it('404s an unknown statement', async () => {
    const { service } = setup({ statement: null });
    await expect(service.confirmAutoMatched(STATEMENT_ID, FINANCE)).rejects.toThrow(NotFoundException);
  });
});

describe('ReconciliationService.getStatement', () => {
  it('summarises lines and lists logged payments in the period that no line claims', async () => {
    const { service } = setup({
      lines: [
        { id: 'L1', lineNo: 1, amount: 5000, matchStatus: 'confirmed', matchedActionId: 'a1' },
        { id: 'L2', lineNo: 2, amount: 300, matchStatus: 'suggested', matchedActionId: null, candidates: [{ actionId: 'a3' } as never] },
        { id: 'L3', lineNo: 3, amount: 20, matchStatus: 'unmatched', matchedActionId: null },
      ],
      payments: [payment({ actionId: 'a1' }), payment({ actionId: 'a2', amount: '900' }), payment({ actionId: 'a3', amount: '300' })],
    });
    const detail = await service.getStatement(STATEMENT_ID);
    expect(detail.summary).toMatchObject({ lines: 3, confirmed: 1, suggested: 1, unmatched: 1, confirmedAmount: 5000, matchedAmount: 5000, totalAmount: 5320 });
    // a1 is claimed by a confirmed line, so it is not "missing".
    expect(detail.missingPayments.map(p => [p.actionId, p.suggestedOnLine])).toEqual([['a2', null], ['a3', 2]]);
    expect(detail.missingAmount).toBe(1200);
  });
});

describe('summarize', () => {
  it('counts and totals by status', () => {
    expect(summarize([
      { status: 'auto_matched', count: 2, amount: 100.1 },
      { status: 'confirmed', count: 1, amount: 0.2 },
      { status: 'ignored', count: 1, amount: 5 },
    ])).toEqual({
      lines: 4, autoMatched: 2, suggested: 0, unmatched: 0, confirmed: 1, ignored: 1,
      totalAmount: 105.3, autoMatchedAmount: 100.1, suggestedAmount: 0, unmatchedAmount: 0, confirmedAmount: 0.2, matchedAmount: 100.3,
    });
  });
});
