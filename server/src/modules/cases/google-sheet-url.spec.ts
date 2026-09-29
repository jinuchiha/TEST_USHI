import { toCsvExportUrl } from './google-sheet-url';

const EXPORT = (id: string, gid = '0') => `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
const PUB = (id: string, gid?: string) => `https://docs.google.com/spreadsheets/d/e/${id}/pub?output=csv${gid ? `&gid=${gid}` : ''}`;

describe('toCsvExportUrl', () => {
  describe('shared links', () => {
    it.each([
      ['https://docs.google.com/spreadsheets/d/AbC-1_x/edit#gid=123', EXPORT('AbC-1_x', '123')],
      ['https://docs.google.com/spreadsheets/d/AbC/edit?usp=sharing', EXPORT('AbC')],
      ['https://docs.google.com/spreadsheets/d/AbC', EXPORT('AbC')],
      ['https://docs.google.com/spreadsheets/d/AbC/', EXPORT('AbC')],
      ['https://docs.google.com/spreadsheets/d/AbC/edit?gid=42', EXPORT('AbC', '42')],
      ['https://docs.google.com/spreadsheets/d/AbC/edit?gid=42#gid=7', EXPORT('AbC', '7')], // hash wins
      ['https://docs.google.com/spreadsheets/d/AbC/edit#gid=abc', EXPORT('AbC')], // non-numeric -> first tab
      ['https://docs.google.com/spreadsheets/d/AbC/edit?gid=1;DROP', EXPORT('AbC')],
      ['https://docs.google.com/spreadsheets/d/AbC/export?format=csv&gid=9', EXPORT('AbC', '9')], // already an export link
      ['  https://docs.google.com/spreadsheets/d/AbC/edit#gid=5  ', EXPORT('AbC', '5')], // pasted with spaces
      ['https://docs.google.com:443/spreadsheets/d/AbC/edit', EXPORT('AbC')],
    ])('%s', (link, expected) => {
      expect(toCsvExportUrl(link)).toBe(expected);
    });
  });

  describe('"Publish to web" links', () => {
    it.each([
      ['https://docs.google.com/spreadsheets/d/e/2PACX-z/pubhtml?gid=5', PUB('2PACX-z', '5')],
      ['https://docs.google.com/spreadsheets/d/e/2PACX-z/pubhtml', PUB('2PACX-z')],
      ['https://docs.google.com/spreadsheets/d/e/2PACX-z/pub?output=csv', PUB('2PACX-z')],
      ['https://docs.google.com/spreadsheets/d/e/2PACX-z/pubhtml?gid=x1', PUB('2PACX-z')],
    ])('%s', (link, expected) => {
      expect(toCsvExportUrl(link)).toBe(expected);
    });
  });

  describe('rejects anything that is not a Google Sheets link', () => {
    it.each([
      'not a url',
      '',
      'http://docs.google.com/spreadsheets/d/x', // plain http
      'https://evil.com/spreadsheets/d/x',
      'https://docs.google.com.evil.com/spreadsheets/d/x',
      'https://evildocs.google.com/spreadsheets/d/x',
      'https://sheets.google.com/spreadsheets/d/x',
      'https://docs.google.com/document/d/x/edit',
      'https://docs.google.com/spreadsheets/u/0/',
      'https://docs.google.com/spreadsheets/d/',
      'ftp://docs.google.com/spreadsheets/d/x',
      'javascript:alert(1)',
      'file:///etc/passwd',
    ])('%j', link => {
      expect(toCsvExportUrl(link)).toBeNull();
    });
  });

  describe('SSRF safety: output is always rebuilt on docs.google.com from the id only', () => {
    it.each([
      'https://user:pass@docs.google.com/spreadsheets/d/AbC/edit',
      'https://docs.google.com/spreadsheets/d/AbC/edit?redirect=https://evil.com',
      'https://docs.google.com/spreadsheets/d/AbC%2F..%2F..%2Fevil/edit',
      'https://docs.google.com/spreadsheets/d/AbC@evil.com/edit',
      'https://DOCS.GOOGLE.COM/spreadsheets/d/AbC/edit',
    ])('%s', link => {
      const out = toCsvExportUrl(link);
      expect(out).not.toBeNull();
      const url = new URL(out!);
      expect(url.origin).toBe('https://docs.google.com');
      expect(url.username).toBe('');
      expect(url.pathname).toMatch(/^\/spreadsheets\/d\/[\w-]+\/export$/);
      expect(out).not.toContain('evil');
    });
  });

  it('coerces non-string input instead of throwing', () => {
    expect(toCsvExportUrl(123 as unknown as string)).toBeNull();
    expect(toCsvExportUrl(null as unknown as string)).toBeNull();
  });
});
