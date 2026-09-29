import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Loan } from './entities/loan.entity';
import { CreateLoanDto } from './dto/create-loan.dto';
import { UpdateLoanDto } from './dto/update-loan.dto';
import { PaginationDto, PaginatedResponse } from '../../common/dto/pagination.dto';

export interface LoanBalanceChange {
  loanId: string;
  balanceBefore: number;
  balanceAfter: number;
  /** Part of the payment above the balance; the balance is clamped at 0 instead of going negative. */
  overpayment: number;
}

const toCents = (n: number) => Math.round((Number(n) || 0) * 100);

/** Pure: balance after a payment, never below 0. Works in cents so float drift cannot leak into the ledger. */
export function applyPaymentToBalance(balance: number, amount: number): Omit<LoanBalanceChange, 'loanId'> {
  const before = toCents(balance);
  const paid = toCents(amount);
  const after = Math.max(0, before - paid);
  return { balanceBefore: before / 100, balanceAfter: after / 100, overpayment: Math.max(0, paid - before) / 100 };
}

/**
 * Decrement loan.currentBalance inside the caller's transaction. The loan row is read with
 * SELECT ... FOR UPDATE, so two verifications of different payments on the same loan serialise
 * instead of one overwriting the other's decrement.
 */
export async function decrementLoanBalance(manager: EntityManager, loanId: string, amount: number): Promise<LoanBalanceChange> {
  const repo = manager.getRepository(Loan);
  const loan = await repo.findOne({ where: { id: loanId }, lock: { mode: 'pessimistic_write' } });
  if (!loan) throw new NotFoundException('Loan not found');
  const change = applyPaymentToBalance(Number(loan.currentBalance), amount);
  await repo.update({ id: loanId }, { currentBalance: change.balanceAfter });
  return { loanId, ...change };
}

@Injectable()
export class LoansService {
  constructor(
    @InjectRepository(Loan)
    private loansRepo: Repository<Loan>,
  ) {}

  async findAll(pagination: PaginationDto): Promise<PaginatedResponse<Loan>> {
    const { page, limit } = pagination;
    const [data, total] = await this.loansRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return new PaginatedResponse(data, total, page, limit);
  }

  async findById(id: string): Promise<Loan> {
    const loan = await this.loansRepo.findOne({ where: { id } });
    if (!loan) throw new NotFoundException('Loan not found');
    return loan;
  }

  async create(dto: CreateLoanDto): Promise<Loan> {
    const loan = this.loansRepo.create(dto);
    return this.loansRepo.save(loan);
  }

  async update(id: string, dto: UpdateLoanDto): Promise<Loan> {
    const loan = await this.findById(id);
    Object.assign(loan, dto);
    return this.loansRepo.save(loan);
  }
}
