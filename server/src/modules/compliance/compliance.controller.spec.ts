import { BadRequestException } from '@nestjs/common';
import { ComplianceController, csvCell, parseAnchor } from './compliance.controller';
import { ComplianceService } from './compliance.service';

describe('csvCell', () => {
  it.each(['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd'])('neutralises formula %j', v => {
    expect(csvCell(v).startsWith(`"'`)).toBe(true);
  });

  it('doubles quotes and wraps in quotes', () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it('serialises objects as JSON', () => {
    expect(csvCell({ a: 1, b: 'x' })).toBe('"{""a"":1,""b"":""x""}"');
  });

  it('renders null/undefined as empty and numbers as text', () => {
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
    expect(csvCell(42)).toBe('"42"');
  });
});

describe('parseAnchor', () => {
  const hash = 'A'.repeat(64);
  it('returns undefined when not given', () => expect(parseAnchor()).toBeUndefined());
  it('parses and lower-cases', () => expect(parseAnchor('12', hash)).toEqual({ seq: 12, hash: 'a'.repeat(64) }));
  it.each([['0', hash], ['1.5', hash], ['x', hash], ['3', 'abc'], ['3', undefined]])('rejects %j / %j', (s, h) => {
    expect(() => parseAnchor(s, h)).toThrow(BadRequestException);
  });
});

describe('ComplianceController', () => {
  it('head() and verify() wrap results in {data}', async () => {
    const svc = {
      head: jest.fn().mockResolvedValue({ seq: 3, hash: 'h', occurredAt: null }),
      verify: jest.fn().mockResolvedValue({ ok: true, checked: 3 }),
    };
    const ctrl = new ComplianceController(svc as unknown as ComplianceService);
    await expect(ctrl.head()).resolves.toEqual({ data: { seq: 3, hash: 'h', occurredAt: null } });
    await expect(ctrl.verify('3', 'f'.repeat(64))).resolves.toEqual({ data: { ok: true, checked: 3 } });
    expect(svc.verify).toHaveBeenCalledWith({ anchor: { seq: 3, hash: 'f'.repeat(64) } });
  });

  it('export() pins maxSeq and writes a CSV with a BOM', async () => {
    const row = { seq: '1', occurredAt: new Date('2026-01-01T00:00:00Z'), actorName: '=cmd', details: { a: 1 }, hash: 'h' };
    const svc = {
      head: jest.fn().mockResolvedValue({ seq: 1, hash: 'h', occurredAt: null }),
      find: jest.fn().mockResolvedValue({ data: [row], meta: {} }),
    };
    const res = { setHeader: jest.fn(), send: jest.fn() };
    await new ComplianceController(svc as unknown as ComplianceService).export({ outcome: 'denied' }, res as never);
    expect(svc.find).toHaveBeenCalledWith({ outcome: 'denied', maxSeq: 1, page: 1, limit: 500 });
    const body: string = res.send.mock.calls[0][0];
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body).toContain(`"'=cmd"`);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
  });
});
