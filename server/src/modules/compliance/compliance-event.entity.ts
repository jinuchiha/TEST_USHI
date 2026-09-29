import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

/**
 * Append-only compliance trail. Rows are never updated or deleted by the application;
 * `hash` chains each row to the previous one (see hash-chain.ts).
 * Index names match the CREATE INDEX in ComplianceService.ensureTable so DB_SYNC does not drop/recreate them.
 */
@Entity('compliance_events')
@Index('idx_compliance_case_seq', ['caseId', 'seq'])
@Index('idx_compliance_actor_seq', ['actorId', 'seq'])
export class ComplianceEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Strictly increasing position in the chain (bigint comes back from the driver as a string). */
  @Column({ type: 'bigint', unique: true })
  seq: string;

  @Column({ type: 'timestamptz' })
  occurredAt: Date;

  @Column({ type: 'uuid', nullable: true })
  actorId: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  actorRole: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  actorName: string | null;

  /** e.g. "case.view", "message.sent", "message.blocked", "auth.login", "http.PATCH /api/loans/:id" */
  @Column({ type: 'varchar', length: 128 })
  action: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  entityType: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  entityId: string | null;

  @Column({ type: 'uuid', nullable: true })
  caseId: string | null;

  /** success | failed | blocked | denied */
  @Column({ type: 'varchar', length: 16 })
  outcome: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  userAgent: string | null;

  @Column({ type: 'jsonb', nullable: true })
  details: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 64 })
  prevHash: string;

  @Column({ type: 'varchar', length: 64 })
  hash: string;
}
