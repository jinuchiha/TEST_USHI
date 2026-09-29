import { BadRequestException } from '@nestjs/common';
import { CasesImportController, parseMappingOverride } from './cases-import.controller';
import { CasesImportService, ImportResult } from './cases-import.service';

describe('parseMappingOverride', () => {
  it.each([[undefined], [null], ['']])('returns null for %j', raw => {
    expect(parseMappingOverride(raw)).toBeNull();
  });

  it('parses a JSON object string', () => {
    expect(parseMappingOverride('{"name":"Client","accountNumber":"Acct"}')).toEqual({ name: 'Client', accountNumber: 'Acct' });
  });

  it('accepts an already-parsed object', () => {
    expect(parseMappingOverride({ name: 'Client' })).toEqual({ name: 'Client' });
  });

  it('drops non-string and empty header values', () => {
    expect(parseMappingOverride('{"name":"Client","x":5,"y":"","z":null,"w":["a"]}')).toEqual({ name: 'Client' });
  });

  it('returns an empty object for "{}"', () => {
    expect(parseMappingOverride('{}')).toEqual({});
  });

  it.each([['{not json'], ['[]'], ['["name"]'], ['"name"'], ['42'], ['null'], ['true']])('rejects %j', raw => {
    expect(() => parseMappingOverride(raw)).toThrow(new BadRequestException('mapping must be a JSON object'));
  });

  it.each([[42], [true], [['name']]])('rejects non-object value %j', raw => {
    expect(() => parseMappingOverride(raw)).toThrow(BadRequestException);
  });
});

describe('CasesImportController.importCases', () => {
  const file = (csv: string) => ({ buffer: Buffer.from(csv, 'utf-8'), originalname: 'may.csv' }) as Express.Multer.File;
  const result: ImportResult = { imported: 1, skipped: 0, errors: [], mapping: {}, balanceChanges: [], balanceChangeCount: 0 };

  function setup() {
    const service = new CasesImportService(...(Array(6).fill(null) as ConstructorParameters<typeof CasesImportService>));
    const importCases = jest.spyOn(service, 'importCases').mockResolvedValue(result);
    return { controller: new CasesImportController(service), importCases };
  }

  it('rejects a missing file', async () => {
    const { controller } = setup();
    await expect(controller.importCases(undefined as unknown as Express.Multer.File, '', '', 'u1')).rejects.toThrow('No file uploaded');
  });

  it('refuses to import when required columns are unmapped', async () => {
    const { controller, importCases } = setup();
    await expect(controller.importCases(file('Name,Foo\nAli,1'), '', '', 'u1'))
      .rejects.toThrow('Map these required columns first: Account no., O/S balance');
    expect(importCases).not.toHaveBeenCalled();
  });

  it('previews a file with auto-detected mapping only', async () => {
    const { controller } = setup();
    const { data } = await controller.previewImport(file('Name,Account,O/S,Extra\nAli,1,5,x'));
    expect(data.mapping).toEqual({ name: 'Name', accountNumber: 'Account', currentBalance: 'O/S' });
    expect(data.unmappedFields).toEqual(['Extra']);
    await expect(controller.previewImport(undefined as unknown as Express.Multer.File)).rejects.toThrow('No file uploaded');
  });

  it('applies the mapping override and defaults the officer to "unassigned"', async () => {
    const { controller, importCases } = setup();
    const out = await controller.importCases(
      file('Client,Acct,Due\nAli,1,5'), '', '{"name":"Client","accountNumber":"Acct","currentBalance":"Due"}', 'u1',
    );
    expect(out).toEqual({ data: result });
    expect(importCases).toHaveBeenCalledWith(
      [{ Client: 'Ali', Acct: '1', Due: '5' }], { name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' },
      'unassigned', 'u1', 'CSV may.csv',
    );
  });
});
