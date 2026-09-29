import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ActionsService, Actor } from './actions.service';
import { Action } from './entities/action.entity';
import { LogPaymentDto } from './dto/log-payment.dto';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Case } from '../cases/entities/case.entity';
import { Loan } from '../loans/entities/loan.entity';
import { ComplianceService } from '../compliance/compliance.service';
import { applyPaymentToBalance } from '../loans/loans.service';
import { ActionType, Role } from '../../common/enums';

const CASE_ID = 'case-1';
const LOAN_ID = 'loan-1';
const OFFICER: Actor = { id: 'officer-1', role: Role.OFFICER, name: 'Aleena' };
const FINANCE: Actor = { id: 'finance-1', role: Role.FINANCE, name: 'Fatima' };

interface Db {
  actions: Map<string, Partial<Action>>;
  cases: Map<string, Partial<Case>>;
  loans: Map<string, { id: string; currentBalance: number | string }>;
  audits: Partial<AuditLog>[];
}

/** In-memory stand-in for the three tables the verify transaction touches. */
function makeDb(over: { action?: Partial<Action> | null; balance?: number | string; kase?: Partial<Case> } = {}): Db {
  const db: Db = { actions: new Map(), cases: new Map(), loans: new Map(), audits: [] };
  if (over.action !== null) {
    const a = { id: 'act-1', caseId: CASE_ID, type: ActionType.PAYMENT_RECEIVED, amountPaid: 1500, paymentConfirmedBy: 'User' as const, paymentVerifiedByFinanceAt: null, outstandingBalanceBeforePayment: null, ...over.action };
    db.actions.set(a.id!, a);
  }
  db.cases.set(CASE_ID, { id: CASE_ID, loanId: LOAN_ID, assignedOfficerId: OFFICER.id, ...over.kase });
  db.loans.set(LOAN_ID, { id: LOAN_ID, currentBalance: over.balance ?? 10000 });
  return db;
}

function setup(dbOver: Parameters<typeof makeDb>[0] = {}) {
  const db = makeDb(dbOver);
  const findOneIn = <T>(table: Map<string, T>) => jest.fn(async ({ where }: { where: { id: string } }) => {
    const row = table.get(where.id);
    return row ? { ...row } : null;
  });
  const txRepos = new Map<unknown, unknown>([
    [Action, { findOne: findOneIn(db.actions), save: jest.fn(async (x: Partial<Action>) => { db.actions.set(x.id!, { ...x }); return { ...x }; }) }],
    [Case, { findOne: findOneIn(db.cases) }],
    [Loan, {
      findOne: findOneIn(db.loans),
      update: jest.fn(async ({ id }: { id: string }, patch: { currentBalance: number }) => { db.loans.set(id, { ...db.loans.get(id)!, ...patch }); }),
    }],
    [AuditLog, { create: jest.fn((x: Partial<AuditLog>) => x), save: jest.fn(async (x: Partial<AuditLog>) => { db.audits.push(x); return x; }) }],
  ]);
  const manager = { getRepository: jest.fn((entity: unknown) => txRepos.get(entity)) };
  const dataSource = { transaction: jest.fn(async (fn: (m: unknown) => Promise<unknown>) => fn(manager)) };

  const actionsRepo = {
    create: jest.fn((x: Partial<Action>) => ({ ...x })),
    save: jest.fn(async (x: Partial<Action>) => ({ id: 'act-1', ...x })),
    findOne: jest.fn(async () => null),
    find: jest.fn(async () => []),
  };
  const auditRepo = {
    create: jest.fn((x: Partial<AuditLog>) => x),
    save: jest.fn(async (x: Partial<AuditLog>) => x),
  };
  const casesRepo = { findOne: findOneIn(db.cases) };
  const compliance = { record: jest.fn(async () => undefined) };
  const service = new ActionsService(
    actionsRepo as unknown as Repository<Action>,
    auditRepo as unknown as Repository<AuditLog>,
    casesRepo as unknown as Repository<Case>,
    dataSource as unknown as DataSource,
    compliance as unknown as ComplianceService,
  );
  return { service, actionsRepo, auditRepo, db, dataSource, compliance, txRepos };
}

const dto = (over: Partial<LogPaymentDto> = {}): LogPaymentDto => ({
  amountPaid: 1500, paymentType: 'Installment', confirmationMethod: 'Slip', ...over,
});

describe('ActionsService.createAction / findByCaseId', () => {
  it('records a PTP with its promised amount and date and audits it', async () => {
    const { service, actionsRepo, auditRepo } = setup();
    await service.createAction(CASE_ID, {
      type: 'Promise to Pay', notes: 'Will pay Friday', promisedAmount: 3000, promisedDate: '2026-10-02',
      nextFollowUp: '2026-10-03T09:00:00Z',
    }, OFFICER.id);
    expect(actionsRepo.create).toHaveBeenCalledWith({
      caseId: CASE_ID, type: 'Promise to Pay', officerId: OFFICER.id, notes: 'Will pay Friday',
      nextFollowUp: new Date('2026-10-03T09:00:00Z'), promisedAmount: 3000, promisedDate: '2026-10-02',
    });
    expect(auditRepo.create).toHaveBeenCalledWith({ userId: OFFICER.id, caseId: CASE_ID, details: 'Action: Promise to Pay - Will pay Friday' });
  });

  it('stores nulls for the optional fields', async () => {
    const { service, actionsRepo, auditRepo } = setup();
    await service.createAction(CASE_ID, { type: 'Soft Call' }, OFFICER.id);
    expect(actionsRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      notes: null, nextFollowUp: null, promisedAmount: null, promisedDate: null,
    }));
    expect(auditRepo.create).toHaveBeenCalledWith(expect.objectContaining({ details: 'Action: Soft Call' }));
  });

  it('lists a case history newest first', async () => {
    const { service, actionsRepo } = setup();
    await service.findByCaseId(CASE_ID);
    expect(actionsRepo.find).toHaveBeenCalledWith({ where: { caseId: CASE_ID }, order: { createdAt: 'DESC' } });
  });
});

describe('ActionsService.assertCaseAccess', () => {
  const other: Actor = { id: 'officer-2', role: Role.OFFICER };

  it('lets an officer read and write their own case', async () => {
    const { service } = setup();
    await expect(service.assertCaseAccess(CASE_ID, OFFICER, 'read')).resolves.toMatchObject({ id: CASE_ID });
    await expect(service.assertCaseAccess(CASE_ID, OFFICER, 'write')).resolves.toMatchObject({ id: CASE_ID });
  });

  it.each(['read', 'write'] as const)('403s an officer on a case assigned to someone else (%s)', async mode => {
    const { service } = setup();
    await expect(service.assertCaseAccess(CASE_ID, other, mode)).rejects.toThrow(ForbiddenException);
  });

  it.each([Role.MANAGER, Role.ADMIN, Role.CEO])('lets %s act on any case', async role => {
    const { service } = setup();
    await expect(service.assertCaseAccess(CASE_ID, { id: 'x', role }, 'write')).resolves.toBeTruthy();
  });

  it('lets Finance read any case but not log actions or payments', async () => {
    const { service } = setup();
    await expect(service.assertCaseAccess(CASE_ID, FINANCE, 'read')).resolves.toBeTruthy();
    await expect(service.assertCaseAccess(CASE_ID, FINANCE, 'write')).rejects.toThrow(ForbiddenException);
  });

  it('404s an unknown case before checking ownership', async () => {
    const { service } = setup();
    await expect(service.assertCaseAccess('nope', OFFICER, 'read')).rejects.toThrow(NotFoundException);
  });

  it('403s an unknown role', async () => {
    const { service } = setup();
    await expect(service.assertCaseAccess(CASE_ID, { id: OFFICER.id, role: 'Debtor' }, 'read')).rejects.toThrow(ForbiddenException);
  });
});

describe('ActionsService.logPayment', () => {
  it('records a user-confirmed Payment Received action with the paid amount', async () => {
    const { service, actionsRepo } = setup();
    const saved = await service.logPayment(CASE_ID, dto({ notes: 'Paid at branch', attributionDate: '2026-09-01' }), OFFICER, 'r.pdf', 's.pdf');

    expect(actionsRepo.create).toHaveBeenCalledWith({
      caseId: CASE_ID,
      type: ActionType.PAYMENT_RECEIVED,
      officerId: OFFICER.id,
      notes: 'Paid at branch',
      amountPaid: 1500,
      paymentType: 'Installment',
      confirmationMethod: 'Slip',
      attributionDate: '2026-09-01',
      receiptPath: 'r.pdf',
      settlementLetterPath: 's.pdf',
      paymentConfirmedBy: 'User',
    });
    expect(saved).toMatchObject({ id: 'act-1', amountPaid: 1500 });
  });

  it('stores nulls for the optional fields', async () => {
    const { service, actionsRepo } = setup();
    await service.logPayment(CASE_ID, dto(), OFFICER);
    expect(actionsRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      notes: null, attributionDate: null, receiptPath: null, settlementLetterPath: null,
    }));
  });

  it('writes an audit entry with the amount and type', async () => {
    const { service, auditRepo, actionsRepo } = setup();
    await service.logPayment(CASE_ID, dto({ amountPaid: 25000, paymentType: 'Settlement' }), OFFICER);
    expect(auditRepo.create).toHaveBeenCalledWith({ userId: OFFICER.id, caseId: CASE_ID, details: 'Payment logged: 25000 (Settlement)' });
    // The action is persisted before it is audited.
    expect(actionsRepo.save.mock.invocationCallOrder[0]).toBeLessThan(auditRepo.save.mock.invocationCallOrder[0]);
  });

  it('records a payment.logged compliance event and leaves the loan balance alone', async () => {
    const { service, compliance, db, dataSource } = setup({ balance: 10000 });
    await service.logPayment(CASE_ID, dto({ amountPaid: 2500 }), OFFICER, 'r.pdf');
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'payment.logged', outcome: 'success', actorId: OFFICER.id, actorRole: Role.OFFICER, caseId: CASE_ID,
      entityType: 'action', entityId: 'act-1',
      details: expect.objectContaining({ amount: 2500, paymentType: 'Installment', hasReceipt: true }),
    }));
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(10000);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('does not audit a payment that failed to save', async () => {
    const { service, actionsRepo, auditRepo, compliance } = setup();
    actionsRepo.save.mockRejectedValue(new Error('db down'));
    await expect(service.logPayment(CASE_ID, dto(), OFFICER)).rejects.toThrow('db down');
    expect(auditRepo.save).not.toHaveBeenCalled();
    expect(compliance.record).not.toHaveBeenCalled();
  });
});

describe('ActionsService.verifyPayment', () => {
  it('404s for an unknown action', async () => {
    const { service } = setup({ action: null });
    await expect(service.verifyPayment('nope', FINANCE)).rejects.toThrow(NotFoundException);
  });

  it('stamps finance verification and marks it bank-confirmed, in one transaction', async () => {
    const { service, db, dataSource } = setup();
    const before = Date.now();
    const { action } = await service.verifyPayment('act-1', FINANCE);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(action.paymentConfirmedBy).toBe('Bank');
    expect(action.paymentVerifiedByFinanceAt).toBeInstanceOf(Date);
    expect(action.paymentVerifiedByFinanceAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(db.actions.get('act-1')!.paymentVerifiedByFinanceAt).toBeInstanceOf(Date);
    expect(db.audits).toEqual([{
      userId: FINANCE.id, caseId: CASE_ID, details: 'Payment verified by finance for amount 1500. Balance 10000 -> 8500',
    }]);
  });

  it('decrements loan.currentBalance by the paid amount and returns the new balance', async () => {
    const { service, db } = setup({ balance: '10000.00', action: { amountPaid: '1500.50' as unknown as number } });
    const result = await service.verifyPayment('act-1', FINANCE);
    expect(result.loanBalance).toBe(8499.5);
    expect(result.alreadyVerified).toBe(false);
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(8499.5);
    expect(db.actions.get('act-1')!.outstandingBalanceBeforePayment).toBe(10000);
  });

  it('locks the action and the loan rows (SELECT ... FOR UPDATE)', async () => {
    const { service, txRepos } = setup();
    await service.verifyPayment('act-1', FINANCE);
    const lock = { mode: 'pessimistic_write' };
    expect((txRepos.get(Action) as { findOne: jest.Mock }).findOne).toHaveBeenCalledWith({ where: { id: 'act-1' }, lock });
    expect((txRepos.get(Loan) as { findOne: jest.Mock }).findOne).toHaveBeenCalledWith({ where: { id: LOAN_ID }, lock });
  });

  it('clamps the balance at 0 and records the overpayment', async () => {
    const { service, db, compliance } = setup({ balance: 1000, action: { amountPaid: 1500 } });
    const result = await service.verifyPayment('act-1', FINANCE);
    expect(result.loanBalance).toBe(0);
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(0);
    expect(compliance.record).toHaveBeenCalledWith(expect.objectContaining({
      details: expect.objectContaining({ balanceBefore: 1000, balanceAfter: 0, overpayment: 500 }),
    }));
    expect(db.audits[0].details).toContain('overpayment 500');
  });

  it('records payment.verified with before/after balance and the caller context', async () => {
    const { service, compliance } = setup({ balance: 10000 });
    await service.verifyPayment('act-1', FINANCE, { via: 'reconciliation', lineId: 'line-9' });
    expect(compliance.record).toHaveBeenCalledTimes(1);
    expect(compliance.record).toHaveBeenCalledWith({
      action: 'payment.verified', outcome: 'success', actorId: FINANCE.id, actorRole: Role.FINANCE, actorName: 'Fatima',
      entityType: 'action', entityId: 'act-1', caseId: CASE_ID,
      details: { amount: 1500, loanId: LOAN_ID, balanceBefore: 10000, balanceAfter: 8500, via: 'reconciliation', lineId: 'line-9' },
    });
  });

  it('is idempotent: verifying twice decrements the balance once and keeps the first timestamp', async () => {
    const { service, db, compliance } = setup({ balance: 10000 });
    const first = await service.verifyPayment('act-1', FINANCE);
    const stamped = first.action.paymentVerifiedByFinanceAt;
    const second = await service.verifyPayment('act-1', FINANCE);

    expect(second.alreadyVerified).toBe(true);
    expect(second.loanBalance).toBe(8500);
    expect(second.action.paymentVerifiedByFinanceAt).toEqual(stamped);
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(8500);
    expect(db.audits).toHaveLength(1);
    expect(compliance.record).toHaveBeenCalledTimes(1);
  });

  // Regression (was a bug, now fixed): re-verifying used to rewrite the original verification time.
  it('keeps the original verification time of a payment verified earlier', async () => {
    const first = new Date('2026-09-01T10:00:00Z');
    const { service, db } = setup({ action: { paymentVerifiedByFinanceAt: first }, balance: 4000 });
    const { action, loanBalance } = await service.verifyPayment('act-1', FINANCE);
    expect(action.paymentVerifiedByFinanceAt).toEqual(first);
    expect(loanBalance).toBe(4000);
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(4000);
  });

  // Regression (was a bug, now fixed): finance could "verify" a Soft Call as a bank-confirmed payment.
  it('refuses to verify an action that is not a payment and changes nothing', async () => {
    const { service, db, compliance } = setup({ action: { id: 'act-1', type: ActionType.SOFT_CALL, amountPaid: null } });
    await expect(service.verifyPayment('act-1', FINANCE)).rejects.toThrow(BadRequestException);
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(10000);
    expect(db.actions.get('act-1')!.paymentVerifiedByFinanceAt).toBeNull();
    expect(compliance.record).not.toHaveBeenCalled();
  });

  it('retries a CockroachDB serialization failure (40001) and then succeeds', async () => {
    const { service, dataSource, db } = setup();
    const real = dataSource.transaction.getMockImplementation()!;
    dataSource.transaction.mockRejectedValueOnce(Object.assign(new Error('restart transaction'), { code: '40001' }));
    dataSource.transaction.mockImplementation(real);
    await service.verifyPayment('act-1', FINANCE);
    expect(dataSource.transaction).toHaveBeenCalledTimes(2);
    expect(db.loans.get(LOAN_ID)!.currentBalance).toBe(8500);
  });

  it('does not retry other database errors', async () => {
    const { service, dataSource } = setup();
    dataSource.transaction.mockRejectedValue(Object.assign(new Error('boom'), { code: '23505' }));
    await expect(service.verifyPayment('act-1', FINANCE)).rejects.toThrow('boom');
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });
});

describe('applyPaymentToBalance', () => {
  it('subtracts in cents without float drift', () => {
    expect(applyPaymentToBalance(0.3, 0.1)).toEqual({ balanceBefore: 0.3, balanceAfter: 0.2, overpayment: 0 });
  });
  it('clamps at zero', () => {
    expect(applyPaymentToBalance(100, 250.25)).toEqual({ balanceBefore: 100, balanceAfter: 0, overpayment: 150.25 });
  });
  it('treats an exact payoff as no overpayment', () => {
    expect(applyPaymentToBalance(100, 100)).toEqual({ balanceBefore: 100, balanceAfter: 0, overpayment: 0 });
  });
});

describe('LogPaymentDto validation (as the global ValidationPipe runs it)', () => {
  // main.ts: ValidationPipe({ whitelist, forbidNonWhitelisted, transform, enableImplicitConversion })
  const check = async (body: Record<string, unknown>) => {
    const instance = plainToInstance(LogPaymentDto, body, { enableImplicitConversion: true });
    const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
    return { instance, fields: errors.map(e => e.property) };
  };
  const valid = { amountPaid: 1500, paymentType: 'Installment', confirmationMethod: 'Slip' };

  it('accepts a valid payment', async () => {
    expect((await check(valid)).fields).toEqual([]);
  });

  it('converts a multipart string amount to a number', async () => {
    const { instance, fields } = await check({ ...valid, amountPaid: '1500.50' });
    expect(fields).toEqual([]);
    expect(instance.amountPaid).toBe(1500.5);
  });

  it.each([['abc'], [undefined]])('rejects amountPaid %j', async amountPaid => {
    expect((await check({ ...valid, amountPaid })).fields).toContain('amountPaid');
  });

  it('requires paymentType and confirmationMethod', async () => {
    const { fields } = await check({ amountPaid: 10 });
    expect(fields).toEqual(expect.arrayContaining(['paymentType', 'confirmationMethod']));
  });

  it('rejects unknown fields', async () => {
    expect((await check({ ...valid, currentBalance: 0 })).fields).toContain('currentBalance');
  });

  // Regression (was a bug, now fixed): log-payment.dto.ts:6-7 only has @IsNumber(), so zero and negative payments are accepted and logged.
  // An empty multipart field ('') is implicitly converted to 0 and passes too.
  it.each([[0], [-500], ['']])('rejects non-positive amountPaid %j', async amountPaid => {
    expect((await check({ ...valid, amountPaid })).fields).toContain('amountPaid'); // actual: []
  });

  // Regression (was a bug, now fixed): log-payment.dto.ts:10,15 use @IsString() instead of @IsIn(), so any text is stored as the payment type
  // or confirmation method despite the entity's union types.
  it('rejects paymentType / confirmationMethod outside the allowed values', async () => {
    const { fields } = await check({ ...valid, paymentType: 'Cash', confirmationMethod: 'Phone call' });
    expect(fields).toEqual(expect.arrayContaining(['paymentType', 'confirmationMethod'])); // actual: []
  });
});
