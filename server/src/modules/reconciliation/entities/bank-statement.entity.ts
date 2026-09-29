import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';
import { numeric } from './numeric.transformer';

/** One uploaded bank statement (CSV) for payment reconciliation. Table self-provisions (see ReconciliationService). */
@Entity('bank_statements')
export class BankStatement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  fileName: string;

  @Column({ type: 'uuid' })
  uploadedBy: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  uploadedByName: string | null;

  @Column({ type: 'int' })
  lineCount: number;

  @Column({ type: 'int', default: 0 })
  skippedRows: number;

  @Column({ type: 'decimal', precision: 16, scale: 2, transformer: numeric })
  creditTotal: number;

  @Column({ type: 'date', nullable: true })
  periodFrom: string | null;

  @Column({ type: 'date', nullable: true })
  periodTo: string | null;

  /** statement field -> CSV header actually used. */
  @Column({ type: 'jsonb' })
  mapping: Record<string, string>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
