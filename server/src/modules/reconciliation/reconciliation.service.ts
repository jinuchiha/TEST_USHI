import {
  BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { BankStatement } from './entities/bank-statement.entity';
import { BankStatementLine, LineCandidate, LineStatus } from './entities/bank-statement-line.entity';
import { detectStatementColumns, missingStatementColumns, parseStatementRows, ParsedStatementLine } from './statement-parser';
import { matchStatement, PaymentCandidateInput, AUTO_MATCH_SCORE, SUGGEST_SCORE, DATE_WINDOW_DAYS } from './matching-engine';
import { CasesImportService } from '../cases/cases-import.service';
import { ActionsService, Actor } from '../actions/actions.service';
import { Action } from '../actions/entities/action.entity';
import { Case } from '../cases/entities/case.entity';
import { Loan } from '../loans/entities/loan.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { ComplianceService } from '../compliance/compliance.service';
import { ActionType } from '../../common/enums';

/** A 20MB CSV could hold ~200k rows; matching is O(lines x payments), so cap one statement. */
export const MAX_STATEMENT_LINES = 20_000;
/** Only payments logged within this many days of the statement period are considered. */
const CANDIDATE_WINDOW_DAYS = 60;
const INSERT_CHUNK = 500;
const UNIQUE_VIOLATION = '23505';
const CLAIMED_STATUSES: LineStatus[] = ['auto_matched', 'confirmed'];

export interface StatementSummary {
  lines: number;
  autoMatched: number;
  suggested: number;
  unmatched: number;
  confirmed: number;
  ignored: number;
  totalAmount: number;
  autoMatchedAmount: number;
  suggestedAmount: number;
  unmatchedAmount: number;
  confirmedAmount: number;
  /** auto-matched + confirmed. */
  matchedAmount: number;
}

export interface PaymentRow {
  actionId: string;
  caseId: string;
  amount: number;
  loggedAt: string;
  attributionDate: string | null;
  officerId: string | null;
  accountNumber: string | null;
  cif: string | null;
  debtorName: string | null;
  currency: string | null;
}

export interface UploadInput {
  buffer: Buffer;
  originalname: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** pg parses DATE into a local-midnight Date and TIMESTAMPTZ into a Date; strings pass through. */
function dateOnly(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) return `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`;
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function shiftDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function summarize(rows: { status: string; count: number; amount: number }[]): StatementSummary {
  const s: StatementSummary = {
    lines: 0, autoMatched: 0, suggested: 0, unmatched: 0, confirmed: 0, ignored: 0,
    totalAmount: 0, autoMatchedAmount: 0, suggestedAmount: 0, unmatchedAmount: 0, confirmedAmount: 0, matchedAmount: 0,
  };
  const key: Record<string, [keyof StatementSummary, keyof StatementSummary | null]> = {
    auto_matched: ['autoMatched', 'autoMatchedAmount'],
    suggested: ['suggested', 'suggestedAmount'],
    unmatched: ['unmatched', 'unmatchedAmount'],
    confirmed: ['confirmed', 'confirmedAmount'],
    ignored: ['ignored', null],
  };
  for (const r of rows) {
    const [countKey, amountKey] = key[r.status] ?? [null, null];
    s.lines += r.count;
    s.totalAmount += r.amount;
    if (countKey) s[countKey] += r.count;
    if (amountKey) s[amountKey] += r.amount;
  }
  s.matchedAmount = s.autoMatchedAmount + s.confirmedAmount;
  for (const k of Object.keys(s) as (keyof StatementSummary)[]) s[k] = round2(s[k]);
  return s;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const errorCode = (err: unknown) =>
  (err as { code?: string })?.code ?? (err as { driverError?: { code?: string } })?.driverError?.code;

/**
 * Payment reconciliation: Finance uploads the collection account's bank statement, the engine
 * proposes which logged payments each credit line settles, and a human confirms. Confirming goes
 * through ActionsService.verifyPayment, the only path that moves loan.currentBalance.
 */
@Injectable()
export class ReconciliationService implements OnModuleInit {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    @InjectRepository(BankStatement) private statementsRepo: Repository<BankStatement>,
    @InjectRepository(BankStatementLine) private linesRepo: Repository<BankStatementLine>,
    @InjectRepository(Action) private actionsRepo: Repository<Action>,
    private importService: CasesImportService,
    private actionsService: ActionsService,
    private compliance: ComplianceService,
    private dataSource: DataSource,
  ) {}

  async onModuleInit() {
    try {
      await this.ensureTables();
    } catch (err) {
      this.logger.error('Could not create bank statement tables; reconciliation disabled', err as Error);
    }
  }

  /** Migrations here are hand-run scripts, so the tables provision themselves (idempotent, CockroachDB-safe). */
  private async ensureTables() {
    await this.dataSource.query(`
      CREATE TABLE IF NOT EXISTS bank_statements (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "fileName" VARCHAR(255) NOT NULL,
        "uploadedBy" UUID NOT NULL,
        "uploadedByName" VARCHAR(255),
        "lineCount" INT NOT NULL,
        "skippedRows" INT NOT NULL DEFAULT 0,
        "creditTotal" DECIMAL(16,2) NOT NULL DEFAULT 0,
        "periodFrom" DATE,
        "periodTo" DATE,
        "mapping" JSONB NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    await this.dataSource.query(`
      CREATE TABLE IF NOT EXISTS bank_statement_lines (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "statementId" UUID NOT NULL REFERENCES bank_statements ("id") ON DELETE CASCADE,
        "lineNo" INT NOT NULL,
        "txnDate" DATE,
        "amount" DECIMAL(14,2) NOT NULL,
        "currency" VARCHAR(3),
        "reference" TEXT NOT NULL DEFAULT '',
        "accountRef" VARCHAR(255),
        "raw" JSONB NOT NULL,
        "matchStatus" VARCHAR(16) NOT NULL DEFAULT 'unmatched'
          CHECK ("matchStatus" IN ('unmatched', 'auto_matched', 'suggested', 'confirmed', 'ignored')),
        "matchedActionId" UUID,
        "matchScore" INT,
        "matchReason" TEXT,
        "candidates" JSONB,
        "resolvedBy" UUID,
        "resolvedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_bank_lines_statement ON bank_statement_lines ("statementId", "lineNo")`);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_bank_lines_action ON bank_statement_lines ("matchedActionId")`);
    // Last line of defence: one logged payment can be confirmed against one bank line only.
    await this.dataSource.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_lines_confirmed_action ON bank_statement_lines ("matchedActionId") WHERE "matchStatus" = 'confirmed'`,
    );
  }

  // ── Upload ────────────────────────────────────────────────────────────────

  async uploadStatement(file: UploadInput, mappingOverride: Record<string, string> | null, actor: Actor) {
    const { headers, rows } = this.importService.parseCsv(file.buffer.toString('utf-8'));
    if (rows.length > MAX_STATEMENT_LINES) {
      throw new BadRequestException(`Statement has ${rows.length} rows; split it into files of at most ${MAX_STATEMENT_LINES}`);
    }
    const mapping = detectStatementColumns(headers, mappingOverride);
    const missing = missingStatementColumns(mapping);
    if (missing.length) {
      throw new BadRequestException(`Map these columns first: ${missing.join(', ')}. Columns in the file: ${headers.join(', ')}`);
    }
    const parsed = parseStatementRows(rows, mapping);
    if (!parsed.lines.length) throw new BadRequestException('No credit lines found in this statement');

    const payments = await this.openPayments(parsed.periodFrom, parsed.periodTo, CANDIDATE_WINDOW_DAYS);
    const byAction = new Map(payments.map(p => [p.actionId, p]));
    const results = new Map(matchStatement(parsed.lines.map(toEngineLine), payments.map(toEngineCandidate)).map(r => [r.key, r]));

    const statementId = await this.dataSource.transaction(async manager => {
      const statement = await manager.getRepository(BankStatement).save(manager.getRepository(BankStatement).create({
        fileName: file.originalname.slice(0, 255),
        uploadedBy: actor.id,
        uploadedByName: actor.name ?? null,
        lineCount: parsed.lines.length,
        skippedRows: parsed.skippedRows,
        creditTotal: parsed.creditTotal,
        periodFrom: parsed.periodFrom,
        periodTo: parsed.periodTo,
        mapping: mapping as Record<string, string>,
      }));
      const lineRows = parsed.lines.map(line => {
        const r = results.get(line.lineNo)!;
        return {
          statementId: statement.id,
          lineNo: line.lineNo,
          txnDate: line.txnDate,
          amount: line.amount,
          currency: line.currency,
          reference: line.reference,
          accountRef: line.accountRef,
          raw: line.raw,
          matchStatus: r.status,
          matchedActionId: r.matchedActionId,
          matchScore: r.score,
          matchReason: r.reason,
          candidates: r.candidates.map(c => snapshot(c, byAction.get(c.actionId)!)),
        };
      });
      for (let i = 0; i < lineRows.length; i += INSERT_CHUNK) {
        await manager.getRepository(BankStatementLine).insert(lineRows.slice(i, i + INSERT_CHUNK) as never);
      }
      return statement.id;
    });

    const counts = [...results.values()].reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
    await this.compliance.record({
      action: 'reconciliation.statement.uploaded',
      outcome: 'success',
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name ?? null,
      entityType: 'bank_statement',
      entityId: statementId,
      details: {
        fileName: file.originalname, lines: parsed.lines.length, skippedRows: parsed.skippedRows, creditTotal: parsed.creditTotal,
        periodFrom: parsed.periodFrom, periodTo: parsed.periodTo, candidates: payments.length, mapping, ...counts,
        thresholds: { autoMatch: AUTO_MATCH_SCORE, suggest: SUGGEST_SCORE, dateWindowDays: DATE_WINDOW_DAYS },
      },
    });
    return this.getStatement(statementId);
  }

  // ── Read ──────────────────────────────────────────────────────────────────

  async listStatements() {
    const statements = await this.statementsRepo.find({ order: { createdAt: 'DESC' }, take: 100 });
    if (!statements.length) return [];
    const raw: { statementId: string; status: string; count: string; amount: string }[] = await this.linesRepo
      .createQueryBuilder('l')
      .select('l.statementId', 'statementId')
      .addSelect('l.matchStatus', 'status')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(l.amount), 0)', 'amount')
      .where('l.statementId IN (:...ids)', { ids: statements.map(s => s.id) })
      .groupBy('l.statementId')
      .addGroupBy('l.matchStatus')
      .getRawMany();
    return statements.map(s => ({
      ...s,
      summary: summarize(raw.filter(r => r.statementId === s.id).map(r => ({ status: r.status, count: Number(r.count), amount: Number(r.amount) }))),
    }));
  }

  async getStatement(id: string) {
    const statement = await this.statementsRepo.findOne({ where: { id } });
    if (!statement) throw new NotFoundException('Statement not found');
    const lines = await this.linesRepo.find({ where: { statementId: id }, order: { lineNo: 'ASC' } });
    const summary = summarize(lines.map(l => ({ status: l.matchStatus, count: 1, amount: Number(l.amount) })));

    // Payments officers logged in the statement period that no line accounts for: chase or query the bank.
    // openPayments already drops payments claimed (auto-matched / confirmed) by any line. A payment that is
    // only a suggestion on some line is still listed, flagged with that line so Finance can look there first.
    let missingPayments: (PaymentRow & { suggestedOnLine: number | null })[] = [];
    if (statement.periodFrom && statement.periodTo) {
      const suggestedOn = new Map<string, number>();
      for (const l of lines) {
        if (l.matchStatus !== 'suggested') continue;
        for (const c of l.candidates ?? []) if (!suggestedOn.has(c.actionId)) suggestedOn.set(c.actionId, l.lineNo);
      }
      const open = await this.openPayments(dateOnly(statement.periodFrom), dateOnly(statement.periodTo), 0);
      missingPayments = open.map(p => ({ ...p, suggestedOnLine: suggestedOn.get(p.actionId) ?? null }));
    }
    const missingAmount = round2(missingPayments.reduce((sum, p) => sum + p.amount, 0));
    return { statement, summary, lines, missingPayments, missingAmount };
  }

  // ── Resolve ───────────────────────────────────────────────────────────────

  /** Confirm a line against a payment: verifies the payment (balance moves once) and marks the line confirmed. */
  async confirmLine(lineId: string, actionId: string, actor: Actor) {
    if (!actionId) throw new BadRequestException('actionId is required');
    const line = await this.linesRepo.findOne({ where: { id: lineId } });
    if (!line) throw new NotFoundException('Statement line not found');
    if (line.matchStatus === 'confirmed') {
      if (line.matchedActionId === actionId) return { line, loanBalance: null, alreadyConfirmed: true };
      throw new ConflictException('This line is already confirmed against another payment');
    }
    const clash = await this.linesRepo.findOne({ where: { matchedActionId: actionId, matchStatus: In(CLAIMED_STATUSES) } });
    if (clash && clash.id !== line.id) {
      throw new ConflictException(`That payment is already ${clash.matchStatus === 'confirmed' ? 'confirmed' : 'auto-matched'} on line ${clash.lineNo}${clash.statementId === line.statementId ? '' : ' of another statement'}`);
    }

    // Verify first: if the line update below fails, pressing Confirm again is safe (verification is idempotent).
    const verified = await this.actionsService.verifyPayment(actionId, actor, {
      via: 'reconciliation', statementId: line.statementId, lineId: line.id, lineNo: line.lineNo, bankAmount: Number(line.amount),
    });
    const previousStatus = line.matchStatus;
    const updated: BankStatementLine = {
      ...line,
      matchStatus: 'confirmed',
      matchedActionId: actionId,
      matchReason: line.matchedActionId === actionId && line.matchReason ? line.matchReason : `Confirmed manually by ${actor.name ?? actor.id}`,
      resolvedBy: actor.id,
      resolvedAt: new Date(),
    };
    try {
      await this.linesRepo.save(updated);
    } catch (err) {
      if (errorCode(err) === UNIQUE_VIOLATION) throw new ConflictException('That payment was just confirmed on another line');
      throw err;
    }

    const paymentAmount = Number(verified.action.amountPaid);
    await this.compliance.record({
      action: 'reconciliation.line.confirmed',
      outcome: 'success',
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name ?? null,
      entityType: 'bank_statement_line',
      entityId: line.id,
      caseId: verified.action.caseId,
      details: {
        statementId: line.statementId, lineNo: line.lineNo, actionId, previousStatus,
        bankAmount: Number(line.amount), paymentAmount,
        ...(Math.round(paymentAmount * 100) !== Math.round(Number(line.amount) * 100) ? { amountMismatch: true } : {}),
        alreadyVerified: verified.alreadyVerified, loanBalance: verified.loanBalance,
      },
    });
    return { line: updated, loanBalance: verified.loanBalance, alreadyConfirmed: false };
  }

  async ignoreLine(lineId: string, actor: Actor) {
    const line = await this.linesRepo.findOne({ where: { id: lineId } });
    if (!line) throw new NotFoundException('Statement line not found');
    if (line.matchStatus === 'confirmed') {
      throw new BadRequestException('A confirmed line cannot be ignored: its payment is already verified');
    }
    if (line.matchStatus === 'ignored') return line;
    const updated: BankStatementLine = {
      ...line, matchStatus: 'ignored', matchedActionId: null, resolvedBy: actor.id, resolvedAt: new Date(),
    };
    await this.linesRepo.save(updated);
    await this.compliance.record({
      action: 'reconciliation.line.ignored',
      outcome: 'success',
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name ?? null,
      entityType: 'bank_statement_line',
      entityId: line.id,
      details: { statementId: line.statementId, lineNo: line.lineNo, amount: Number(line.amount), previousStatus: line.matchStatus, releasedActionId: line.matchedActionId },
    });
    return updated;
  }

  /** The human step for auto-matches: confirm each one through the same path as a manual confirm. */
  async confirmAutoMatched(statementId: string, actor: Actor) {
    const statement = await this.statementsRepo.findOne({ where: { id: statementId } });
    if (!statement) throw new NotFoundException('Statement not found');
    const lines = await this.linesRepo.find({ where: { statementId, matchStatus: 'auto_matched' }, order: { lineNo: 'ASC' } });
    let confirmed = 0;
    let confirmedAmount = 0;
    const failed: { lineId: string; lineNo: number; error: string }[] = [];
    for (const line of lines) {
      try {
        await this.confirmLine(line.id, line.matchedActionId!, actor);
        confirmed++;
        confirmedAmount += Number(line.amount);
      } catch (err) {
        failed.push({ lineId: line.id, lineNo: line.lineNo, error: errorMessage(err) });
      }
    }
    await this.compliance.record({
      action: 'reconciliation.statement.auto_confirmed',
      outcome: failed.length && !confirmed ? 'failed' : 'success',
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name ?? null,
      entityType: 'bank_statement',
      entityId: statementId,
      details: { confirmed, confirmedAmount: round2(confirmedAmount), failed },
    });
    return { confirmed, confirmedAmount: round2(confirmedAmount), failed, detail: await this.getStatement(statementId) };
  }

  // ── Payments ──────────────────────────────────────────────────────────────

  /** Actions already claimed by a line (auto-matched or confirmed) on any statement. */
  private async claimedActionIds(): Promise<Set<string>> {
    const rows = await this.linesRepo.find({ select: { matchedActionId: true }, where: { matchStatus: In(CLAIMED_STATUSES) } });
    return new Set(rows.map(r => r.matchedActionId).filter((id): id is string => !!id));
  }

  /**
   * Unverified logged payments (not claimed by any statement line), optionally limited to those whose
   * attribution/logged date falls in [from - padDays, to + padDays].
   */
  private async openPayments(from: string | null, to: string | null, padDays: number): Promise<PaymentRow[]> {
    const qb = this.actionsRepo
      .createQueryBuilder('a')
      .innerJoin(Case, 'c', 'c.id = a.caseId')
      .innerJoin(Loan, 'l', 'l.id = c.loanId')
      .innerJoin(Debtor, 'd', 'd.id = c.debtorId')
      .select('a.id', 'actionId')
      .addSelect('a.caseId', 'caseId')
      .addSelect('a.amountPaid', 'amount')
      .addSelect('a.createdAt', 'loggedAt')
      .addSelect('a.attributionDate', 'attributionDate')
      .addSelect('a.officerId', 'officerId')
      .addSelect('l.accountNumber', 'accountNumber')
      .addSelect('l.cif', 'cif')
      .addSelect('l.currency', 'currency')
      .addSelect('d.name', 'debtorName')
      .where('a.type = :type', { type: ActionType.PAYMENT_RECEIVED })
      .andWhere('a.paymentVerifiedByFinanceAt IS NULL');
    if (from) qb.andWhere('COALESCE(a.attributionDate, CAST(a.createdAt AS DATE)) >= :from', { from: shiftDays(from, -padDays) });
    if (to) qb.andWhere('COALESCE(a.attributionDate, CAST(a.createdAt AS DATE)) <= :to', { to: shiftDays(to, padDays) });
    const [raw, claimed] = await Promise.all([qb.orderBy('a.createdAt', 'DESC').getRawMany(), this.claimedActionIds()]);
    return raw
      .filter(r => !claimed.has(r.actionId))
      .map(r => ({
        actionId: r.actionId,
        caseId: r.caseId,
        amount: Number(r.amount) || 0,
        loggedAt: r.loggedAt instanceof Date ? r.loggedAt.toISOString() : String(r.loggedAt),
        attributionDate: dateOnly(r.attributionDate),
        officerId: r.officerId ?? null,
        accountNumber: r.accountNumber ?? null,
        cif: r.cif ?? null,
        debtorName: r.debtorName ?? null,
        currency: r.currency ?? null,
      }));
  }
}

function toEngineLine(line: ParsedStatementLine) {
  return { key: line.lineNo, amount: line.amount, txnDate: line.txnDate, text: line.reference, accountRef: line.accountRef };
}

function toEngineCandidate(p: PaymentRow): PaymentCandidateInput {
  return {
    actionId: p.actionId, caseId: p.caseId, amount: p.amount, loggedAt: p.loggedAt, attributionDate: p.attributionDate,
    accountNumber: p.accountNumber, cif: p.cif, debtorName: p.debtorName,
  };
}

function snapshot(c: { actionId: string; caseId: string; score: number; reasons: string[] }, p: PaymentRow): LineCandidate {
  return {
    actionId: c.actionId, caseId: c.caseId, score: c.score, reasons: c.reasons, amount: p.amount,
    debtorName: p.debtorName, accountNumber: p.accountNumber, loggedAt: p.loggedAt, officerId: p.officerId,
  };
}
