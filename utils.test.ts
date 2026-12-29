import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatDate, getAge, formatCurrency, EXCHANGE_RATES, convertToAED, getExchangeRateDate, getAllCurrencies,
  hasExchangeRate, sumInAED,
  getStatusPillClasses, getSubStatusPillClasses, getStatusPillStyle, exportToCsv, fileToBase64,
} from './utils';
import type { Loan } from './types';

describe('formatDate', () => {
  it('formats ISO dates and date-only strings as "D Mon YYYY"', () => {
    expect(formatDate('2026-04-05')).toBe('5 Apr 2026');
    expect(formatDate('2026-12-31T23:00:00Z')).toBe('31 Dec 2026');
  });

  it.each([[null], [undefined], ['']])('returns N/A for %j', v => {
    expect(formatDate(v)).toBe('N/A');
  });

  it('flags unparseable input', () => {
    expect(formatDate('next tuesday')).toBe('Invalid Date');
  });
});

describe('getAge', () => {
  afterEach(() => vi.useRealTimers());

  it('counts full years only, turning over on the birthday', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-29T12:00:00Z'));
    expect(getAge('1990-09-29')).toBe(36);
    expect(getAge('1990-09-30')).toBe(35);
    expect(getAge('1990-10-01')).toBe(35);
  });

  it.each([[null], [undefined], ['garbage']])('returns N/A for %j', v => {
    expect(getAge(v)).toBe('N/A');
  });
});

describe('formatCurrency', () => {
  it('prefixes the currency and rounds to whole units with thousands separators', () => {
    expect(formatCurrency(1234.56, 'SAR')).toBe('SAR 1,235');
    expect(formatCurrency(1500000, 'AED')).toBe('AED 1,500,000');
    expect(formatCurrency(0, 'KWD')).toBe('KWD 0');
    expect(formatCurrency(-1000, 'AED')).toBe('AED -1,000');
  });

  it('defaults to AED when the currency is missing', () => {
    expect(formatCurrency(10, null)).toBe('AED 10');
    expect(formatCurrency(10, undefined)).toBe('AED 10');
    expect(formatCurrency(10, '')).toBe('AED 10');
  });

  it.each([[null], [undefined], [NaN]])('returns N/A for amount %j', v => {
    expect(formatCurrency(v, 'AED')).toBe('N/A');
  });
});

describe('currency conversion', () => {
  it.each([
    ['AED', 100, 100],
    ['SAR', 100, 98],
    ['BHD', 100, 974],
    ['KWD', 100, 1195],
  ] as const)('converts %s %d to AED %d', (currency, amount, expected) => {
    expect(convertToAED(amount, currency as Loan['currency'])).toBeCloseTo(expected, 6);
  });

  it('treats an unknown currency as AED (1:1)', () => {
    expect(convertToAED(250, 'XYZ' as Loan['currency'])).toBe(250);
  });

  it('has a positive rate for every listed currency, with AED as the base', () => {
    expect(EXCHANGE_RATES.AED).toBe(1);
    for (const c of getAllCurrencies()) expect(EXCHANGE_RATES[c]).toBeGreaterThan(0);
    expect(getAllCurrencies()).toEqual(expect.arrayContaining(['AED', 'SAR', 'BHD', 'KWD']));
  });

  it('reports the rate date', () => {
    expect(getExchangeRateDate()).toBe('1 April 2026');
  });
});

describe('hasExchangeRate', () => {
  it('is true for a listed currency', () => {
    // Arrange
    const currency = 'KWD';

    // Act
    const result = hasExchangeRate(currency);

    // Assert
    expect(result).toBe(true);
  });

  it.each([['PKR'], [''], [null], [undefined], ['toString']])('is false for %j, which has no rate', currency => {
    expect(hasExchangeRate(currency)).toBe(false);
  });
});

describe('sumInAED', () => {
  type Row = { amount?: number | null; currency?: string | null };
  const amountOf = (r: Row) => r.amount;
  const currencyOf = (r: Row) => r.currency;

  it('converts each amount with its own currency before adding (mixed currencies)', () => {
    // Arrange
    const rows: Row[] = [
      { amount: 1000, currency: 'AED' },
      { amount: 1000, currency: 'SAR' },
      { amount: 100, currency: 'BHD' },
      { amount: 10, currency: 'KWD' },
    ];
    const expected = 1000 + 1000 * EXCHANGE_RATES.SAR + 100 * EXCHANGE_RATES.BHD + 10 * EXCHANGE_RATES.KWD;

    // Act
    const total = sumInAED(rows, amountOf, currencyOf);

    // Assert
    expect(total).toBeCloseTo(expected, 6);
    expect(total).not.toBe(2110); // the unconverted face-value sum
  });

  it('equals the plain sum when every amount is already in AED', () => {
    // Arrange
    const rows: Row[] = [{ amount: 250, currency: 'AED' }, { amount: 750, currency: 'AED' }];

    // Act
    const total = sumInAED(rows, amountOf, currencyOf);

    // Assert
    expect(total).toBe(1000);
  });

  it('returns 0 for an empty list', () => {
    expect(sumInAED([] as Row[], amountOf, currencyOf)).toBe(0);
  });

  it('counts a missing amount as 0 and keeps the rest', () => {
    // Arrange
    const rows: Row[] = [{ amount: undefined, currency: 'KWD' }, { amount: null, currency: 'SAR' }, { amount: 10, currency: 'KWD' }];

    // Act
    const total = sumInAED(rows, amountOf, currencyOf);

    // Assert
    expect(total).toBeCloseTo(10 * EXCHANGE_RATES.KWD, 6);
  });

  it('keeps an amount whose currency is missing or has no rate, at face value', () => {
    // Arrange
    const rows: Row[] = [{ amount: 500, currency: 'PKR' }, { amount: 300, currency: undefined }, { amount: 100, currency: 'BHD' }];

    // Act
    const total = sumInAED(rows, amountOf, currencyOf);

    // Assert
    expect(total).toBeCloseTo(500 + 300 + 100 * EXCHANGE_RATES.BHD, 6);
  });
});

describe('getStatusPillClasses', () => {
  it.each([
    ['Dispute', 'pill-danger'], ['NITP', 'pill-danger'], ['expire', 'pill-danger'],
    ['Under Nego', 'pill-warning'], ['FIP', 'pill-warning'], ['WIP', 'pill-warning'], ['WDS', 'pill-warning'],
    ['PTP', 'pill-success'], ['Closed', 'pill-success'],
    ['CB', 'pill-primary'], ['NCC', 'pill-primary'], ['UTR', 'pill-primary'], ['DXB', 'pill-primary'],
    ['Withdrawn', 'pill-secondary'], ['NIP', 'pill-secondary'], ['anything else', 'pill-secondary'], ['', 'pill-secondary'],
  ])('%j -> %s', (status, cls) => {
    expect(getStatusPillClasses(status)).toBe(cls);
  });
});

describe('getSubStatusPillClasses', () => {
  it.each([
    ['Paid', 'pill-success'], ['Partially Paid', 'pill-success'],
    ['Promise to Pay', 'pill-primary'], ['Under Negotiation', 'pill-primary'], ['Follow Up', 'pill-primary'],
    ['Legal Issue', 'pill-danger'], ['Refused to Pay', 'pill-danger'], ['Not Interested', 'pill-danger'], ['Cheque Returned', 'pill-danger'],
    ['Under Tracing', 'pill-warning'], ['In Process', 'pill-warning'], ['Email Sent', 'pill-warning'],
    ['Something', 'pill-secondary'], ['', 'pill-secondary'],
  ])('%j -> %s', (status, cls) => {
    expect(getSubStatusPillClasses(status)).toBe(cls);
  });
});

describe('getStatusPillStyle', () => {
  it.each([
    ['PTP', 'bg-pill-green-bg text-pill-green-text'],
    ['Under Nego', 'bg-pill-orange-bg text-pill-orange-text'],
    ['Follow Up', 'bg-pill-blue-bg text-pill-blue-text'],
    ['WIP', 'bg-pill-red-bg text-pill-red-text'],
  ] as const)('%s', (status, cls) => {
    expect(getStatusPillStyle(status)).toBe(cls);
  });

  it('falls back to grey for unexpected values', () => {
    expect(getStatusPillStyle('Other' as 'PTP')).toBe('bg-gray-200 text-gray-800');
  });
});

describe('exportToCsv', () => {
  // Captures the Blob handed to URL.createObjectURL and the <a> that was clicked.
  const captureDownload = () => {
    const blobs: Blob[] = [];
    const links: HTMLAnchorElement[] = [];
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => { blobs.push(b); return 'blob:test'; }),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      links.push(this);
    });
    return { blobs, links };
  };
  const readBlob = (b: Blob) => new Promise<string>(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(b);
  });

  it('downloads a CSV with headers, nested keys and escaped cells', async () => {
    const { blobs, links } = captureDownload();
    exportToCsv('cases', [
      { id: 1, debtor: { name: 'Khan, Ali' }, note: 'Said "call later"' },
      { id: 2, debtor: null, note: 'line1\nline2' },
    ], { id: 'ID', 'debtor.name': 'Debtor', note: 'Note' });

    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('download')).toBe('cases.csv');
    expect(links[0].getAttribute('href')).toBe('blob:test');
    expect(blobs[0].type).toBe('text/csv;charset=utf-8');
    // BOM first so Excel reads UTF-8 (Arabic/Urdu names) correctly.
    expect(await readBlob(blobs[0])).toBe(
      'ID,Debtor,Note\r\n1,"Khan, Ali","Said ""call later"""\r\n2,,"line1\nline2"\r\n',
    );
    const bytes = await new Promise<Uint8Array>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.readAsArrayBuffer(blobs[0]);
    });
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM (text decoding hides it)
    expect(document.body.contains(links[0])).toBe(false); // cleaned up
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
  });

  // Regression: a data: URI built with encodeURI cut the file off at the first "#" (e.g. "Flat #12").
  it('keeps cells containing "#"', async () => {
    const { blobs } = captureDownload();
    exportToCsv('x', [{ a: 'Flat #12', b: 'after' }], { a: 'A', b: 'B' });
    expect(await readBlob(blobs[0])).toContain('Flat #12,after');
  });
});

describe('fileToBase64', () => {
  it('reads a file as a data URL', async () => {
    const file = new File(['hi'], 'a.txt', { type: 'text/plain' });
    await expect(fileToBase64(file)).resolves.toBe('data:text/plain;base64,aGk=');
  });
});
