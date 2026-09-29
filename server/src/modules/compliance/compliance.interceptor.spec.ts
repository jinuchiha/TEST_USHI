import { ExecutionContext, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { ComplianceInterceptor, redact, redactBody } from './compliance.interceptor';
import { ComplianceService } from './compliance.service';

const USER = { id: '11111111-1111-4111-8111-111111111111', role: 'ADMIN', name: 'Zul' };
const CASE_ID = '22222222-2222-4222-8222-222222222222';

function makeReq(over: Record<string, any> = {}) {
  return {
    method: 'GET',
    route: { path: '/api/cases/:id' },
    params: {},
    query: {},
    body: {},
    headers: { 'user-agent': 'jest' },
    ip: '10.0.0.9',
    user: USER,
    ...over,
  } as Record<string, any>;
}

function setup() {
  const record = jest.fn().mockResolvedValue(undefined);
  const interceptor = new ComplianceInterceptor({ record } as unknown as ComplianceService);
  const run = async (req: Record<string, any>, result: 'ok' | Error = 'ok', statusCode = 200) => {
    const ctx = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ statusCode }) }),
    } as unknown as ExecutionContext;
    const next = { handle: () => (result === 'ok' ? of({ ok: true }) : throwError(() => result)) };
    const out = lastValueFrom(interceptor.intercept(ctx, next));
    if (result === 'ok') await out;
    else await expect(out).rejects.toBe(result);
  };
  return { record, run };
}

describe('ComplianceInterceptor', () => {
  it('records a mutating request with a redacted body', async () => {
    const { record, run } = setup();
    const req = makeReq({
      method: 'PATCH',
      route: { path: '/api/users/:id' },
      params: { id: USER.id },
      body: { name: 'New', password: 'hunter2', nested: { refreshToken: 'r', accessToken: 'a', token: 't' } },
    });
    await run(req);
    expect(record).toHaveBeenCalledTimes(1);
    const ev = record.mock.calls[0][0];
    expect(ev).toMatchObject({ action: 'http.PATCH /api/users/:id', outcome: 'success', actorId: USER.id, entityType: 'users', entityId: USER.id });
    expect(ev.details.body).toEqual({ name: 'New', password: '[redacted]', nested: { refreshToken: '[redacted]', accessToken: '[redacted]', token: '[redacted]' } });
    expect(JSON.stringify(ev)).not.toContain('hunter2');
    expect(req.complianceRecorded).toBe(true);
  });

  it('records a sensitive GET read with its case id', async () => {
    const { record, run } = setup();
    await run(makeReq({ params: { id: CASE_ID }, query: { tab: 'history' } }));
    expect(record.mock.calls[0][0]).toMatchObject({ action: 'case.view', outcome: 'success', caseId: CASE_ID, details: { status: 200, query: { tab: 'history' } } });
  });

  it('ignores non-sensitive GETs', async () => {
    const { record, run } = setup();
    const req = makeReq({ route: { path: '/api/dashboard/stats' } });
    await run(req);
    expect(record).not.toHaveBeenCalled();
    expect(req.complianceRecorded).toBeUndefined();
  });

  it('ignores skipped routes', async () => {
    const { record, run } = setup();
    await run(makeReq({ method: 'POST', route: { path: '/api/communication/webhooks/twilio' } }));
    expect(record).not.toHaveBeenCalled();
  });

  it('records failures with their status', async () => {
    const { record, run } = setup();
    const req = makeReq({ method: 'DELETE', route: { path: '/api/cases/:id' }, params: { id: CASE_ID } });
    await run(req, new NotFoundException('Case not found'));
    expect(record.mock.calls[0][0]).toMatchObject({ outcome: 'failed', caseId: CASE_ID, details: { status: 404, error: 'Case not found' } });
    expect(req.complianceRecorded).toBe(true);
  });

  it('records 403 thrown by the handler as denied', async () => {
    const { record, run } = setup();
    await run(makeReq({ method: 'POST', route: { path: '/api/loans' } }), new ForbiddenException());
    expect(record.mock.calls[0][0]).toMatchObject({ outcome: 'denied', details: { status: 403 } });
  });

  it('records a login with the attempted email and never the password', async () => {
    const { record, run } = setup();
    await run(
      makeReq({ method: 'POST', route: { path: '/api/auth/login' }, user: undefined, body: { email: 'a@b.co', password: 's3cret!' } }),
      new UnauthorizedException(),
    );
    const ev = record.mock.calls[0][0];
    expect(ev).toMatchObject({ action: 'auth.login', outcome: 'denied', actorName: 'a@b.co', actorId: null });
    expect(ev.details.body).toEqual({ email: 'a@b.co', password: '[redacted]' });
    expect(JSON.stringify(ev)).not.toContain('s3cret!');
  });

  it('records the logged-in user on a successful login', async () => {
    const { record, run } = setup();
    await run(makeReq({ method: 'POST', route: { path: '/api/auth/login' }, body: { email: 'z@q.co', password: 'x' } }));
    expect(record.mock.calls[0][0]).toMatchObject({ action: 'auth.login', outcome: 'success', actorName: 'Zul' });
  });

  it('records uploaded file names and sizes, not their content', async () => {
    const { record, run } = setup();
    const file = { originalname: 'may.csv', size: 1234, buffer: Buffer.from('CNIC,phone') };
    await run(makeReq({ method: 'POST', route: { path: '/api/cases/import' }, file, body: { mapping: '{"name":"Client"}', assignedOfficerId: USER.id } }));
    const details = record.mock.calls[0][0].details;
    expect(details.files).toEqual([{ name: 'may.csv', size: 1234 }]);
    expect(details.body).toEqual({ mapping: '{"name":"Client"}', assignedOfficerId: USER.id });
    expect(JSON.stringify(details)).not.toContain('CNIC,phone');
  });

  it('records only once when the handler emits several values', async () => {
    const record = jest.fn().mockResolvedValue(undefined);
    const interceptor = new ComplianceInterceptor({ record } as unknown as ComplianceService);
    const req = makeReq({ method: 'POST', route: { path: '/api/loans' } });
    const ctx = { getType: () => 'http', switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ statusCode: 201 }) }) } as unknown as ExecutionContext;
    await lastValueFrom(interceptor.intercept(ctx, { handle: () => of(1, 2, 3) }));
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('passes non-http contexts through', async () => {
    const { record } = setup();
    const interceptor = new ComplianceInterceptor({ record } as unknown as ComplianceService);
    const ctx = { getType: () => 'ws' } as unknown as ExecutionContext;
    await lastValueFrom(interceptor.intercept(ctx, { handle: () => of(1) }));
    expect(record).not.toHaveBeenCalled();
  });
});

describe('redact', () => {
  it.each(['password', 'newPassword', 'currentPassword', 'passwordHash', 'refreshToken', 'accessToken', 'token', 'apiKey', 'api_key', 'private_key', 'clientSecret', 'authorization', 'cookie', 'otp', 'pin', 'credentials'])(
    'masks %s',
    key => expect(redact({ [key]: 'v' })).toEqual({ [key]: '[redacted]' }),
  );

  it.each(['mapping', 'email', 'name', 'shipping', 'footprint', 'passportNumber'])('keeps %s', key => {
    expect(redact({ [key]: 'v' })).toEqual({ [key]: 'v' });
  });

  it('cuts long strings, long arrays and deep nesting', () => {
    const out = redact({ s: 'x'.repeat(600), arr: Array.from({ length: 25 }, (_, i) => i), a: { b: { c: { d: { e: 1 } } } } }) as any;
    expect(out.s).toHaveLength(501);
    expect(out.arr).toHaveLength(21);
    expect(out.arr[20]).toBe('…5 more');
    expect(out.a.b.c.d).toBe('[nested]');
  });
});

describe('redactBody', () => {
  it('summarises oversized bodies', () => {
    const rows = Array.from({ length: 20 }, () => Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${i}`, 'x'.repeat(50)])));
    expect(redactBody({ rows, source: 'sheet' })).toEqual({ truncated: true, bytes: expect.any(Number), keys: ['rows', 'source'] });
  });

  it('keeps small bodies as redact() output', () => {
    expect(redactBody({ a: 1, password: 'p' })).toEqual({ a: 1, password: '[redacted]' });
  });
});
