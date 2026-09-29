import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type MessageChannel = 'sms' | 'whatsapp';
export type MessageDirection = 'outbound' | 'inbound';
export type MessageStatus =
  | 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'undelivered' | 'received' | 'blocked';

/** One SMS/WhatsApp message to or from a debtor. The table is self-provisioned by MessagingService. */
@Entity('messages')
@Index('idx_messages_case_created', ['caseId', 'createdAt'])
export class Message {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  caseId: string;

  @Column({ type: 'uuid', nullable: true })
  debtorId: string | null;

  @Column({ type: 'varchar', length: 8 })
  direction: MessageDirection;

  @Column({ type: 'varchar', length: 8 })
  channel: MessageChannel;

  @Column({ type: 'varchar', length: 32 })
  toNumber: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  fromNumber: string | null;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'varchar', length: 16 })
  status: MessageStatus;

  @Column({ type: 'varchar', length: 64, nullable: true, unique: true })
  providerMessageId: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  errorCode: string | null;

  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  templateId: string | null;

  @Column({ type: 'uuid', nullable: true })
  sentBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
