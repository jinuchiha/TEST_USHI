import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

export interface SheetSyncSummary {
  rowCount: number;
  imported: number;
  skipped: number;
  balanceChanges: number;
  unchanged?: boolean;
  missingColumns?: string[];
}

/** A linked Google Sheet tab that feeds cases into the CRM (Import Center). */
@Entity('sheet_sources')
export class SheetSource {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text' })
  url: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  assignedOfficerId: string | null;

  /** Admin overrides of the auto-detected mapping: crmField -> sheet header. */
  @Column({ type: 'jsonb', nullable: true })
  mapping: Record<string, string> | null;

  @Column({ default: false })
  autoSync: boolean;

  @Column({ type: 'int', default: 60 })
  intervalMinutes: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastSyncAt: Date | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  lastStatus: 'ok' | 'error' | null;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @Column({ type: 'jsonb', nullable: true })
  lastResult: SheetSyncSummary | null;

  /** sha256 of the last CSV imported; an unchanged sheet is not re-imported. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  contentHash: string | null;

  @Column({ type: 'uuid' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
