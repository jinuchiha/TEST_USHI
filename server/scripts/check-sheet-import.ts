// Self-check for the sheet/CSV import engine. Run from server/: npx ts-node scripts/check-sheet-import.ts
import * as assert from 'node:assert';
import { CasesImportService, parseAmount, cleanDate } from '../src/modules/cases/cases-import.service';
import { toCsvExportUrl } from '../src/modules/cases/google-sheet-url';
import { parseMappingOverride } from '../src/modules/cases/cases-import.controller';

const svc = new (CasesImportService as any)(null, null, null, null, null, null) as CasesImportService;

// Google Sheets link -> CSV export URL (rebuilt from the id only)
assert.equal(toCsvExportUrl('https://docs.google.com/spreadsheets/d/AbC-1_x/edit#gid=123'), 'https://docs.google.com/spreadsheets/d/AbC-1_x/export?format=csv&gid=123');
assert.equal(toCsvExportUrl('https://docs.google.com/spreadsheets/d/AbC/edit?usp=sharing'), 'https://docs.google.com/spreadsheets/d/AbC/export?format=csv&gid=0');
assert.equal(toCsvExportUrl('https://docs.google.com/spreadsheets/d/e/2PACX-z/pubhtml?gid=5'), 'https://docs.google.com/spreadsheets/d/e/2PACX-z/pub?output=csv&gid=5');
assert.equal(toCsvExportUrl('https://evil.com/spreadsheets/d/x'), null);
assert.equal(toCsvExportUrl('http://docs.google.com/spreadsheets/d/x'), null);
assert.equal(toCsvExportUrl('not a url'), null);

// CSV parser: BOM, quoted commas, multiline cells, "" escapes, blank lines
const csv = svc.parseCsv('﻿Name,Account,Address\r\n"Ali, Khan",001,"Line1\nLine2"\r\n\r\n"Say ""hi""",002,\n');
assert.deepEqual(csv.headers, ['Name', 'Account', 'Address']);
assert.equal(csv.rows.length, 2);
assert.deepEqual(csv.rows[0], { Name: 'Ali, Khan', Account: '001', Address: 'Line1\nLine2' });
assert.equal(csv.rows[1].Name, 'Say "hi"');

// Mapping: exact beats substring, no header reused, whole words only
const m = svc.detectFieldMapping(['Bank Name', 'Customer Name', 'Account No', 'O/S', 'Sub Status', 'Status', 'Cost Centre']);
assert.equal(m.name, 'Customer Name');
assert.equal(m.bank, 'Bank Name');
assert.equal(m.currentBalance, 'O/S');
assert.equal(m.subStatus, 'Sub Status');
assert.equal(m.crmStatus, 'Status');
assert.notEqual(m.currentBalance, 'Cost Centre');
assert.deepEqual(svc.missingRequired(m), []);
// Admin override wins; stale override (header gone) is ignored
const o = svc.detectFieldMapping(['Client', 'Acct', 'Due'], { name: 'Client', accountNumber: 'Acct', currentBalance: 'Due', phone: 'Gone' });
assert.deepEqual(o, { name: 'Client', accountNumber: 'Acct', currentBalance: 'Due' });
assert.deepEqual(svc.missingRequired(svc.detectFieldMapping(['Client'])), ['name', 'accountNumber', 'currentBalance']);

// Amounts and dates
assert.equal(parseAmount('AED 12,345.50'), 12345.5);
assert.equal(parseAmount('(1,200)'), -1200);
assert.equal(parseAmount('n/a'), 0);
assert.equal(cleanDate('05/04/2026'), '2026-04-05'); // day first
assert.equal(cleanDate('04/25/2026'), '2026-04-25'); // US fallback when day > 12 in 2nd slot
assert.equal(cleanDate('2026-04-05'), '2026-04-05');
assert.equal(cleanDate('13/13/2026'), null);
assert.equal(cleanDate(''), null);

// Multipart mapping override
assert.deepEqual(parseMappingOverride('{"name":"Client","x":5}'), { name: 'Client' });
assert.equal(parseMappingOverride(''), null);
assert.throws(() => parseMappingOverride('[1]'));

console.log('sheet import checks pass');
