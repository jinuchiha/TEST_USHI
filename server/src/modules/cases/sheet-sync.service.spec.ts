import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { createHash } from 'crypto';
import { SheetSyncService, MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES } from './sheet-sync.service';
import { CasesImportService, ImportResult } from './cases-import.service';
import { SheetSource } from './entities/sheet-source.entity';
import { Notification } from '../notifications/entities/notification.entity';

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/SHEET_ID/edit#gid=0';
const CSV_URL = 'https://docs.google.com/spreadsheets/d/SHEET_ID/export?format=csv&gid=0';
const USER = '99999999-9999-9999-9999-999999999999';
const OFFICER = '11111111-1111-1111-1111-111111111111';
const GOOD_CSV = 'Name,Account,O/S\nAli,ACC-1,1000\nSara,ACC-2,2000\n';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const csvResponse = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' }, ...init });

const source = (over: Partial<SheetSource> = {}): SheetSource => ({
  id: 'src-1', name: 'ENBD May', url: SHEET_URL, assignedOfficerId: null, mapping: null, autoSync: true,
  intervalMinutes: 60, lastSyncAt: null, lastStatus: null, lastError: null, lastResult: null, contentHash: null,
  createdBy: USER, createdAt: new Date(), updatedAt: new Date(), ...over,
});

const importResult = (over: Partial<ImportResult> = {}): ImportResult => ({
  imported: 2, skipped: 0, errors: [], mapping: {}, balanceChanges: [], balanceChangeCount: 0, ...over,
});

function setup(stored: SheetSource[] = [source()]) {
  const sourcesRepo = {
    find: jest.fn(async () => stored),
    findOne: jest.fn(async ({ where: { id } }: { where: { id: string } }) => stored.find(s => s.id === id) ?? null),
    save: jest.fn(async (x: unknown) => x),
    create: jest.fn((x: unknown) => x),
    remove: jest.fn(async (x: unknown) => x),
  };
  const notifRepo = {
    save: jest.fn(async (x: unknown) => x),
    create: jest.fn((x: unknown) => x),
  };
  // Real parsing/mapping logic; only the DB-writing import is mocked.
  const importService = new CasesImportService(
    ...(Array(6).fill(null) as ConstructorParameters<typeof CasesImportService>),
  );
  const importCases = jest.spyOn(importService, 'importCases').mockResolvedValue(importResult());
  const service = new SheetSyncService(
    sourcesRepo as unknown as Repository<SheetSource>,
    notifRepo as unknown as Repository<Notification>,
    importService,
    {} as DataSource,
  );
  return { service, sourcesRepo, notifRepo, importService, importCases };
}

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(async () => csvResponse(GOOD_CSV));
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

// ─── preview / fetchCsv ─────────────────────────────────────────────────────

describe('preview', () => {
  it('fetches the CSV export URL and returns the detected mapping', async () => {
    const { service } = setup();
    const p = await service.preview({ url: SHEET_URL });
    expect(fetchMock).toHaveBeenCalledWith(CSV_URL, expect.objectContaining({ redirect: 'follow' }));
    expect(p.headers).toEqual(['Name', 'Account', 'O/S']);
    expect(p.rowCount).toBe(2);
    expect(p.mapping).toEqual({ name: 'Name', accountNumber: 'Account', currentBalance: 'O/S' });
    expect(p.missingRequired).toEqual([]);
  });

  it('applies mapping overrides', async () => {
    fetchMock.mockResolvedValue(csvResponse('Client,Acct,Due\nAli,1,5\n'));
    const { service } = setup();
    const p = await service.preview({ url: SHEET_URL, mapping: { name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' } });
    expect(p.missingRequired).toEqual([]);
  });

  it('rejects non-Google-Sheets links without fetching', async () => {
    const { service } = setup();
    await expect(service.preview({ url: 'https://evil.example/spreadsheets/d/x' })).rejects.toThrow('Not a Google Sheets link');
    await expect(service.preview({})).rejects.toThrow(BadRequestException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains how to share a private sheet (Google answers with an HTML login page)', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    const { service } = setup();
    await expect(service.preview({ url: SHEET_URL })).rejects.toThrow(/Sheet is not public/);
  });

  it.each([401, 403])('treats HTTP %d as a private sheet', async status => {
    fetchMock.mockResolvedValue(new Response('', { status }));
    const { service } = setup();
    await expect(service.preview({ url: SHEET_URL })).rejects.toThrow(/Sheet is not public/);
  });

  it('reports a missing sheet/tab (404)', async () => {
    fetchMock.mockResolvedValue(new Response('Not found', { status: 404, headers: { 'content-type': 'text/html' } }));
    const { service } = setup();
    await expect(service.preview({ url: SHEET_URL }))
      .rejects.toThrow('Google Sheets answered 404. Check the link and that the tab still exists.');
  });

  it('wraps network failures', async () => {
    fetchMock.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    const { service } = setup();
    await expect(service.preview({ url: SHEET_URL })).rejects.toThrow('Could not reach Google Sheets: getaddrinfo ENOTFOUND');
  });

  it('rejects an oversized sheet from its Content-Length header', async () => {
    fetchMock.mockResolvedValue(csvResponse('A\n1', { headers: { 'content-type': 'text/csv', 'content-length': String(21 * 1024 * 1024) } }));
    const { service } = setup();
    await expect(service.preview({ url: SHEET_URL })).rejects.toThrow('Sheet is larger than 20 MB');
  });

  it('aborts a chunked stream once it passes 20 MB', async () => {
    const chunk = new Uint8Array(5 * 1024 * 1024).fill(65);
    let pulled = 0;
    const cancel = jest.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { pulled++; controller.enqueue(chunk); },
      cancel,
    });
    fetchMock.mockResolvedValue(new Response(body, { status: 200, headers: { 'content-type': 'text/csv' } }));
    const { service } = setup();

    await expect(service.preview({ url: SHEET_URL })).rejects.toThrow('Sheet is larger than 20 MB');
    expect(cancel).toHaveBeenCalled();
    expect(pulled).toBeLessThan(10); // stopped, did not read forever
  });
});

// ─── sync ───────────────────────────────────────────────────────────────────

describe('sync', () => {
  it('imports the sheet and stores an ok status, summary and content hash', async () => {
    const { service, importCases, sourcesRepo } = setup([source({ assignedOfficerId: OFFICER })]);
    importCases.mockResolvedValue(importResult({ imported: 2, skipped: 1, balanceChangeCount: 3 }));

    const out = await service.sync('src-1', USER);

    expect(importCases).toHaveBeenCalledWith(
      expect.any(Array), { name: 'Name', accountNumber: 'Account', currentBalance: 'O/S' }, OFFICER, USER, 'Google Sheet "ENBD May"',
    );
    expect(importCases.mock.calls[0][0]).toHaveLength(2);
    expect(sourcesRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      lastStatus: 'ok', lastError: null, contentHash: sha(GOOD_CSV),
      lastResult: { rowCount: 2, imported: 2, skipped: 1, balanceChanges: 3 },
    }));
    expect(out.result?.imported).toBe(2);
  });

  it('passes "unassigned" when the source has no default officer', async () => {
    const { service, importCases } = setup();
    await service.sync('src-1', USER);
    expect(importCases.mock.calls[0][2]).toBe('unassigned');
  });

  it('uses the stored mapping overrides', async () => {
    fetchMock.mockResolvedValue(csvResponse('Client,Acct,Due\nAli,1,5\n'));
    const { service, importCases } = setup([source({ mapping: { name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' } })]);
    await service.sync('src-1', USER);
    expect(importCases.mock.calls[0][1]).toEqual({ name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' });
  });

  it('short-circuits an unchanged sheet without importing', async () => {
    const { service, importCases, sourcesRepo } = setup([source({ contentHash: sha(GOOD_CSV), lastStatus: 'error', lastError: 'old' })]);
    const out = await service.sync('src-1', USER);

    expect(importCases).not.toHaveBeenCalled();
    expect(out.result).toBeNull();
    expect(sourcesRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      lastStatus: 'ok', lastError: null, contentHash: sha(GOOD_CSV),
      lastResult: { rowCount: 2, imported: 0, skipped: 0, balanceChanges: 0, unchanged: true },
    }));
  });

  describe('missing required columns', () => {
    beforeEach(() => fetchMock.mockResolvedValue(csvResponse('Foo,Account\nx,1\n')));

    it('stores the error status and rethrows the original error on a manual sync', async () => {
      const { service, importCases, sourcesRepo } = setup();
      const err = await service.sync('src-1', USER, 'manual').catch(e => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect(err.message).toBe('Sheet columns changed — cannot find: Debtor name, O/S balance. Fix the mapping in Import Center.');
      expect(importCases).not.toHaveBeenCalled();
      expect(sourcesRepo.save).toHaveBeenCalledWith(expect.objectContaining({ lastStatus: 'error', lastError: err.message }));
    });

    it('still surfaces the real cause when storing the error fails', async () => {
      const { service, sourcesRepo } = setup();
      sourcesRepo.save.mockRejectedValue(new Error('db down'));
      await expect(service.sync('src-1', USER)).rejects.toThrow('Sheet columns changed');
    });

    it('does not rethrow on an auto sync and notifies once when a healthy sheet starts failing', async () => {
      const { service, notifRepo } = setup([source({ lastStatus: 'ok' })]);
      const out = await service.sync('src-1', USER, 'auto');

      expect(out.result).toBeNull();
      expect(out.source.lastStatus).toBe('error');
      expect(notifRepo.save).toHaveBeenCalledTimes(1);
      expect(notifRepo.create).toHaveBeenCalledWith(expect.objectContaining({
        recipientId: USER, senderName: 'Sheet Sync', priority: 'Urgent',
        message: expect.stringContaining('Sheet "ENBD May" failed to sync: Sheet columns changed'),
      }));
    });

    it('does not notify again while the sheet keeps failing', async () => {
      const { service, notifRepo } = setup([source({ lastStatus: 'error' })]);
      await service.sync('src-1', USER, 'auto');
      expect(notifRepo.save).not.toHaveBeenCalled();
    });

    it('never notifies on a manual sync', async () => {
      const { service, notifRepo } = setup([source({ lastStatus: 'ok' })]);
      await service.sync('src-1', USER, 'manual').catch(() => undefined);
      expect(notifRepo.save).not.toHaveBeenCalled();
    });
  });

  it('notifies on an auto sync that imported new cases', async () => {
    const { service, importCases, notifRepo } = setup();
    importCases.mockResolvedValue(importResult({ imported: 4, balanceChangeCount: 2 }));
    await service.sync('src-1', USER, 'auto');
    expect(notifRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      priority: 'Normal', message: 'Sheet "ENBD May" synced: 4 new cases imported, 2 balances differ from the CRM.',
    }));
  });

  it('stays quiet on an auto sync that imported nothing', async () => {
    const { service, importCases, notifRepo } = setup();
    importCases.mockResolvedValue(importResult({ imported: 0 }));
    await service.sync('src-1', USER, 'auto');
    expect(notifRepo.save).not.toHaveBeenCalled();
  });

  it('a failing notification does not fail the sync', async () => {
    const { service, notifRepo } = setup();
    notifRepo.save.mockRejectedValue(new Error('db down'));
    await expect(service.sync('src-1', USER, 'auto')).resolves.toMatchObject({ result: expect.any(Object) });
  });

  it('refuses a second concurrent sync of the same sheet and releases the lock afterwards', async () => {
    let release!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>(r => { release = r; }));
    const { service } = setup();

    const first = service.sync('src-1', USER);
    await expect(service.sync('src-1', USER)).rejects.toThrow(ConflictException);
    // Let the pending fetch start before resolving it.
    await new Promise(r => setImmediate(r));
    release(csvResponse(GOOD_CSV));
    await first;
    await expect(service.sync('src-1', USER)).resolves.toBeDefined();
  });

  it('releases the lock when the source does not exist', async () => {
    const { service } = setup([]);
    await expect(service.sync('nope', USER)).rejects.toThrow(NotFoundException);
    await expect(service.sync('nope', USER)).rejects.toThrow(NotFoundException); // not ConflictException
  });
});

// ─── create / update / validate ─────────────────────────────────────────────

describe('create', () => {
  it('saves a valid source owned by the creator', async () => {
    const { service, sourcesRepo } = setup([]);
    await service.create({ name: '  ENBD  ', url: ` ${SHEET_URL} `, intervalMinutes: 30, autoSync: true }, USER);
    expect(sourcesRepo.save).toHaveBeenCalledWith({
      name: 'ENBD', url: SHEET_URL, intervalMinutes: 30, autoSync: true, createdBy: USER,
    });
  });

  it.each([
    'https://docs.google.com/spreadsheets/d/SHEET_ID/edit?usp=sharing',
    'https://docs.google.com/spreadsheets/d/SHEET_ID',
    'https://docs.google.com/spreadsheets/d/SHEET_ID/edit?gid=0#gid=0',
    'https://docs.google.com/spreadsheets/d/SHEET_ID/htmlview',
  ])('detects %s as the tab already linked', async url => {
    const { service, sourcesRepo } = setup([source()]);
    await expect(service.create({ name: 'Again', url }, USER)).rejects.toThrow('This sheet tab is already linked as "ENBD May"');
    expect(sourcesRepo.save).not.toHaveBeenCalled();
  });

  it('allows another tab of the same spreadsheet', async () => {
    const { service, sourcesRepo } = setup([source()]);
    await service.create({ name: 'Tab 2', url: 'https://docs.google.com/spreadsheets/d/SHEET_ID/edit#gid=77' }, USER);
    expect(sourcesRepo.save).toHaveBeenCalled();
  });
});

describe('validate (via create/update)', () => {
  const create = (input: Record<string, unknown>) => setup([]).service.create({ name: 'S', url: SHEET_URL, ...input }, USER);

  it.each([
    [{ url: 'https://example.com/sheet' }, 'Not a Google Sheets link'],
    [{ url: 'http://docs.google.com/spreadsheets/d/x' }, 'Not a Google Sheets link'],
    [{ url: '' }, 'Not a Google Sheets link'],
    [{ url: undefined }, 'Not a Google Sheets link'],
    [{ name: '   ' }, 'Name is required'],
    [{ assignedOfficerId: 'bob' }, 'assignedOfficerId must be a user id'],
    [{ mapping: ['name'] }, 'mapping must be an object'],
    [{ mapping: 'name=Client' }, 'mapping must be an object'],
    [{ intervalMinutes: MIN_INTERVAL_MINUTES - 1 }, 'intervalMinutes must be'],
    [{ intervalMinutes: MAX_INTERVAL_MINUTES + 1 }, 'intervalMinutes must be'],
    [{ intervalMinutes: 'abc' }, 'intervalMinutes must be'],
    [{ intervalMinutes: Infinity }, 'intervalMinutes must be'],
  ])('rejects %j', async (input, message) => {
    await expect(create(input)).rejects.toThrow(message);
  });

  it.each([MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES, '60'])('accepts interval %j', async n => {
    await expect(create({ intervalMinutes: n })).resolves.toBeDefined();
  });

  it('cleans mapping values and truncates long names', async () => {
    const { service, sourcesRepo } = setup([]);
    await service.create({
      name: 'x'.repeat(300), url: SHEET_URL, assignedOfficerId: '',
      mapping: { name: 'Client', phone: '', bad: 5 as unknown as string },
    }, USER);
    const saved = sourcesRepo.save.mock.calls[0][0] as SheetSource;
    expect(saved.name).toHaveLength(255);
    expect(saved.mapping).toEqual({ name: 'Client' });
    expect(saved.assignedOfficerId).toBeNull();
  });
});

describe('update', () => {
  it('resets the content hash when the mapping changes so the next sync re-reads', async () => {
    const { service, sourcesRepo } = setup([source({ contentHash: 'abc' })]);
    await service.update('src-1', { mapping: { name: 'Client' } });
    expect(sourcesRepo.save).toHaveBeenCalledWith(expect.objectContaining({ mapping: { name: 'Client' }, contentHash: null }));
  });

  it('keeps the content hash for a rename or interval change', async () => {
    const { service, sourcesRepo } = setup([source({ contentHash: 'abc' })]);
    await service.update('src-1', { name: 'Renamed', intervalMinutes: 120 });
    expect(sourcesRepo.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Renamed', intervalMinutes: 120, contentHash: 'abc' }));
  });

  // Regression (was a bug, now fixed): sheet-sync.service.ts:100-106 — update() skips the duplicate-tab check that create() does
  // (lines 94-96), so editing a source's link can point two sources at the same tab and import it twice.
  it('rejects changing the link to a tab another source already uses', async () => {
    const other = source({ id: 'src-2', name: 'Other', url: 'https://docs.google.com/spreadsheets/d/OTHER/edit#gid=0' });
    const { service } = setup([source(), other]);
    await expect(service.update('src-2', { url: SHEET_URL })).rejects.toThrow(ConflictException); // actual: saved
  });

  it('404s for an unknown source', async () => {
    const { service } = setup([]);
    await expect(service.update('nope', { name: 'x' })).rejects.toThrow(NotFoundException);
  });
});

// ─── runDueSyncs ────────────────────────────────────────────────────────────

describe('runDueSyncs', () => {
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

  it('syncs only the sources whose interval has elapsed, as their creator', async () => {
    const sources = [
      source({ id: 'never', lastSyncAt: null, createdBy: 'u1' }),
      source({ id: 'recent', lastSyncAt: minutesAgo(10), intervalMinutes: 60 }),
      source({ id: 'due', lastSyncAt: minutesAgo(61), intervalMinutes: 60, createdBy: 'u2' }),
      source({ id: 'exact', lastSyncAt: minutesAgo(15), intervalMinutes: 15, createdBy: 'u3' }),
    ];
    const { service, sourcesRepo } = setup(sources);
    const sync = jest.spyOn(service, 'sync').mockResolvedValue({ source: sources[0], result: null });

    await service.runDueSyncs();

    expect(sourcesRepo.find).toHaveBeenCalledWith({ where: { autoSync: true } });
    expect(sync.mock.calls).toEqual([['never', 'u1', 'auto'], ['due', 'u2', 'auto'], ['exact', 'u3', 'auto']]);
  });

  it('keeps going when one sync throws', async () => {
    const sources = [source({ id: 'a' }), source({ id: 'b' })];
    const { service } = setup(sources);
    const sync = jest.spyOn(service, 'sync')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ source: sources[1], result: null });
    await expect(service.runDueSyncs()).resolves.toBeUndefined();
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('survives a failing source lookup', async () => {
    const { service, sourcesRepo } = setup();
    sourcesRepo.find.mockRejectedValue(new Error('db down'));
    await expect(service.runDueSyncs()).resolves.toBeUndefined();
  });
});
