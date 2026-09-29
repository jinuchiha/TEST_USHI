import {
  BadGatewayException, BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException,
  OnModuleInit, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, MoreThan, Not, Repository } from 'typeorm';
import { Case } from '../cases/entities/case.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { ComplianceService } from '../compliance/compliance.service';
import { CommunicationService } from './communication.service';
import { Message, MessageChannel, MessageStatus } from './entities/message.entity';
import { BlockCode, ContactPolicy, DEFAULT_POLICY, canMessageCase, checkMessage } from './message-guards';
import { MESSAGING_PROVIDER, MessagingProvider, ProviderError, describeTwilioError, mapTwilioStatus } from './messaging-provider';
import { normalisePhone } from './phone';
import { SendBulkDto, SendMessageDto } from './dto/send-message.dto';

export const NOT_CONFIGURED = 'WhatsApp/SMS provider not configured';
export const WEBHOOK_PATH = '/api/communication/webhooks/twilio';
export const BULK_SEND_DELAY_MS = 250;
const HISTORY_LIMIT = 200;
const CAP_LOOKBACK_MS = 48 * 3600_000;
const WHATSAPP_SESSION_MS = 24 * 3600_000;
const OPT_OUT_WORDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT']);
/** Later statuses win; an out-of-order "sent" callback never downgrades "delivered". */
const STATUS_RANK: Record<MessageStatus, number> = {
  blocked: 0, received: 0, queued: 1, sent: 2, failed: 3, undelivered: 3, delivered: 4, read: 5,
};

export interface Actor { id: string; role: string; name?: string }
export interface RequestMeta { ip?: string | null; userAgent?: string | null }
export type SendStatus = 'sent' | 'blocked' | 'failed';
export interface SendOutcome { status: SendStatus; message: Message | null; reason?: string; code?: BlockCode | string | null }
export interface BulkResult { caseId: string; status: SendStatus; reason?: string; messageId?: string }

interface DeliverInput { actor: Actor; kase: Case; channel: MessageChannel; to: string; text: string; templateId: string | null; meta: RequestMeta }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

@Injectable()
export class MessagingService implements OnModuleInit {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    @InjectRepository(Message) private messagesRepo: Repository<Message>,
    @InjectRepository(Case) private casesRepo: Repository<Case>,
    @InjectRepository(Debtor) private debtorsRepo: Repository<Debtor>,
    @InjectRepository(Notification) private notifRepo: Repository<Notification>,
    @Inject(MESSAGING_PROVIDER) private provider: MessagingProvider,
    private compliance: ComplianceService,
    private templates: CommunicationService,
    private config: ConfigService,
    private dataSource: DataSource,
  ) {}

  async onModuleInit() {
    try {
      await this.ensureTable();
    } catch (err) {
      this.logger.error('Could not create messages table; SMS/WhatsApp history unavailable', err as Error);
    }
  }

  /** Migrations here are hand-run scripts, so the table provisions itself (idempotent, CockroachDB-safe). */
  private async ensureTable() {
    await this.dataSource.query(`
      CREATE TABLE IF NOT EXISTS messages (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "caseId" UUID NOT NULL,
        "debtorId" UUID,
        "direction" VARCHAR(8) NOT NULL,
        "channel" VARCHAR(8) NOT NULL,
        "toNumber" VARCHAR(32) NOT NULL,
        "fromNumber" VARCHAR(32),
        "body" TEXT NOT NULL,
        "status" VARCHAR(16) NOT NULL,
        "providerMessageId" VARCHAR(64) UNIQUE,
        "errorCode" VARCHAR(32),
        "errorMessage" TEXT,
        "templateId" VARCHAR(64),
        "sentBy" UUID,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_messages_case_created ON messages ("caseId", "createdAt")`);
  }

  policy(): ContactPolicy {
    const num = (key: string, fallback: number) => {
      const raw = String(this.config.get<string>(key) ?? '').trim();
      return raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : fallback;
    };
    return {
      hoursStart: num('CONTACT_HOURS_START', DEFAULT_POLICY.hoursStart),
      hoursEnd: num('CONTACT_HOURS_END', DEFAULT_POLICY.hoursEnd),
      timeZone: this.config.get<string>('CONTACT_TIMEZONE') || DEFAULT_POLICY.timeZone,
      maxPerDebtorPerDay: num('MAX_MESSAGES_PER_DEBTOR_PER_DAY', DEFAULT_POLICY.maxPerDebtorPerDay),
      defaultCountry: this.config.get<string>('DEFAULT_PHONE_COUNTRY') || DEFAULT_POLICY.defaultCountry,
    };
  }

  private publicUrl(): string {
    return (this.config.get<string>('PUBLIC_API_URL') ?? '').trim().replace(/\/+$/, '');
  }

  private assertConfigured(channel: MessageChannel) {
    if (!this.provider.isConfigured(channel)) throw new ServiceUnavailableException(NOT_CONFIGURED);
  }

  // ─── Sending ──────────────────────────────────────────────────────────────

  /** Single send. Blocks answer 403/422 and provider failures 502, each with the stored message in `data`. */
  async send(actor: Actor, dto: SendMessageDto, meta: RequestMeta): Promise<Message> {
    this.assertConfigured(dto.channel);
    const kase = await this.loadCase(dto.caseId);
    const text = this.composeText(kase, actor, dto.message, dto.templateId, dto.variables);
    const outcome = await this.deliver({
      actor, kase, channel: dto.channel, to: dto.to, text, templateId: dto.templateId ?? null, meta,
    });
    if (outcome.status === 'sent') return outcome.message!;
    const payload = { message: outcome.reason, code: outcome.code, data: outcome.message };
    if (outcome.status === 'failed') throw new BadGatewayException(payload);
    if (outcome.code === 'not_assigned' || outcome.code === 'role_not_allowed') throw new ForbiddenException(payload);
    throw new UnprocessableEntityException(payload);
  }

  /** Bulk send, one case after another so the daily cap and provider rate limits hold. */
  async sendBulk(actor: Actor, dto: SendBulkDto, meta: RequestMeta): Promise<BulkResult[]> {
    this.assertConfigured(dto.channel);
    if (!dto.templateId && !dto.message?.trim()) throw new BadRequestException('Provide templateId or message');
    if (dto.templateId && !this.templates.getTemplateById(dto.templateId)) throw new BadRequestException('Template not found');

    const ids = [...new Set(dto.caseIds)];
    const cases = await this.casesRepo.find({ where: { id: In(ids) }, relations: ['debtor', 'loan', 'officer'] });
    const byId = new Map(cases.map(c => [c.id, c]));
    const results: BulkResult[] = [];
    for (const [index, caseId] of ids.entries()) {
      const kase = byId.get(caseId);
      if (!kase) {
        results.push({ caseId, status: 'failed', reason: 'Case not found' });
        continue;
      }
      if (index > 0) await sleep(BULK_SEND_DELAY_MS);
      const text = this.composeText(kase, actor, dto.message, dto.templateId);
      const to = kase.debtor?.phones?.[0] ?? '';
      const outcome = await this.deliver({ actor, kase, channel: dto.channel, to, text, templateId: dto.templateId ?? null, meta });
      results.push({ caseId, status: outcome.status, reason: outcome.reason, messageId: outcome.message?.id });
    }
    return results;
  }

  private async loadCase(caseId: string): Promise<Case> {
    const kase = await this.casesRepo.findOne({ where: { id: caseId }, relations: ['debtor', 'loan', 'officer'] });
    if (!kase || !kase.debtor) throw new NotFoundException('Case not found');
    return kase;
  }

  /** Variables every template can use; values come from the case, never from the client. */
  caseVariables(kase: Case, actor: Actor): Record<string, string> {
    const balance = Number(kase.loan?.currentBalance ?? 0);
    return {
      debtorName: kase.debtor?.name ?? '',
      accountNumber: kase.loan?.accountNumber ?? '',
      balance: Number.isFinite(balance) ? balance.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '',
      currency: kase.loan?.currency ?? '',
      bank: kase.loan?.bank ?? '',
      officerName: kase.officer?.name ?? actor.name ?? '',
    };
  }

  /** Free text wins over the template (the officer may have edited the rendered template); both get case variables. */
  private composeText(kase: Case, actor: Actor, message?: string, templateId?: string, extra?: Record<string, string>): string {
    const vars = { ...sanitizeVariables(extra), ...this.caseVariables(kase, actor) };
    if (message?.trim()) return this.templates.renderText(message, vars);
    if (!templateId) throw new BadRequestException('Provide templateId or message');
    const template = this.templates.getTemplateById(templateId);
    if (!template) throw new BadRequestException('Template not found');
    return this.templates.renderTemplate(template, vars).body;
  }

  private async deliver(input: DeliverInput): Promise<SendOutcome> {
    const { actor, kase, channel, meta } = input;
    const debtor = kase.debtor;
    const now = new Date();
    const recent = await this.messagesRepo.find({
      where: { debtorId: debtor.id, direction: 'outbound', status: Not('blocked'), createdAt: MoreThan(new Date(now.getTime() - CAP_LOOKBACK_MS)) },
      select: { id: true, createdAt: true },
    });
    const guard = checkMessage({
      actor, assignedOfficerId: kase.assignedOfficerId, debtor, to: input.to, body: input.text,
      now, recentOutboundAt: recent.map(m => m.createdAt), policy: this.policy(),
    });
    const base = {
      caseId: kase.id, debtorId: debtor.id, direction: 'outbound' as const, channel,
      toNumber: (guard.to ?? String(input.to ?? '')).slice(0, 32), body: guard.body || '(empty)',
      templateId: input.templateId, sentBy: actor.id,
    };
    const event = (action: string, outcome: 'success' | 'failed' | 'blocked', message: Message, details: Record<string, unknown>) =>
      this.compliance.record({
        action, outcome, actorId: actor.id, actorRole: actor.role, actorName: actor.name ?? null,
        entityType: 'message', entityId: message.id, caseId: kase.id, ip: meta.ip, userAgent: meta.userAgent,
        details: { channel, to: message.toNumber, templateId: input.templateId, ...details },
      });

    if (!guard.ok) {
      const blocked = await this.messagesRepo.save(this.messagesRepo.create({
        ...base, status: 'blocked', errorCode: guard.code, errorMessage: guard.reason,
      }));
      await event('message.blocked', 'blocked', blocked, { code: guard.code, reason: guard.reason });
      return { status: 'blocked', message: blocked, reason: guard.reason, code: guard.code };
    }

    const template = channel === 'whatsapp' && this.provider.whatsappTemplateId() && !(await this.hasOpenSession(debtor.id, guard.to))
      ? { variables: this.templateVariables(kase, actor, guard.body) }
      : null;
    const queued = await this.messagesRepo.save(this.messagesRepo.create({
      ...base, status: 'queued', templateId: template ? this.provider.whatsappTemplateId() : input.templateId,
    }));
    try {
      const { providerMessageId } = await this.provider.send({
        channel, to: guard.to, body: guard.body, template,
        statusCallbackUrl: this.publicUrl() ? `${this.publicUrl()}${WEBHOOK_PATH}` : null,
      });
      const sent = await this.messagesRepo.save({ ...queued, status: 'sent' as const, providerMessageId });
      await event('message.sent', 'success', sent, { providerMessageId, usedWhatsAppTemplate: Boolean(template) });
      return { status: 'sent', message: sent };
    } catch (err) {
      const code = err instanceof ProviderError ? err.code : 'internal';
      const reason = err instanceof ProviderError ? err.message : 'Unexpected error while sending';
      if (!(err instanceof ProviderError)) this.logger.error('Message send crashed', err as Error);
      const failed = await this.messagesRepo.save({ ...queued, status: 'failed' as const, errorCode: code, errorMessage: reason });
      await event('message.failed', 'failed', failed, { code, reason });
      return { status: 'failed', message: failed, reason, code };
    }
  }

  /** WhatsApp allows free-form text only within 24h of the debtor's last inbound message. */
  private async hasOpenSession(debtorId: string, number: string): Promise<boolean> {
    const last = await this.messagesRepo.findOne({
      where: { debtorId, direction: 'inbound', channel: 'whatsapp', fromNumber: number },
      order: { createdAt: 'DESC' },
    });
    return Boolean(last && Date.now() - new Date(last.createdAt).getTime() < WHATSAPP_SESSION_MS);
  }

  /** TWILIO_WHATSAPP_CONTENT_VARS (default "debtorName,message") maps template slots {{1}}, {{2}}… to values. */
  private templateVariables(kase: Case, actor: Actor, body: string): Record<string, string> {
    const values: Record<string, string> = { ...this.caseVariables(kase, actor), message: body };
    const names = (this.config.get<string>('TWILIO_WHATSAPP_CONTENT_VARS') || 'debtorName,message')
      .split(',').map(s => s.trim()).filter(Boolean);
    return Object.fromEntries(names.map((name, i) => [String(i + 1), values[name] ?? '']));
  }

  // ─── History ──────────────────────────────────────────────────────────────

  async history(actor: Actor, caseId: string): Promise<Message[]> {
    const kase = await this.casesRepo.findOne({ where: { id: caseId }, select: { id: true, assignedOfficerId: true } });
    if (!kase) throw new NotFoundException('Case not found');
    if (canMessageCase(actor, kase.assignedOfficerId)) throw new ForbiddenException('This case is not assigned to you');
    return this.messagesRepo.find({ where: { caseId }, order: { createdAt: 'DESC' }, take: HISTORY_LIMIT });
  }

  // ─── Twilio webhook ───────────────────────────────────────────────────────

  webhookUrl(originalUrl: string): string {
    return `${this.publicUrl()}${originalUrl}`;
  }

  /** Status callbacks and inbound messages. `url` must be exactly what Twilio called (PUBLIC_API_URL + path). */
  async handleTwilioWebhook(url: string, params: Record<string, string>, signature: string | undefined): Promise<void> {
    if (!this.provider.canVerifyWebhooks() || !this.publicUrl()) throw new ServiceUnavailableException(NOT_CONFIGURED);
    // The 403 itself is recorded as 'access.denied' by the global exception filter.
    if (!this.provider.verifyWebhook(url, params, signature)) throw new ForbiddenException('Invalid Twilio signature');
    const sid = params.MessageSid || params.SmsSid;
    const existing = sid ? await this.messagesRepo.findOne({ where: { providerMessageId: sid } }) : null;
    if (existing) {
      if (existing.direction === 'outbound') await this.applyStatus(existing, params);
      return; // inbound retries are idempotent
    }
    if (params.From && typeof params.Body === 'string') {
      await this.handleInbound(sid ?? null, params);
      return;
    }
    this.logger.warn(`Twilio webhook for unknown message ${sid ?? '(no sid)'} ignored`);
  }

  private async applyStatus(message: Message, params: Record<string, string>) {
    const status = mapTwilioStatus(params.MessageStatus || params.SmsStatus);
    if (!status || STATUS_RANK[status] <= STATUS_RANK[message.status]) return;
    const errorCode = params.ErrorCode || null;
    const failed = status === 'failed' || status === 'undelivered';
    const updated = await this.messagesRepo.save({
      ...message, status,
      ...(failed ? { errorCode, errorMessage: describeTwilioError(errorCode, params.ErrorMessage || null) } : {}),
    });
    await this.compliance.record({
      action: 'message.status', outcome: failed ? 'failed' : 'success', entityType: 'message', entityId: message.id,
      caseId: message.caseId, details: { status, previous: message.status, errorCode, providerMessageId: message.providerMessageId },
    });
    return updated;
  }

  private async handleInbound(sid: string | null, params: Record<string, string>) {
    const channel: MessageChannel = /^whatsapp:/i.test(params.From) ? 'whatsapp' : 'sms';
    const policy = this.policy();
    const from = normalisePhone(params.From, policy.defaultCountry);
    const body = String(params.Body ?? '').slice(0, 5000);
    const debtors = from ? await this.findDebtorsByPhone(from, policy.defaultCountry) : [];
    const kase = debtors.length ? await this.routeToCase(debtors.map(d => d.id), from!) : null;
    const optOut = OPT_OUT_WORDS.has(body.toUpperCase().replace(/[^A-Z]/g, ''));
    // An opt-out is honoured even when the number cannot be routed to a case.
    if (optOut && debtors.length) await this.optOut(debtors, kase?.id ?? null, channel);
    if (!kase) {
      await this.compliance.record({
        action: 'message.inbound', outcome: 'failed', entityType: 'message',
        details: { channel, from: from ?? params.From, providerMessageId: sid, reason: 'No debtor or case matches this number', body: body.slice(0, 200) },
      });
      return;
    }
    const debtor = debtors.find(d => d.id === kase.debtorId) ?? debtors[0];
    const stored = await this.messagesRepo.save(this.messagesRepo.create({
      caseId: kase.id, debtorId: debtor.id, direction: 'inbound', channel, status: 'received',
      toNumber: normalisePhone(params.To, policy.defaultCountry) ?? String(params.To ?? '').slice(0, 32),
      fromNumber: from, body: body || '(empty)', providerMessageId: sid, templateId: null, sentBy: null,
    }));
    await this.compliance.record({
      action: 'message.inbound', outcome: 'success', entityType: 'message', entityId: stored.id, caseId: kase.id,
      details: { channel, from, providerMessageId: sid },
    });
    await this.notifRepo.save(this.notifRepo.create({
      senderId: debtor.id,
      senderName: channel === 'whatsapp' ? 'WhatsApp' : 'SMS',
      recipientId: kase.assignedOfficerId,
      message: optOut
        ? `${debtor.name} opted out via ${channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} ("${body.slice(0, 40)}") and is now Do-Not-Contact.`
        : `${debtor.name} replied via ${channel === 'whatsapp' ? 'WhatsApp' : 'SMS'}: "${body.slice(0, 200)}"`,
      priority: optOut ? 'Urgent' : 'Normal',
    }));
  }

  private async optOut(debtors: Debtor[], caseId: string | null, channel: MessageChannel) {
    const ids = debtors.map(d => d.id);
    await this.debtorsRepo.update({ id: In(ids) }, {
      isDnc: true, dncReason: 'Opted out via SMS/WhatsApp', dncSetAt: new Date(),
    });
    for (const id of ids) {
      await this.compliance.record({
        action: 'debtor.opt_out', outcome: 'success', entityType: 'debtor', entityId: id, caseId,
        details: { channel, reason: 'Opted out via SMS/WhatsApp' },
      });
    }
  }

  /** Phones are stored as typed, so narrow in SQL on the last 9 digits and confirm with the normaliser. */
  private async findDebtorsByPhone(e164: string, defaultCountry: string): Promise<Debtor[]> {
    const tail = e164.replace(/\D/g, '').slice(-9);
    const candidates = await this.debtorsRepo
      .createQueryBuilder('d')
      .where(`regexp_replace(array_to_string(d.phones, ','), '[^0-9,]', '', 'g') LIKE :pattern`, { pattern: `%${tail}%` })
      .take(20)
      .getMany();
    return candidates.filter(d => (d.phones ?? []).some(p => normalisePhone(p, defaultCountry) === e164));
  }

  /** The case we last messaged this number about; otherwise the debtor's newest case. */
  private async routeToCase(debtorIds: string[], number: string): Promise<Case | null> {
    const lastOut = await this.messagesRepo.findOne({
      where: { debtorId: In(debtorIds), direction: 'outbound', toNumber: number },
      order: { createdAt: 'DESC' },
    });
    if (lastOut) {
      const kase = await this.casesRepo.findOne({ where: { id: lastOut.caseId } });
      if (kase) return kase;
    }
    return this.casesRepo.findOne({ where: { debtorId: In(debtorIds) }, order: { createdAt: 'DESC' } });
  }
}

/** Client-supplied template variables: plain word keys and string values only. */
function sanitizeVariables(vars?: Record<string, unknown>): Record<string, string> {
  if (!vars || typeof vars !== 'object') return {};
  return Object.fromEntries(
    Object.entries(vars)
      .filter(([k, v]) => /^\w{1,40}$/.test(k) && (typeof v === 'string' || typeof v === 'number'))
      .map(([k, v]) => [k, String(v).slice(0, 500)]),
  );
}
