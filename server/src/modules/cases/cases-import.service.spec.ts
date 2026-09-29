import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import {
  CasesImportService, CsvRow, parseAmount, cleanDate, REQUIRED_FIELDS,
} from './cases-import.service';
import { Case } from './entities/case.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Loan } from '../loans/entities/loan.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Action } from '../actions/entities/action.entity';
import { User } from '../users/entities/user.entity';

// ─── Mock TypeORM repositories ──────────────────────────────────────────────

type Row = Record<string, unknown>;

interface MockQb {
  whereArgs: unknown[];
  select: jest.Mock; where: jest.Mock; insert: jest.Mock; into: jest.Mock;
  values: jest.Mock; orIgnore: jest.Mock; execute: jest.Mock; getMany: jest.Mock;
}

interface MockRepo {
  createQueryBuilder: jest.Mock;
  save: jest.Mock;
  create: jest.Mock;
  /** Every array passed to insert().into().values(), in call order. */
  inserted: Row[][];
}

/** `getMany` receives the builder so it can answer based on the where() params. */
function makeRepo(getMany: (qb: MockQb) => unknown[] = () => []): MockRepo {
  const inserted: Row[][] = [];
  const createQueryBuilder = jest.fn(() => {
    const qb = { whereArgs: [] } as unknown as MockQb;
    const chain = () => jest.fn(() => qb);
    qb.select = chain();
    qb.where = jest.fn((...args: unknown[]) => { qb.whereArgs = args; return qb; });
    qb.insert = chain();
    qb.into = chain();
    qb.values = jest.fn((v: Row[]) => { inserted.push(v); return qb; });
    qb.orIgnore = chain();
    qb.execute = jest.fn(async () => ({ identifiers: [] }));
    qb.getMany = jest.fn(async () => getMany(qb));
    return qb;
  });
  return {
    createQueryBuilder,
    save: jest.fn(async (x: unknown) => x),
    create: jest.fn((x: unknown) => x),
    inserted,
  };
}

const OFFICER_A = '11111111-1111-1111-1111-111111111111';
const OFFICER_B = '22222222-2222-2222-2222-222222222222';
const DEFAULT_OFFICER = '33333333-3333-3333-3333-333333333333';
const IMPORTER = '99999999-9999-9999-9999-999999999999';

interface Setup {
  loans?: Row[];
  debtors?: Row[];
  users?: Row[];
}

function setup({ loans = [], debtors = [], users = [] }: Setup = {}) {
  const casesRepo = makeRepo();
  const debtorsRepo = makeRepo(() => debtors);
  const loansRepo = makeRepo(() => loans);
  const auditRepo = makeRepo();
  const actionsRepo = makeRepo();
  const usersRepo = makeRepo(qb => {
    const params = qb.whereArgs[1] as { ids?: string[] } | undefined;
    return params?.ids ? users.filter(u => params.ids!.includes(u.id as string)) : users;
  });
  const cast = <T extends object>(r: MockRepo) => r as unknown as Repository<T>;
  const service = new CasesImportService(
    cast<Case>(casesRepo), cast<Debtor>(debtorsRepo), cast<Loan>(loansRepo),
    cast<AuditLog>(auditRepo), cast<Action>(actionsRepo), cast<User>(usersRepo),
  );
  return { service, casesRepo, debtorsRepo, loansRepo, auditRepo, actionsRepo, usersRepo };
}

/** Standalone instance for the pure methods (no repositories touched). */
const pure = setup().service;

const MAPPING = {
  name: 'Name', accountNumber: 'Account', currentBalance: 'O/S', bank: 'Bank', cnic: 'CNIC',
  currency: 'Currency', officer: 'Officer', phone: 'Phone',
};

const row = (over: Partial<Record<string, string>> = {}): CsvRow => ({
  Name: 'Ali Khan', Account: 'ACC-1', 'O/S': '1,000', Bank: 'ENBD', CNIC: '', Currency: 'AED', Officer: '', Phone: '',
  ...over,
} as CsvRow);

const flat = (r: MockRepo) => r.inserted.flat();

// ─── parseAmount ────────────────────────────────────────────────────────────

describe('parseAmount', () => {
  it.each([
    ['AED 12,345.50', 12345.5],
    ['12 345', 12345],
    ['(1,200)', -1200],
    ['-500', -500],
    ['AED -1,000', -1000],
    ['  7,500.00  ', 7500],
    ['0', 0],
  ])('parses %j -> %d', (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it.each([[undefined], [''], ['n/a'], ['—']])('returns 0 for unparseable %j', raw => {
    expect(parseAmount(raw)).toBe(0);
  });

  // Regression (was a bug, now fixed): cases-import.service.ts:53 strips every non-digit except "." and "-" but keeps the dot of a
  // currency abbreviation, so "Dhs. 5,000" -> ".5000" -> 0.5 and the O/S balance is stored as 0.5.
  it('ignores the dot in currency prefixes like "Dhs." / "Rs."', () => {
    expect(parseAmount('Dhs. 5,000')).toBe(5000); // actual: 0.5
    expect(parseAmount('Rs. 12,000')).toBe(12000); // actual: 0.12
  });
});

// ─── cleanDate ──────────────────────────────────────────────────────────────

describe('cleanDate', () => {
  it('reads numeric dates day-first (UAE / Pakistan convention)', () => {
    expect(cleanDate('05/04/2026')).toBe('2026-04-05');
    expect(cleanDate('5.4.2026')).toBe('2026-04-05');
    expect(cleanDate('5-4-2026')).toBe('2026-04-05');
  });

  it('falls back to month-first only when the second part cannot be a month', () => {
    expect(cleanDate('04/25/2026')).toBe('2026-04-25');
  });

  it('expands two-digit years into the 2000s', () => {
    expect(cleanDate('5/4/26')).toBe('2026-04-05');
  });

  it('passes ISO dates through', () => {
    expect(cleanDate('2026-04-05')).toBe('2026-04-05');
  });

  it.each([[''], ['   '], [undefined], ['13/13/2026'], ['00/05/2026'], ['not a date']])('returns null for %j', s => {
    expect(cleanDate(s)).toBeNull();
  });

  // Regression (was a bug, now fixed): cases-import.service.ts:69 only checks day <= 31, so impossible dates reach the DB insert.
  // Postgres rejects '2026-02-31', which fails the whole 200-row insert chunk.
  it('rejects impossible calendar dates like 31/02/2026', () => {
    expect(cleanDate('31/02/2026')).toBeNull(); // actual: '2026-02-31'
  });

  // Regression (was a bug, now fixed): cases-import.service.ts:67 always prefixes "20", so a two-digit DOB year becomes a future date.
  it('two-digit birth years land in the past', () => {
    expect(cleanDate('01/01/85')).toBe('1985-01-01'); // actual: '2085-01-01'
  });

  // Regression (was a bug, now fixed): cases-import.service.ts:72-73 parses text dates in server local time and then formats in UTC,
  // so on a UTC+ host (e.g. TZ=Asia/Dubai) "12 Jan 2026" becomes '2026-01-11'.
  it('text dates like "12 Jan 2026" do not shift a day on UTC+ hosts', () => {
    expect(cleanDate('12 Jan 2026')).toBe('2026-01-12');
  });
});

// ─── parseCsv ───────────────────────────────────────────────────────────────

describe('parseCsv', () => {
  it('strips a UTF-8 BOM from the first header', () => {
    const { headers } = pure.parseCsv('﻿Name,Account\nAli,1');
    expect(headers).toEqual(['Name', 'Account']);
  });

  it('keeps commas and newlines inside quoted fields', () => {
    const { rows } = pure.parseCsv('Name,Address\r\n"Khan, Ali","Line1\nLine2"\r\n');
    expect(rows).toEqual([{ Name: 'Khan, Ali', Address: 'Line1\nLine2' }]);
  });

  it('unescapes doubled quotes', () => {
    const { rows } = pure.parseCsv('Name,Note\n"Say ""hi""","a ""b"" c"');
    expect(rows[0]).toEqual({ Name: 'Say "hi"', Note: 'a "b" c' });
  });

  it('handles CRLF, LF and lone CR line endings and skips blank lines', () => {
    const { rows } = pure.parseCsv('A,B\r\n1,2\n\n3,4\r5,6\r\n,\r\n');
    expect(rows).toEqual([{ A: '1', B: '2' }, { A: '3', B: '4' }, { A: '5', B: '6' }]);
  });

  it('trims unquoted values and fills short rows with empty strings', () => {
    const { rows } = pure.parseCsv('A,B,C\n  x  ,y');
    expect(rows).toEqual([{ A: 'x', B: 'y', C: '' }]);
  });

  it('parses a final record without a trailing newline', () => {
    expect(pure.parseCsv('A\n1\n2').rows).toHaveLength(2);
  });

  it.each([[''], ['Name,Account'], ['Name,Account\n\n\n'], ['﻿']])('rejects %j (no data rows)', csv => {
    expect(() => pure.parseCsv(csv)).toThrow(BadRequestException);
  });
});

// ─── detectFieldMapping / missingRequired / buildPreview ────────────────────

describe('detectFieldMapping', () => {
  it('prefers exact header matches over substring matches', () => {
    const m = pure.detectFieldMapping(['Bank Name', 'Customer Name', 'Account No', 'O/S', 'Sub Status', 'Status']);
    expect(m.name).toBe('Customer Name');
    expect(m.bank).toBe('Bank Name');
    expect(m.subStatus).toBe('Sub Status');
    expect(m.crmStatus).toBe('Status');
    expect(m.currentBalance).toBe('O/S');
    expect(m.accountNumber).toBe('Account No');
  });

  it('only matches whole words in the substring pass', () => {
    const m = pure.detectFieldMapping(['Cost Centre', 'Customer Full Name']);
    expect(m.currentBalance).toBeUndefined();
    expect(m.name).toBe('Customer Full Name');
  });

  it('is case- and whitespace-insensitive', () => {
    const m = pure.detectFieldMapping(['  DEBTOR   NAME ', 'account  number', 'OUTSTANDING']);
    expect(m).toMatchObject({ name: '  DEBTOR   NAME ', accountNumber: 'account  number', currentBalance: 'OUTSTANDING' });
  });

  it('never maps one header to two fields', () => {
    const m = pure.detectFieldMapping(['Name', 'Account', 'Balance', 'Status', 'Number', 'Bank Name']);
    const headers = Object.values(m);
    expect(new Set(headers).size).toBe(headers.length);
  });

  it('lets admin overrides win over auto-detection', () => {
    const m = pure.detectFieldMapping(['Name', 'Client', 'Acct', 'Due'], { name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' });
    expect(m.name).toBe('Client');
    expect(m.accountNumber).toBe('Acct');
    expect(m.currentBalance).toBe('Due');
    // The auto-detectable "Name" header is not stolen by any other field.
    expect(Object.values(m)).not.toContain('Name');
  });

  it('ignores stale overrides (header gone) and unknown fields', () => {
    const m = pure.detectFieldMapping(['Client', 'Acct', 'Due'], {
      name: 'Client', accountNumber: 'Acct', currentBalance: 'Due', phone: 'Gone', notAField: 'Client',
    });
    expect(m).toEqual({ name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' });
  });

  it('does not let two overrides claim the same header', () => {
    const m = pure.detectFieldMapping(['Client'], { name: 'Client', address: 'Client' });
    expect(m).toEqual({ name: 'Client' });
  });

  it('treats null overrides as none', () => {
    expect(pure.detectFieldMapping(['Name'], null)).toEqual({ name: 'Name' });
  });
});

describe('missingRequired', () => {
  it('lists every required field that is not mapped', () => {
    expect(pure.missingRequired({})).toEqual([...REQUIRED_FIELDS]);
    expect(pure.missingRequired({ name: 'N' })).toEqual(['accountNumber', 'currentBalance']);
    expect(pure.missingRequired({ name: 'N', accountNumber: 'A', currentBalance: 'B' })).toEqual([]);
  });
});

describe('buildPreview', () => {
  it('returns the mapping, up to 5 sample rows and the unmapped columns', () => {
    const headers = ['Name', 'Account', 'O/S', 'Random'];
    const rows = Array.from({ length: 8 }, (_, i) => ({ Name: `n${i}`, Account: `${i}`, 'O/S': '1', Random: 'x' }));
    const p = pure.buildPreview(headers, rows, null);
    expect(p.sampleRows).toHaveLength(5);
    expect(p.rowCount).toBe(8);
    expect(p.unmappedFields).toEqual(['Random']);
    expect(p.missingRequired).toEqual([]);
    expect(p.requiredFields).toEqual([...REQUIRED_FIELDS]);
    expect(p.fields).toEqual(expect.arrayContaining(['name', 'officer', 'currency']));
  });
});

// ─── importCases ────────────────────────────────────────────────────────────

describe('importCases', () => {
  it('creates linked debtor, loan, case and action records for each new row', async () => {
    const { service, debtorsRepo, loansRepo, casesRepo, actionsRepo } = setup();
    const res = await service.importCases(
      [row({ Phone: '0501234567; 0559999999', CNIC: '42101-1234567-1' })], MAPPING, DEFAULT_OFFICER, IMPORTER, 'Sheet X',
    );

    expect(res).toMatchObject({ imported: 1, skipped: 0, errors: [], balanceChanges: [], balanceChangeCount: 0 });
    const [debtor] = flat(debtorsRepo);
    const [loan] = flat(loansRepo);
    const [kase] = flat(casesRepo);
    const [action] = flat(actionsRepo);

    expect(debtor).toMatchObject({ name: 'Ali Khan', phones: ['0501234567', '0559999999'], emails: [], cnic: '42101-1234567-1' });
    expect(loan).toMatchObject({ debtorId: debtor.id, accountNumber: 'ACC-1', currentBalance: 1000, bank: 'ENBD', currency: 'AED' });
    expect(kase).toMatchObject({ debtorId: debtor.id, loanId: loan.id, assignedOfficerId: DEFAULT_OFFICER, crmStatus: 'CB', statusCode: 'NEW' });
    expect(action).toMatchObject({ caseId: kase.id, type: 'Case Created', officerId: DEFAULT_OFFICER, notes: 'Imported from Sheet X' });
  });

  it('writes an audit log entry with the counts and source label', async () => {
    const { service, auditRepo } = setup({ loans: [{ accountNumber: 'ACC-1', bank: 'ENBD', currentBalance: '1000' }] });
    await service.importCases([row(), row({ Account: 'ACC-2' })], MAPPING, '', IMPORTER, 'CSV test.csv');
    expect(auditRepo.save).toHaveBeenCalledTimes(1);
    expect(auditRepo.create).toHaveBeenCalledWith({
      userId: IMPORTER, caseId: null, details: 'Bulk import (CSV test.csv): 1 cases imported, 1 skipped',
    });
  });

  it('skips rows missing a name or account number', async () => {
    const { service } = setup();
    const res = await service.importCases([row({ Name: '' }), row({ Account: '' })], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(0);
    expect(res.skipped).toBe(2);
    expect(res.errors).toEqual(['Row 1: Missing name or account number', 'Row 2: Missing name or account number']);
  });

  it('skips accounts already in the DB (account + bank, case-insensitive)', async () => {
    const { service, loansRepo } = setup({ loans: [{ accountNumber: 'acc-1 ', bank: 'enbd', currentBalance: '1000.00' }] });
    const res = await service.importCases([row({ Account: 'ACC-1', Bank: 'ENBD' })], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(0);
    expect(res.skipped).toBe(1);
    expect(res.errors[0]).toBe('Row 1: Ali Khan — Account ACC-1 already in DB');
    expect(loansRepo.inserted).toHaveLength(0);
  });

  it('imports the same account number under a different bank', async () => {
    const { service } = setup({ loans: [{ accountNumber: 'ACC-1', bank: 'ENBD', currentBalance: 1000 }] });
    const res = await service.importCases([row({ Bank: 'ADCB' })], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(1);
  });

  it('reports balance changes for existing accounts without overwriting them', async () => {
    const { service } = setup({
      loans: [
        { accountNumber: 'ACC-1', bank: 'ENBD', currentBalance: '1000' },
        { accountNumber: 'ACC-2', bank: 'ENBD', currentBalance: '500' },
        { accountNumber: 'ACC-3', bank: 'ENBD', currentBalance: '200' },
      ],
    });
    const res = await service.importCases([
      row({ Account: 'ACC-1', 'O/S': '800' }), // dropped
      row({ Account: 'ACC-2', 'O/S': '500.40' }), // < 1 difference: ignored
      row({ Account: 'ACC-3', 'O/S': '1,200', Name: 'Sara' }), // increased
    ], MAPPING, '', IMPORTER);

    expect(res.skipped).toBe(3);
    expect(res.balanceChangeCount).toBe(2);
    expect(res.balanceChanges).toEqual([
      { accountNumber: 'ACC-1', bank: 'ENBD', name: 'Ali Khan', crmBalance: 1000, sheetBalance: 800 },
      { accountNumber: 'ACC-3', bank: 'ENBD', name: 'Sara', crmBalance: 200, sheetBalance: 1200 },
    ]);
  });

  it('caps the listed balance changes at 200 but counts all of them', async () => {
    const loans = Array.from({ length: 250 }, (_, i) => ({ accountNumber: `A${i}`, bank: 'ENBD', currentBalance: 100 }));
    const { service } = setup({ loans });
    const rows = loans.map((l, i) => row({ Account: l.accountNumber, 'O/S': String(50 + i) }));
    const res = await service.importCases(rows, MAPPING, '', IMPORTER);
    expect(res.balanceChangeCount).toBe(249); // A50 still equals 100
    expect(res.balanceChanges).toHaveLength(200);
  });

  it('does not report balance changes when no O/S column is mapped', async () => {
    const { service } = setup({ loans: [{ accountNumber: 'ACC-1', bank: 'ENBD', currentBalance: 1000 }] });
    const { currentBalance: _drop, ...noBalance } = MAPPING;
    const res = await service.importCases([row()], noBalance, '', IMPORTER);
    expect(res.balanceChangeCount).toBe(0);
    expect(res.skipped).toBe(1);
  });

  it('skips duplicates within the same file', async () => {
    const { service, loansRepo } = setup();
    const res = await service.importCases([row(), row({ Name: 'Copy', Account: ' acc-1', Bank: 'enbd ' })], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(1);
    expect(res.errors).toEqual(['Row 2: Copy — duplicate within file']);
    expect(flat(loansRepo)).toHaveLength(1);
  });

  it('dedupes on CNIC digits against the DB', async () => {
    const { service } = setup({ debtors: [{ cnic: '42101-1234567-1' }, { cnic: null }] });
    const res = await service.importCases([row({ CNIC: '4210112345671' })], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(0);
    expect(res.errors).toEqual(['Row 1: Ali Khan — CNIC already exists']);
  });

  it('dedupes on CNIC within the file', async () => {
    const { service } = setup();
    const res = await service.importCases([
      row({ CNIC: '42101-1234567-1' }),
      row({ Account: 'ACC-2', CNIC: '4210112345671', Name: 'Twin' }),
    ], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(1);
    expect(res.errors).toEqual(['Row 2: Twin — CNIC duplicated within file']);
  });

  it('ignores CNICs shorter than 10 digits for dedupe', async () => {
    const { service } = setup({ debtors: [{ cnic: '12345' }] });
    const res = await service.importCases([row({ CNIC: '12345' }), row({ Account: 'ACC-2', CNIC: '12345' })], MAPPING, '', IMPORTER);
    expect(res.imported).toBe(2);
  });

  it.each([
    ['sar', 'SAR'],
    [' kwd ', 'KWD'],
    ['BHD', 'BHD'],
    ['Dirham', 'AED'],
    ['USD', 'AED'],
    ['', 'AED'],
  ])('normalises currency %j to %j', async (raw, expected) => {
    const { service, loansRepo } = setup();
    await service.importCases([row({ Currency: raw })], MAPPING, '', IMPORTER);
    expect(flat(loansRepo)[0].currency).toBe(expected);
  });

  describe('officer resolution', () => {
    const users = [
      { id: OFFICER_A, name: 'Aleena Khan', agentCode: 'AK', email: 'aleena@crm.test' },
      { id: OFFICER_B, name: 'Hamza Iqbal', agentCode: 'HI', email: null },
    ];

    it.each([
      ['AK', OFFICER_A],
      [' ak ', OFFICER_A],
      ['Aleena Khan', OFFICER_A],
      ['aleena', OFFICER_A],
      ['aleena@crm.test', OFFICER_A],
      ['HI', OFFICER_B],
    ])('maps Officer column %j to the matching user', async (code, expected) => {
      const { service, casesRepo, actionsRepo } = setup({ users });
      await service.importCases([row({ Officer: code })], MAPPING, DEFAULT_OFFICER, IMPORTER);
      expect(flat(casesRepo)[0].assignedOfficerId).toBe(expected);
      expect(flat(actionsRepo)[0].officerId).toBe(expected);
    });

    it('falls back to the default assignee when the code is unknown', async () => {
      const { service, casesRepo } = setup({ users });
      await service.importCases([row({ Officer: 'ZZ' })], MAPPING, DEFAULT_OFFICER, IMPORTER);
      expect(flat(casesRepo)[0].assignedOfficerId).toBe(DEFAULT_OFFICER);
    });

    it('falls back to the importer when the default assignee is not a user id', async () => {
      const { service, casesRepo } = setup({ users });
      await service.importCases([row({ Officer: '' })], MAPPING, 'unassigned', IMPORTER);
      expect(flat(casesRepo)[0].assignedOfficerId).toBe(IMPORTER);
    });

    it('only looks up Officer and Manager users', async () => {
      const { service, usersRepo } = setup({ users });
      await service.importCases([row()], MAPPING, '', IMPORTER);
      const firstQb = usersRepo.createQueryBuilder.mock.results[0].value as MockQb;
      expect(firstQb.where).toHaveBeenCalledWith('u.role IN (:...roles)', { roles: ['Officer', 'Manager'] });
    });

    it('returns per-officer counts sorted by count, with names', async () => {
      const { service } = setup({ users });
      const res = await service.importCases([
        row({ Account: '1', Officer: 'AK' }),
        row({ Account: '2', Officer: 'HI' }),
        row({ Account: '3', Officer: 'HI' }),
        row({ Account: '4', Officer: 'nobody' }),
      ], MAPPING, DEFAULT_OFFICER, IMPORTER);
      expect(res.byOfficer).toEqual([
        { officerId: OFFICER_B, officerName: 'Hamza Iqbal', count: 2 },
        { officerId: OFFICER_A, officerName: 'Aleena Khan', count: 1 },
        { officerId: DEFAULT_OFFICER, officerName: 'Unknown', count: 1 },
      ]);
    });

    it('omits byOfficer when nothing was imported', async () => {
      const { service } = setup({ users });
      const res = await service.importCases([row({ Name: '' })], MAPPING, '', IMPORTER);
      expect(res.byOfficer).toBeUndefined();
    });
  });

  it('maps statuses, flags and dates onto the case', async () => {
    const { service, casesRepo, loansRepo, debtorsRepo } = setup();
    const mapping = {
      ...MAPPING, contactStatus: 'Contact', workStatus: 'Work', cyber: 'Cyber', crmStatus: 'CRM Status',
      subStatus: 'Sub', statusCode: 'Code', date: 'Date', dob: 'DOB', lpd: 'LPD', originalAmount: 'Orig', email: 'Email',
    };
    await service.importCases([row({
      Contact: 'Non Contact', Work: 'non work', Cyber: 'yes', 'CRM Status': ' PTP ', Sub: ' Promise ', Code: 'C1',
      Date: '01/02/2026', DOB: '15/08/1980', LPD: '2026-03-01', Orig: '5,000', Email: 'a@b.c, d@e.f',
    })], mapping, '', IMPORTER);

    expect(flat(casesRepo)[0]).toMatchObject({
      contactStatus: 'Non Contact', workStatus: 'Non Work', cyber: 'Yes', crmStatus: 'PTP', subStatus: 'Promise',
      statusCode: 'C1', creationDate: '2026-02-01',
    });
    expect(flat(loansRepo)[0]).toMatchObject({ originalAmount: 5000, lpd: '2026-03-01', wod: null });
    expect(flat(debtorsRepo)[0]).toMatchObject({ dob: '1980-08-15', emails: ['a@b.c', 'd@e.f'] });
  });

  it('defaults case fields when the columns are absent', async () => {
    const { service, casesRepo } = setup();
    await service.importCases([row()], MAPPING, '', IMPORTER);
    const today = new Date().toISOString().split('T')[0];
    expect(flat(casesRepo)[0]).toMatchObject({
      contactStatus: 'Contact', workStatus: 'Work', cyber: 'No', crmStatus: 'CB', subStatus: '', statusCode: 'NEW',
      tracingStatus: null, creationDate: today,
    });
  });

  it('keeps bank-specific columns as metadata', async () => {
    const { service, loansRepo } = setup();
    await service.importCases([row({ BCE: 'B-7', 'Next IWS': '2026-06-01' } as Record<string, string>)], MAPPING, '', IMPORTER);
    expect(flat(loansRepo)[0].bankMetadata).toMatchObject({ BCE: 'B-7', 'Next IWS': '2026-06-01' });
  });

  // Regression (was a bug, now fixed): cases-import.service.ts:293 uses `lower.includes(h)` with short keys like "nc" and "tle", so ordinary
  // columns such as "Balance", "Currency" and "Title" are copied into bankMetadata on every loan.
  it('bankMetadata only holds bank-specific columns', async () => {
    const { service, loansRepo } = setup();
    await service.importCases([row({ BCE: 'B-7', Balance: '10', Title: 'Mr' } as Record<string, string>)], MAPPING, '', IMPORTER);
    expect(flat(loansRepo)[0].bankMetadata).toEqual({ BCE: 'B-7' }); // actual also has Currency, Balance, Title
  });

  it('inserts in chunks of 200 with orIgnore, in dependency order', async () => {
    const { service, debtorsRepo, loansRepo, casesRepo, actionsRepo } = setup();
    const rows = Array.from({ length: 450 }, (_, i) => row({ Account: `ACC-${i}` }));
    const res = await service.importCases(rows, MAPPING, '', IMPORTER);

    expect(res.imported).toBe(450);
    for (const repo of [debtorsRepo, loansRepo, casesRepo, actionsRepo]) {
      expect(repo.inserted.map(b => b.length)).toEqual([200, 200, 50]);
      const insertQbs = repo.createQueryBuilder.mock.results
        .map(r => r.value as MockQb)
        .filter(qb => qb.values.mock.calls.length);
      insertQbs.forEach(qb => expect(qb.orIgnore).toHaveBeenCalled());
    }
    expect(loansRepo.inserted[2].map(l => l.accountNumber)).toEqual(rows.slice(400).map(r => r.Account));
    // Chunk i of every table refers to the same rows.
    expect(casesRepo.inserted[1].map(c => c.loanId)).toEqual(loansRepo.inserted[1].map(l => l.id));

    // Debtors of a chunk are inserted before its loans, loans before cases, cases before actions.
    const order = (r: MockRepo) => { const calls = r.createQueryBuilder.mock.invocationCallOrder; return calls[calls.length - 1]; };
    expect(order(debtorsRepo)).toBeLessThan(order(loansRepo));
    expect(order(loansRepo)).toBeLessThan(order(casesRepo));
    expect(order(casesRepo)).toBeLessThan(order(actionsRepo));
  });

  it('makes no insert calls when every row is skipped', async () => {
    const { service, debtorsRepo, casesRepo } = setup();
    await service.importCases([row({ Name: '' })], MAPPING, '', IMPORTER);
    expect(debtorsRepo.inserted).toHaveLength(0);
    expect(casesRepo.createQueryBuilder).not.toHaveBeenCalled();
  });
});
