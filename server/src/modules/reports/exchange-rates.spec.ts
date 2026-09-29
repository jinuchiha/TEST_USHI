import * as fs from 'fs';
import * as path from 'path';
import { EXCHANGE_RATES_TO_AED, toAed, toMoney } from './exchange-rates';

describe('exchange rates', () => {
  it('match the frontend table in /utils.ts (drift guard)', () => {
    const utils = fs.readFileSync(path.resolve(__dirname, '../../../../utils.ts'), 'utf8');
    const block = utils.match(/export const EXCHANGE_RATES[^=]*=\s*\{([\s\S]*?)\};/);
    expect(block).not.toBeNull();
    const frontend = Object.fromEntries(
      [...(block as RegExpMatchArray)[1].matchAll(/'([A-Z]{3})'\s*:\s*([\d.]+)/g)].map(m => [m[1], Number(m[2])]),
    );
    expect(frontend).toEqual({ ...EXCHANGE_RATES_TO_AED });
  });

  it('converts to AED and treats unknown/missing currency as 1:1 like convertToAED', () => {
    expect(toAed(100, 'KWD')).toBeCloseTo(1195);
    expect(toAed(100, 'kwd')).toBeCloseTo(1195);
    expect(toAed(100, 'XYZ')).toBe(100);
    expect(toAed(100, null)).toBe(100);
  });

  it('toMoney keeps per-currency sums and an AED total, skipping zeros', () => {
    const m = toMoney([['AED', 1000], ['SAR', 500], ['KWD', 10], ['SAR', 500], ['BHD', 0]]);
    expect(m.byCurrency).toEqual({ AED: 1000, SAR: 1000, KWD: 10 });
    expect(m.aed).toBeCloseTo(1000 + 980 + 119.5, 2);
  });
});
