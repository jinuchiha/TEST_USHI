import {
  BadGatewayException, ForbiddenException, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { Role } from '../../common/enums';
import { Case } from '../cases/entities/case.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { ComplianceService } from '../compliance/compliance.service';
import { CommunicationService } from './communication.service';
import { Message } from './entities/message.entity';
import { TwilioMessagingProvider } from './messaging-provider';
import { MessagingService, NOT_CONFIGURED, WEBHOOK_PATH } from './messaging.service';
import { computeTwilioSignature } from './twilio-signature';

const CASE = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const CASE_2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const DEBTOR = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const OFFICER = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const TOKEN = 'test-auth-token';
const PUBLIC = 'https://crm.example.com';
const WEBHOOK_URL = `${PUBLIC}${WEBHOOK_PATH}`;

const CONFIGURED: Record<string, string> = {
  TWILIO_ACCOUNT_SID: 'AC123',
  TWILIO_AUTH_TOKEN: TOKEN,
  TWILIO_SMS_FROM: '+14155550100',
  TWILIO_WHATSAPP_FROM: 'whatsapp:+14155550199',
  PUBLIC_API_URL: `${PUBLIC}/`,
};

const officer = { id: OFFICER, role: Role.OFFICER, name: 'Aleena' };
const manager = { id: 'm1', role: Role.MANAGER, name: 'Mona' };
const meta = { ip: '10.0.0.1', userAgent: 'jest' };

const makeDebtor = (over: Partial<Debtor> = {}) =>
  ({ id: DEBTOR, name: 'Ali Khan', phones: ['050 123 4567'], isDnc: false, ...over }) as Debtor;

const makeCase = (over: Partial<Case> = {}) => ({
  id: CASE, debtorId: DEBTOR, assignedOfficerId: OFFICER, createdAt: new Date(),
  debtor: makeDebtor(),
  loan: { accountNumber: 'ACC-1', currentBalance: 12500, currency: 'AED', bank: 'ENBD' },
  officer: { name: 'Aleena' },
  ...over,
}) as unknown as Case;

const twilioOk = (sid = 'SM123') => new Response(JSON.stringify({ sid, status: 'queued' }), { status: 201 });
const twilioError = (code: number, message: string, status = 400) =>
  new Response(JSON.stringify({ code, message, status }), { status });

let fetchMock: jest.Mock;
let idSeq = 0;

function setup(opts: { env?: Record<string, string>; cases?: Case[]; recent?: Partial<Message>[]; stored?: Message[]; debtors?: Debtor[] } = {}) {
  const env = opts.env ?? CONFIGURED;
  const cases = opts.cases ?? [makeCase()];
  const stored: Message[] = opts.stored ?? [];
  const messagesRepo = {
    find: jest.fn(async () => opts.recent ?? []),
    findOne: jest.fn(async ({ where }: { where: Partial<Message> }) =>
      where.providerMessageId ? stored.find(m => m.providerMessageId === where.providerMessageId) ?? null : null),
    create: jest.fn((x: Partial<Message>) => x),
    save: jest.fn(async (x: Partial<Message>) => ({ id: x.id ?? `msg-${++idSeq}`, createdAt: new Date(), ...x }) as Message),
  };
  const casesRepo = {
    findOne: jest.fn(async ({ where }: { where: { id?: string } }) => cases.find(c => !where.id || c.id === where.id) ?? null),
    find: jest.fn(async () => cases),
  };
  const qb = { where: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn(async () => opts.debtors ?? []) };
  const debtorsRepo = { update: jest.fn(async () => ({})), createQueryBuilder: jest.fn(() => qb) };
  const notifRepo = { create: jest.fn((x: unknown) => x), save: jest.fn(async (x: unknown) => x) };
  const compliance = { record: jest.fn(async (_event: Record<string, unknown>) => undefined) };
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  const service = new MessagingService(
    messagesRepo as unknown as Repository<Message>,
    casesRepo as unknown as Repository<Case>,
    debtorsRepo as unknown as Repository<Debtor>,
    notifRepo as unknown as Repository<Notification>,
    new TwilioMessagingProvider(config),
    compliance as unknown as ComplianceService,
    new CommunicationService(null as never),
    config,
    {} as DataSource,
  );
  return { service, messagesRepo, casesRepo, debtorsRepo, notifRepo, compliance, qb };
}

const actions = (compliance: { record: jest.Mock }) => compliance.record.mock.calls.map(([e]) => e.action);
const sentForm = () => new URLSearchParams(String(fetchMock.mock.calls[0][1].body));

beforeEach(() => {
  // Only the clock is faked (10:00 Dubai); real timers keep the bulk delay and fetch timeout working.
  jest.useFakeTimers({ now: new Date('2026-09-29T06:00:00Z'), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'nextTick', 'queueMicrotask'] });
  fetchMock = jest.fn(async () => twilioOk());
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('send', () => {
  const dto = { caseId: CASE, channel: 'sms' as const, to: '+971501234567', message: 'Hello {{debtorName}}, balance {{currency}} {{balance}}' };

  it('answers 503 and sends nothing when the provider is not configured', async () => {
    const { service, messagesRepo } = setup({ env: {} });
    await expect(service.send(officer, dto, meta)).rejects.toThrow(new ServiceUnavailableException(NOT_CONFIGURED));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(messagesRepo.save).not.toHaveBeenCalled();
  });

  it('503s WhatsApp when only SMS is configured', async () => {
    const { TWILIO_WHATSAPP_FROM: _omit, ...smsOnly } = CONFIGURED;
    const { service } = setup({ env: smsOnly });
    await expect(service.send(officer, { ...dto, channel: 'whatsapp' }, meta)).rejects.toThrow(ServiceUnavailableException);
  });

  it('posts to Twilio, stores the message as sent and records message.sent', async () => {
    const { service, messagesRepo, compliance } = setup();
    const result = await service.send(officer, dto, meta);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from(`AC123:${TOKEN}`).toString('base64')}`);
    expect(init.signal).toBeDefined();
    const form = sentForm();
    expect(form.get('To')).toBe('+971501234567');
    expect(form.get('From')).toBe('+14155550100');
    expect(form.get('Body')).toBe('Hello Ali Khan, balance AED 12,500');
    expect(form.get('StatusCallback')).toBe(WEBHOOK_URL);

    expect(result).toMatchObject({ status: 'sent', providerMessageId: 'SM123', caseId: CASE, debtorId: DEBTOR, sentBy: OFFICER, direction: 'outbound' });
    expect(messagesRepo.save.mock.calls[0][0]).toMatchObject({ status: 'queued' });
    expect(actions(compliance)).toEqual(['message.sent']);
    expect(compliance.record.mock.calls[0][0]).toMatchObject({ outcome: 'success', actorId: OFFICER, caseId: CASE, ip: '10.0.0.1' });
  });

  it('prefixes whatsapp: on both numbers for WhatsApp', async () => {
    const { service } = setup();
    await service.send(officer, { ...dto, channel: 'whatsapp' }, meta);
    expect(sentForm().get('To')).toBe('whatsapp:+971501234567');
    expect(sentForm().get('From')).toBe('whatsapp:+14155550199');
  });

  it('uses the approved WhatsApp template outside the 24h session', async () => {
    const { service } = setup({ env: { ...CONFIGURED, TWILIO_WHATSAPP_CONTENT_SID: 'HX999' } });
    const result = await service.send(officer, { ...dto, channel: 'whatsapp' }, meta);
    const form = sentForm();
    expect(form.get('ContentSid')).toBe('HX999');
    expect(JSON.parse(form.get('ContentVariables')!)).toEqual({ '1': 'Ali Khan', '2': 'Hello Ali Khan, balance AED 12,500' });
    expect(form.has('Body')).toBe(false);
    expect(result.templateId).toBe('HX999');
  });

  it('renders a server template with case variables', async () => {
    const { service } = setup();
    await service.send(officer, { caseId: CASE, channel: 'sms', to: '0501234567', templateId: 'demand-1' }, meta);
    const body = sentForm().get('Body')!;
    expect(body).toContain('Dear Ali Khan');
    expect(body).toContain('AED 12,500 on account ACC-1 with ENBD');
    expect(body).not.toContain('{{');
  });

  it('maps Twilio 63016 to a clear template message, stores failed and answers 502', async () => {
    fetchMock.mockResolvedValueOnce(twilioError(63016, 'Failed to send freeform message because you are outside the allowed window.'));
    const { service, messagesRepo, compliance } = setup();
    const error = await service.send(officer, { ...dto, channel: 'whatsapp' }, meta).catch(e => e);
    expect(error).toBeInstanceOf(BadGatewayException);
    expect(error.getResponse().message).toMatch(/approved template/);
    const failed = messagesRepo.save.mock.calls.at(-1)![0];
    expect(failed).toMatchObject({ status: 'failed', errorCode: '63016' });
    expect(actions(compliance)).toEqual(['message.failed']);
  });

  it("falls back to Twilio's message for unmapped errors", async () => {
    fetchMock.mockResolvedValueOnce(twilioError(30001, 'Queue overflow', 429));
    const { service } = setup();
    const error = await service.send(officer, dto, meta).catch(e => e);
    expect(error.getResponse()).toMatchObject({ message: 'Queue overflow', code: '30001' });
  });

  it('stores a timeout as failed', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    const { service, messagesRepo } = setup();
    await expect(service.send(officer, dto, meta)).rejects.toThrow(BadGatewayException);
    expect(messagesRepo.save.mock.calls.at(-1)![0]).toMatchObject({ status: 'failed', errorCode: 'timeout', errorMessage: 'Twilio did not respond within 15 seconds' });
  });

  it('blocks a DNC debtor: 422, stored as blocked, message.blocked recorded, Twilio never called', async () => {
    const { service, messagesRepo, compliance } = setup({ cases: [makeCase({ debtor: makeDebtor({ isDnc: true }) })] });
    const error = await service.send(officer, dto, meta).catch(e => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(error.getResponse()).toMatchObject({ code: 'dnc', message: 'Debtor is on the Do-Not-Contact list', data: { status: 'blocked' } });
    expect(messagesRepo.save).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(compliance.record.mock.calls[0][0]).toMatchObject({ action: 'message.blocked', outcome: 'blocked', details: expect.objectContaining({ code: 'dnc' }) });
  });

  it("answers 403 when an officer messages another officer's case", async () => {
    const { service, messagesRepo } = setup({ cases: [makeCase({ assignedOfficerId: OTHER })] });
    await expect(service.send(officer, dto, meta)).rejects.toThrow(ForbiddenException);
    expect(messagesRepo.save.mock.calls[0][0]).toMatchObject({ status: 'blocked', errorCode: 'not_assigned' });
  });

  it('blocks a recipient that is not the debtor', async () => {
    const { service } = setup();
    const error = await service.send(officer, { ...dto, to: '+971509999999' }, meta).catch(e => e);
    expect(error.getResponse()).toMatchObject({ code: 'recipient_not_debtor' });
  });

  it('blocks at the daily cap using stored sends', async () => {
    const recent = [{ createdAt: new Date('2026-09-29T04:10:00Z') }, { createdAt: new Date('2026-09-29T05:10:00Z') }];
    const { service } = setup({ recent });
    const error = await service.send(officer, dto, meta).catch(e => e);
    expect(error.getResponse()).toMatchObject({ code: 'daily_cap' });
  });

  it('blocks outside contact hours', async () => {
    jest.setSystemTime(new Date('2026-09-29T18:00:00Z')); // 22:00 Dubai
    const { service } = setup();
    const error = await service.send(officer, dto, meta).catch(e => e);
    expect(error.getResponse()).toMatchObject({ code: 'quiet_hours', message: 'Outside contact hours (08:00–21:00 Dubai)' });
  });

  it('404s an unknown case', async () => {
    const { service } = setup({ cases: [] });
    await expect(service.send(officer, dto, meta)).rejects.toThrow(NotFoundException);
  });
});

describe('sendBulk', () => {
  it("sends per case to the debtor's first phone and reports blocks and missing cases", async () => {
    const dncCase = makeCase({ id: CASE_2, debtor: makeDebtor({ id: 'd2', isDnc: true }) });
    const { service } = setup({ cases: [makeCase(), dncCase] });
    const results = await service.sendBulk(manager, { channel: 'sms', caseIds: [CASE, CASE_2, OTHER], templateId: 'demand-1' }, meta);
    expect(results).toEqual([
      { caseId: CASE, status: 'sent', messageId: expect.any(String), reason: undefined },
      { caseId: CASE_2, status: 'blocked', reason: 'Debtor is on the Do-Not-Contact list', messageId: expect.any(String) },
      { caseId: OTHER, status: 'failed', reason: 'Case not found' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentForm().get('To')).toBe('+971501234567');
  });

  it('reports a debtor without phones as blocked', async () => {
    const { service } = setup({ cases: [makeCase({ debtor: makeDebtor({ phones: [] }) })] });
    const [result] = await service.sendBulk(manager, { channel: 'sms', caseIds: [CASE], message: 'Hi {{debtorName}}' }, meta);
    expect(result).toMatchObject({ status: 'blocked', reason: 'No phone number on file for this debtor' });
  });

  it('503s before touching any case when not configured', async () => {
    const { service, casesRepo } = setup({ env: {} });
    await expect(service.sendBulk(manager, { channel: 'sms', caseIds: [CASE], message: 'x' }, meta)).rejects.toThrow(ServiceUnavailableException);
    expect(casesRepo.find).not.toHaveBeenCalled();
  });
});

describe('history', () => {
  it("refuses an officer reading another officer's case", async () => {
    const { service } = setup({ cases: [makeCase({ assignedOfficerId: OTHER })] });
    await expect(service.history(officer, CASE)).rejects.toThrow(ForbiddenException);
  });

  it('returns messages newest first for the assigned officer', async () => {
    const { service, messagesRepo } = setup();
    await service.history(officer, CASE);
    expect(messagesRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { caseId: CASE }, order: { createdAt: 'DESC' } }));
  });
});

describe('handleTwilioWebhook', () => {
  const sign = (params: Record<string, string>) => computeTwilioSignature(TOKEN, WEBHOOK_URL, params);
  const outbound = (over: Partial<Message> = {}) =>
    ({ id: 'msg-1', caseId: CASE, debtorId: DEBTOR, direction: 'outbound', status: 'sent', providerMessageId: 'SM123', toNumber: '+971501234567', ...over }) as Message;

  it('rejects a bad signature with 403', async () => {
    const { service, messagesRepo } = setup();
    const params = { MessageSid: 'SM123', MessageStatus: 'delivered' };
    await expect(service.handleTwilioWebhook(WEBHOOK_URL, params, 'forged')).rejects.toThrow(ForbiddenException);
    expect(messagesRepo.save).not.toHaveBeenCalled();
  });

  it('503s when the auth token or public URL is missing', async () => {
    const { service } = setup({ env: { TWILIO_AUTH_TOKEN: TOKEN } });
    await expect(service.handleTwilioWebhook(WEBHOOK_URL, {}, 'x')).rejects.toThrow(ServiceUnavailableException);
  });

  it('builds the signed URL from PUBLIC_API_URL', () => {
    expect(setup().service.webhookUrl(WEBHOOK_PATH)).toBe(WEBHOOK_URL);
  });

  it('updates the stored message from a status callback', async () => {
    const { service, messagesRepo, compliance } = setup({ stored: [outbound()] });
    const params = { MessageSid: 'SM123', MessageStatus: 'delivered' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(messagesRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'msg-1', status: 'delivered' }));
    expect(compliance.record.mock.calls[0][0]).toMatchObject({ action: 'message.status', details: expect.objectContaining({ status: 'delivered', previous: 'sent' }) });
  });

  it('stores the error of an undelivered message', async () => {
    const { service, messagesRepo } = setup({ stored: [outbound()] });
    const params = { MessageSid: 'SM123', MessageStatus: 'failed', ErrorCode: '63016' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(messagesRepo.save.mock.calls[0][0]).toMatchObject({ status: 'failed', errorCode: '63016', errorMessage: expect.stringMatching(/approved template/) });
  });

  it('never downgrades a delivered message', async () => {
    const { service, messagesRepo } = setup({ stored: [outbound({ status: 'delivered' })] });
    const params = { MessageSid: 'SM123', MessageStatus: 'sent' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(messagesRepo.save).not.toHaveBeenCalled();
  });

  it('stores an inbound WhatsApp reply on the case and notifies the assigned officer', async () => {
    const { service, messagesRepo, notifRepo, debtorsRepo, compliance } = setup({ debtors: [makeDebtor()] });
    const params = { MessageSid: 'SMin1', From: 'whatsapp:+971501234567', To: 'whatsapp:+14155550199', Body: 'I will pay on Friday' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(messagesRepo.save.mock.calls[0][0]).toMatchObject({
      caseId: CASE, debtorId: DEBTOR, direction: 'inbound', channel: 'whatsapp', status: 'received',
      fromNumber: '+971501234567', body: 'I will pay on Friday', providerMessageId: 'SMin1',
    });
    expect(notifRepo.save.mock.calls[0][0]).toMatchObject({
      senderId: DEBTOR, senderName: 'WhatsApp', recipientId: OFFICER, priority: 'Normal',
      message: 'Ali Khan replied via WhatsApp: "I will pay on Friday"',
    });
    expect(debtorsRepo.update).not.toHaveBeenCalled();
    expect(actions(compliance)).toEqual(['message.inbound']);
  });

  it('opts the debtor out on STOP', async () => {
    const { service, debtorsRepo, notifRepo, compliance } = setup({ debtors: [makeDebtor()] });
    const params = { MessageSid: 'SMin2', From: '+971501234567', To: '+14155550100', Body: ' Stop ' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(debtorsRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      { isDnc: true, dncReason: 'Opted out via SMS/WhatsApp', dncSetAt: expect.any(Date) },
    );
    expect(actions(compliance)).toContain('debtor.opt_out');
    expect(notifRepo.save.mock.calls[0][0]).toMatchObject({ senderName: 'SMS', priority: 'Urgent' });
  });

  it('records an inbound message from an unknown number without storing it', async () => {
    const { service, messagesRepo, compliance } = setup({ debtors: [] });
    const params = { MessageSid: 'SMin3', From: '+971509999999', To: '+14155550100', Body: 'who is this?' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(messagesRepo.save).not.toHaveBeenCalled();
    expect(compliance.record.mock.calls[0][0]).toMatchObject({ action: 'message.inbound', outcome: 'failed' });
  });

  it('ignores a retried inbound message it already stored', async () => {
    const stored = [{ id: 'm9', direction: 'inbound', providerMessageId: 'SMin1' } as Message];
    const { service, messagesRepo } = setup({ stored, debtors: [makeDebtor()] });
    const params = { MessageSid: 'SMin1', From: '+971501234567', To: '+14155550100', Body: 'hi' };
    await service.handleTwilioWebhook(WEBHOOK_URL, params, sign(params));
    expect(messagesRepo.save).not.toHaveBeenCalled();
  });
});
