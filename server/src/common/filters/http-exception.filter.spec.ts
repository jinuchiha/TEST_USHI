import { ArgumentsHost, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { GlobalExceptionFilter } from './http-exception.filter';
import { ComplianceService } from '../../modules/compliance/compliance.service';

function setup() {
  const record = jest.fn().mockResolvedValue(undefined);
  const filter = new GlobalExceptionFilter({ record } as unknown as ComplianceService);
  const json = jest.fn();
  const response = { status: jest.fn(() => ({ json })) };
  const run = (exception: unknown, req: Record<string, any>) => {
    const request = { method: 'GET', url: req.path, headers: { 'user-agent': 'jest' }, ip: '10.0.0.1', body: {}, ...req };
    const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => request }) } as unknown as ArgumentsHost;
    filter.catch(exception, host);
  };
  return { record, run, response };
}

describe('GlobalExceptionFilter compliance hook', () => {
  it('records a 403 from a guard as access.denied', () => {
    const { record, run, response } = setup();
    run(new ForbiddenException('Insufficient role'), { path: '/api/compliance/events', user: { id: 'u1', role: 'OFFICER', name: 'Ali' } });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'access.denied', outcome: 'denied', actorName: 'Ali', details: expect.objectContaining({ status: 403, path: '/api/compliance/events' }) }),
    );
    expect(response.status).toHaveBeenCalledWith(403);
  });

  it('records a 401 on login with the attempted email, never the password', () => {
    const { record, run } = setup();
    run(new UnauthorizedException('Invalid credentials'), { method: 'POST', path: '/api/auth/login', body: { email: 'x@y.co', password: 'pw123' } });
    expect(record).toHaveBeenCalledTimes(1);
    const ev = record.mock.calls[0][0];
    expect(ev).toMatchObject({ action: 'auth.login', outcome: 'denied', actorName: 'x@y.co' });
    expect(JSON.stringify(ev)).not.toContain('pw123');
  });

  it('does not record a 401 elsewhere (normal token expiry)', () => {
    const { record, run } = setup();
    run(new UnauthorizedException(), { path: '/api/cases' });
    expect(record).not.toHaveBeenCalled();
  });

  it('does not record other statuses', () => {
    const { record, run } = setup();
    run(new NotFoundException(), { path: '/api/cases/x' });
    run(new Error('boom'), { path: '/api/cases/x' });
    expect(record).not.toHaveBeenCalled();
  });

  it('does not duplicate what the interceptor already recorded', () => {
    const { record, run } = setup();
    run(new ForbiddenException(), { path: '/api/loans', complianceRecorded: true });
    expect(record).not.toHaveBeenCalled();
  });

  it('works without a ComplianceService', () => {
    const filter = new GlobalExceptionFilter();
    const json = jest.fn();
    const host = {
      switchToHttp: () => ({ getResponse: () => ({ status: () => ({ json }) }), getRequest: () => ({ path: '/x', url: '/x', headers: {} }) }),
    } as unknown as ArgumentsHost;
    expect(() => filter.catch(new ForbiddenException(), host)).not.toThrow();
    expect(json).toHaveBeenCalled();
  });
});
