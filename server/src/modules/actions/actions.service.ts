import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Action } from './entities/action.entity';
import { CreateActionDto } from './dto/create-action.dto';
import { LogPaymentDto } from './dto/log-payment.dto';
import { ActionType, Role } from '../../common/enums';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Case } from '../cases/entities/case.entity';
import { Loan } from '../loans/entities/loan.entity';
import { decrementLoanBalance, LoanBalanceChange } from '../loans/loans.service';
import { ComplianceService } from '../compliance/compliance.service';

/** The authenticated user as the JWT strategy puts it on the request. */
export interface Actor {
  id: string;
  role: string;
  name?: string | null;
}

/** read: view a case's history. write: log calls, notes and payments on it. */
export type CaseAccessMode = 'read' | 'write';

export interface VerifyPaymentResult {
  action: Action;
  /** loan.currentBalance after this call (unchanged when the payment was already verified). */
  loanBalance: number;
  alreadyVerified: boolean;
}

/** Extra context recorded with the verification (e.g. which bank-statement line confirmed it). */
export type VerifyContext = Record<string, unknown>;

const ANY_CASE_ROLES = new Set<string>([Role.MANAGER, Role.ADMIN, Role.CEO]);
/** CockroachDB (SERIALIZABLE) aborts conflicting transactions with 40001 and expects the client to retry. */
const SERIALIZATION_FAILURE = '40001';
const MAX_TX_ATTEMPTS = 3;

@Injectable()
export class ActionsService {
  constructor(
    @InjectRepository(Action)
    private actionsRepo: Repository<Action>,
    @InjectRepository(AuditLog)
    private auditRepo: Repository<AuditLog>,
    @InjectRepository(Case)
    private casesRepo: Repository<Case>,
    private dataSource: DataSource,
    private compliance: ComplianceService,
  ) {}

  /**
   * Officers may only touch cases assigned to them. Manager / Admin / CEO may act on any case;
   * Finance may read any case but never create actions or log payments (it verifies them instead).
   */
  async assertCaseAccess(caseId: string, user: Actor, mode: CaseAccessMode): Promise<Case> {
    const kase = await this.casesRepo.findOne({ where: { id: caseId } });
    if (!kase) throw new NotFoundException('Case not found');
    if (ANY_CASE_ROLES.has(user.role)) return kase;
    if (user.role === Role.FINANCE) {
      if (mode === 'read') return kase;
      throw new ForbiddenException('Finance can view case history and verify payments, not log actions');
    }
    if (user.role === Role.OFFICER && kase.assignedOfficerId === user.id) return kase;
    throw new ForbiddenException('This case is not assigned to you');
  }

  async findByCaseId(caseId: string): Promise<Action[]> {
    return this.actionsRepo.find({
      where: { caseId },
      order: { createdAt: 'DESC' },
    });
  }

  async createAction(caseId: string, dto: CreateActionDto, officerId: string): Promise<Action> {
    const action = this.actionsRepo.create({
      caseId,
      type: dto.type,
      officerId,
      notes: dto.notes || null,
      nextFollowUp: dto.nextFollowUp ? new Date(dto.nextFollowUp) : null,
      promisedAmount: dto.promisedAmount || null,
      promisedDate: dto.promisedDate || null,
    });
    const saved = await this.actionsRepo.save(action);

    await this.auditRepo.save(
      this.auditRepo.create({
        userId: officerId,
        caseId,
        details: `Action: ${dto.type}${dto.notes ? ' - ' + dto.notes : ''}`,
      }),
    );

    return saved;
  }

  /**
   * Record a payment the officer reports. The loan balance is NOT touched here: it only moves when
   * Finance verifies the payment against the bank (verifyPayment).
   */
  async logPayment(
    caseId: string,
    dto: LogPaymentDto,
    actor: Actor,
    receiptPath?: string,
    settlementLetterPath?: string,
  ): Promise<Action> {
    const action = this.actionsRepo.create({
      caseId,
      type: ActionType.PAYMENT_RECEIVED,
      officerId: actor.id,
      notes: dto.notes || null,
      amountPaid: dto.amountPaid,
      paymentType: dto.paymentType,
      confirmationMethod: dto.confirmationMethod,
      attributionDate: dto.attributionDate || null,
      receiptPath: receiptPath || null,
      settlementLetterPath: settlementLetterPath || null,
      paymentConfirmedBy: 'User',
    });
    const saved = await this.actionsRepo.save(action);

    await this.auditRepo.save(
      this.auditRepo.create({
        userId: actor.id,
        caseId,
        details: `Payment logged: ${dto.amountPaid} (${dto.paymentType})`,
      }),
    );

    await this.compliance.record({
      action: 'payment.logged',
      outcome: 'success',
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name ?? null,
      entityType: 'action',
      entityId: saved.id,
      caseId,
      details: {
        amount: Number(dto.amountPaid),
        paymentType: dto.paymentType,
        confirmationMethod: dto.confirmationMethod,
        attributionDate: dto.attributionDate ?? null,
        hasReceipt: !!receiptPath,
        balanceEffect: 'none until verified by finance',
      },
    });

    return saved;
  }

  /**
   * Finance confirms a logged payment reached the bank. In ONE transaction: lock the action, lock the
   * loan, decrement loan.currentBalance by amountPaid (clamped at 0), stamp the verification and audit.
   * Idempotent: an already-verified payment is returned as-is and the balance is not decremented again.
   * Every caller that moves money on verification (the verify endpoint, bank reconciliation) goes here.
   */
  async verifyPayment(actionId: string, actor: Actor, context: VerifyContext = {}): Promise<VerifyPaymentResult> {
    const outcome = await this.inTransaction(manager => this.verifyInTx(manager, actionId, actor));
    if (!outcome.alreadyVerified && outcome.change) {
      const { change } = outcome;
      await this.compliance.record({
        action: 'payment.verified',
        outcome: 'success',
        actorId: actor.id,
        actorRole: actor.role,
        actorName: actor.name ?? null,
        entityType: 'action',
        entityId: actionId,
        caseId: outcome.action.caseId,
        details: {
          amount: Number(outcome.action.amountPaid),
          loanId: change.loanId,
          balanceBefore: change.balanceBefore,
          balanceAfter: change.balanceAfter,
          ...(change.overpayment > 0 ? { overpayment: change.overpayment } : {}),
          ...context,
        },
      });
    }
    return { action: outcome.action, loanBalance: outcome.loanBalance, alreadyVerified: outcome.alreadyVerified };
  }

  private async verifyInTx(manager: EntityManager, actionId: string, actor: Actor) {
    const actions = manager.getRepository(Action);
    const action = await actions.findOne({ where: { id: actionId }, lock: { mode: 'pessimistic_write' } });
    if (!action) throw new NotFoundException('Action not found');
    if (action.type !== ActionType.PAYMENT_RECEIVED) {
      throw new BadRequestException('Only payment actions can be verified');
    }
    const kase = await manager.getRepository(Case).findOne({ where: { id: action.caseId } });
    if (!kase) throw new NotFoundException('Case not found for this payment');

    // Idempotent: a second click keeps the original verification time, writes no audit entry and
    // never decrements the balance twice.
    if (action.paymentVerifiedByFinanceAt) {
      const loan = await manager.getRepository(Loan).findOne({ where: { id: kase.loanId } });
      return { action, loanBalance: Number(loan?.currentBalance ?? 0), alreadyVerified: true, change: null };
    }

    const change: LoanBalanceChange = await decrementLoanBalance(manager, kase.loanId, Number(action.amountPaid) || 0);
    const verified = await actions.save({
      ...action,
      paymentVerifiedByFinanceAt: new Date(),
      paymentConfirmedBy: 'Bank' as const,
      outstandingBalanceBeforePayment: action.outstandingBalanceBeforePayment ?? change.balanceBefore,
    });

    const overpaid = change.overpayment > 0 ? ` (overpayment ${change.overpayment}; balance clamped at 0)` : '';
    await manager.getRepository(AuditLog).save(
      manager.getRepository(AuditLog).create({
        userId: actor.id,
        caseId: action.caseId,
        details: `Payment verified by finance for amount ${action.amountPaid}. Balance ${change.balanceBefore} -> ${change.balanceAfter}${overpaid}`,
      }),
    );

    return { action: verified, loanBalance: change.balanceAfter, alreadyVerified: false, change };
  }

  /** Runs fn in a transaction, retrying CockroachDB serialization failures (40001) a few times. */
  private async inTransaction<T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.dataSource.transaction(fn);
      } catch (err) {
        const code = (err as { code?: string; driverError?: { code?: string } })?.code
          ?? (err as { driverError?: { code?: string } })?.driverError?.code;
        if (code !== SERIALIZATION_FAILURE || attempt >= MAX_TX_ATTEMPTS) throw err;
      }
    }
  }
}
