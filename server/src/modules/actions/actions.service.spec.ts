import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ActionsService } from './actions.service';
import { Action } from './entities/action.entity';
import { LogPaymentDto } from './dto/log-payment.dto';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { ActionType } from '../../common/enums';

const CASE_ID = 'case-1';
const OFFICER = 'officer-1';
const FINANCE = 'finance-1';

function setup(existing: Partial<Action> | null = null) {
  const actionsRepo = {
    create: jest.fn((x: Partial<Action>) => ({ ...x })),
    save: jest.fn(async (x: Partial<Action>) => ({ id: 'act-1', ...x })),
    findOne: jest.fn(async () => (existing ? { ...existing } : null)),
    find: jest.fn(async () => []),
  };
  const auditRepo = {
    create: jest.fn((x: Partial<AuditLog>) => x),
    save: jest.fn(async (x: Partial<AuditLog>) => x),
  };
  const service = new ActionsService(
    actionsRepo as unknown as Repository<Action>,
    auditRepo as unknown as Repository<AuditLog>,
  );
  return { service, actionsRepo, auditRepo };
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
    }, OFFICER);
    expect(actionsRepo.create).toHaveBeenCalledWith({
      caseId: CASE_ID, type: 'Promise to Pay', officerId: OFFICER, notes: 'Will pay Friday',
      nextFollowUp: new Date('2026-10-03T09:00:00Z'), promisedAmount: 3000, promisedDate: '2026-10-02',
    });
    expect(auditRepo.create).toHaveBeenCalledWith({ userId: OFFICER, caseId: CASE_ID, details: 'Action: Promise to Pay - Will pay Friday' });
  });

  it('stores nulls for the optional fields', async () => {
    const { service, actionsRepo, auditRepo } = setup();
    await service.createAction(CASE_ID, { type: 'Soft Call' }, OFFICER);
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

describe('ActionsService.logPayment', () => {
  it('records a user-confirmed Payment Received action with the paid amount', async () => {
    const { service, actionsRepo } = setup();
    const saved = await service.logPayment(CASE_ID, dto({ notes: 'Paid at branch', attributionDate: '2026-09-01' }), OFFICER, 'r.pdf', 's.pdf');

    expect(actionsRepo.create).toHaveBeenCalledWith({
      caseId: CASE_ID,
      type: ActionType.PAYMENT_RECEIVED,
      officerId: OFFICER,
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
    expect(auditRepo.create).toHaveBeenCalledWith({ userId: OFFICER, caseId: CASE_ID, details: 'Payment logged: 25000 (Settlement)' });
    // The action is persisted before it is audited.
    expect(actionsRepo.save.mock.invocationCallOrder[0]).toBeLessThan(auditRepo.save.mock.invocationCallOrder[0]);
  });

  it('does not audit a payment that failed to save', async () => {
    const { service, actionsRepo, auditRepo } = setup();
    actionsRepo.save.mockRejectedValue(new Error('db down'));
    await expect(service.logPayment(CASE_ID, dto(), OFFICER)).rejects.toThrow('db down');
    expect(auditRepo.save).not.toHaveBeenCalled();
  });

  // Observation: logPayment never touches loan.currentBalance; the O/S is only refreshed by bank-sheet imports
  // (which report differences instead of overwriting). Confirm with the business whether this is intended.
  it.todo('decide whether a verified payment should reduce loan.currentBalance');
});

describe('ActionsService.verifyPayment', () => {
  it('404s for an unknown action', async () => {
    const { service } = setup(null);
    await expect(service.verifyPayment('nope', FINANCE)).rejects.toThrow(NotFoundException);
  });

  it('stamps finance verification and marks it bank-confirmed', async () => {
    const { service, actionsRepo, auditRepo } = setup({
      id: 'act-1', caseId: CASE_ID, type: ActionType.PAYMENT_RECEIVED, amountPaid: 1500, paymentConfirmedBy: 'User',
      paymentVerifiedByFinanceAt: null,
    });
    const before = Date.now();
    const saved = await service.verifyPayment('act-1', FINANCE);

    expect(saved.paymentConfirmedBy).toBe('Bank');
    expect(saved.paymentVerifiedByFinanceAt).toBeInstanceOf(Date);
    expect(saved.paymentVerifiedByFinanceAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(actionsRepo.findOne).toHaveBeenCalledWith({ where: { id: 'act-1' } });
    expect(auditRepo.create).toHaveBeenCalledWith({
      userId: FINANCE, caseId: CASE_ID, details: 'Payment verified by finance for amount 1500',
    });
  });

  // Regression (was a bug, now fixed): actions.service.ts:82-88 verifies any action id, so finance can "verify" a Soft Call as a bank-confirmed payment.
  it('refuses to verify an action that is not a payment', async () => {
    const { service } = setup({ id: 'act-2', caseId: CASE_ID, type: ActionType.SOFT_CALL, amountPaid: null });
    await expect(service.verifyPayment('act-2', FINANCE)).rejects.toThrow(); // actual: resolves, confirmedBy 'Bank'
  });

  // Regression (was a bug, now fixed): actions.service.ts:86 overwrites paymentVerifiedByFinanceAt on every call, so re-verifying rewrites the
  // original verification time and adds a second audit entry.
  it('keeps the original verification time when verified twice', async () => {
    const first = new Date('2026-09-01T10:00:00Z');
    const { service } = setup({ id: 'act-1', caseId: CASE_ID, type: ActionType.PAYMENT_RECEIVED, paymentVerifiedByFinanceAt: first });
    const saved = await service.verifyPayment('act-1', FINANCE);
    expect(saved.paymentVerifiedByFinanceAt).toEqual(first); // actual: now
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
