import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';
import { numeric } from './numeric.transformer';

export const LINE_STATUSES = ['unmatched', 'auto_matched', 'suggested', 'confirmed', 'ignored'] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];

/** Snapshot of a candidate payment at match time (display only; confirm re-checks the live action). */
export interface LineCandidate {
  actionId: string;
  caseId: string;
  score: number;
  reasons: string[];
  amount: number;
  debtorName: string | null;
  accountNumber: string | null;
  loggedAt: string;
  officerId: string | null;
}

@Entity('bank_statement_lines')
export class BankStatementLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  statementId: string;

  @Column({ type: 'int' })
  lineNo: number;

  @Column({ type: 'date', nullable: true })
  txnDate: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, transformer: numeric })
  amount: number;

  @Column({ type: 'varchar', length: 3, nullable: true })
  currency: string | null;

  @Column({ type: 'text' })
  reference: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  accountRef: string | null;

  @Column({ type: 'jsonb' })
  raw: Record<string, string>;

  @Column({ type: 'varchar', length: 16 })
  matchStatus: LineStatus;

  @Column({ type: 'uuid', nullable: true })
  matchedActionId: string | null;

  @Column({ type: 'int', nullable: true })
  matchScore: number | null;

  @Column({ type: 'text', nullable: true })
  matchReason: string | null;

  @Column({ type: 'jsonb', nullable: true })
  candidates: LineCandidate[] | null;

  @Column({ type: 'uuid', nullable: true })
  resolvedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
