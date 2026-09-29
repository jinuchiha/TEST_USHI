import {
  matchStatement, scorePair, StatementLineInput, PaymentCandidateInput, AUTO_MATCH_SCORE, SUGGEST_SCORE, MAX_SUGGESTIONS,
} from './matching-engine';

const line = (over: Partial<StatementLineInput> = {}): StatementLineInput => ({
  key: 1, amount: 5000, txnDate: '2026-09-10', text: 'IPI TRANSFER', accountRef: null, ...over,
});

const pay = (over: Partial<PaymentCandidateInput> = {}): PaymentCandidateInput => ({
  actionId: 'a1', caseId: 'c1', amount: 5000, loggedAt: '2026-09-10T08:00:00Z', attributionDate: null,
  accountNumber: '4000123456', cif: 'CIF778899', debtorName: 'Rashid Mahmood Qureshi', ...over,
});

describe('scorePair', () => {
  it('scores exact amount + account + name + same day at the maximum', () => {
    const s = scorePair(line({ text: 'CASH DEP 4000123456 RASHID QURESHI' }), pay())!;
    expect(s.score).toBe(100);
    expect(s.amountExact).toBe(true);
    expect(s.reasons).toEqual([
      'amount 5,000.00 matches exactly',
      'account 4000123456 found in reference',
      'debtor name RASHID QURESHI in reference',
      'same day as logged',
    ]);
  });

  it('ignores punctuation and spaces inside the account number in the reference', () => {
    const s = scorePair(line({ text: 'TRF A/C 4000-123-456' }), pay())!;
    expect(s.reasons).toContain('account 4000123456 found in reference');
  });

  it('matches the account column, including a masked tail', () => {
    expect(scorePair(line({ accountRef: '4000123456' }), pay())!.reasons).toContain('account 4000123456 found in account column');
    expect(scorePair(line({ accountRef: 'XXXX123456' }), pay())!.reasons).toContain('account 4000123456 found in account column');
  });

  it('falls back to the CIF when the account number is absent', () => {
    const s = scorePair(line({ text: 'PAYMENT REF CIF778899' }), pay())!;
    expect(s.score).toBe(40 + 35 + 10);
    expect(s.reasons).toContain('CIF CIF778899 found in reference');
  });

  it('does not treat a short identifier as a hit (too likely by chance)', () => {
    const s = scorePair(line({ text: 'REF 1234 ONLINE' }), pay({ accountNumber: '1234', cif: null }))!;
    expect(s.reasons.some(r => r.includes('account'))).toBe(false);
  });

  it('gives a smaller bonus for a single name token and ignores common names/honorifics', () => {
    expect(scorePair(line({ text: 'MR MUHAMMAD RASHID' }), pay({ debtorName: 'Muhammad Rashid Qureshi' }))!.reasons)
      .toContain('debtor name token RASHID in reference');
    const onlyCommon = scorePair(line({ text: 'MR MUHAMMAD ALI KHAN' }), pay({ debtorName: 'Muhammad Ali Khan' }))!;
    expect(onlyCommon.reasons.some(r => r.includes('name'))).toBe(false);
  });

  it('needs a whole-word name match (no substring hits)', () => {
    const s = scorePair(line({ text: 'RASHIDA TRADING' }), pay({ debtorName: 'Rashid Qureshi' }))!;
    expect(s.reasons.some(r => r.includes('name'))).toBe(false);
  });

  it.each([
    ['2026-09-10', 10, 'same day as logged'],
    ['2026-09-11', 8, '1 day from logged date'],
    ['2026-09-08', 6, '2 days from logged date'],
    ['2026-09-13', 4, '3 days from logged date'],
  ])('scores a txn on %s as +%i (%s)', (txnDate, points, reason) => {
    const s = scorePair(line({ txnDate }), pay({ accountNumber: null, cif: null, debtorName: null }))!;
    expect(s.score).toBe(40 + points);
    expect(s.reasons).toContain(reason);
  });

  it('gives no date points outside ±3 days or without a statement date', () => {
    expect(scorePair(line({ txnDate: '2026-09-14' }), pay({ accountNumber: null, cif: null, debtorName: null }))!.score).toBe(40);
    expect(scorePair(line({ txnDate: null }), pay({ accountNumber: null, cif: null, debtorName: null }))!.score).toBe(40);
  });

  it('uses the closer of attribution date and logged date', () => {
    const s = scorePair(line({ txnDate: '2026-09-01' }), pay({ loggedAt: '2026-09-10T10:00:00Z', attributionDate: '2026-09-01', accountNumber: null, cif: null, debtorName: null }))!;
    expect(s.reasons).toContain('same day as logged');
  });

  it('gives a small score for an amount within 1% (bank fee)', () => {
    const s = scorePair(line({ amount: 4975, text: '4000123456' }), pay())!;
    expect(s.amountExact).toBe(false);
    expect(s.score).toBe(10 + 35 + 10);
    expect(s.reasons[0]).toBe('amount within 1% (logged 5,000.00, bank 4,975.00)');
  });

  it('compares amounts in cents', () => {
    expect(scorePair(line({ amount: 0.3 }), pay({ amount: 0.1 + 0.2 }))!.amountExact).toBe(true);
  });

  it('returns null when neither the amount nor an identifier links them (name/date alone is noise)', () => {
    expect(scorePair(line({ amount: 999, text: 'RASHID QURESHI' }), pay())).toBeNull();
  });
});

describe('matchStatement', () => {
  it('auto-matches exactly one strong exact-amount candidate and explains why', () => {
    const [r] = matchStatement([line({ text: 'CDM 4000123456' })], [pay(), pay({ actionId: 'a2', accountNumber: '9999999999', cif: null })]);
    expect(r.status).toBe('auto_matched');
    expect(r.matchedActionId).toBe('a1');
    expect(r.score).toBeGreaterThanOrEqual(AUTO_MATCH_SCORE);
    expect(r.reason).toMatch(/^Auto-matched \(score 85\): amount 5,000.00 matches exactly; account 4000123456 found in reference/);
  });

  it('only suggests an exact amount + name + date match (no strong identifier)', () => {
    const [r] = matchStatement([line({ text: 'RASHID QURESHI' })], [pay({ accountNumber: null, cif: null })]);
    expect(r.status).toBe('suggested');
    expect(r.score).toBe(65);
    expect(r.candidates.map(c => c.actionId)).toEqual(['a1']);
    expect(r.reason).toContain(`below the auto-match threshold ${AUTO_MATCH_SCORE}`);
  });

  it('never auto-matches when the amount differs, even with a strong identifier', () => {
    const [r] = matchStatement([line({ amount: 4990, text: '4000123456 RASHID QURESHI' })], [pay()]);
    expect(r.status).toBe('suggested');
    expect(r.matchedActionId).toBeNull();
  });

  it('suggests (does not auto-match) when two candidates both score high', () => {
    const [r] = matchStatement(
      [line({ text: 'TRF 4000123456 / 4000999999' })],
      [pay(), pay({ actionId: 'a2', caseId: 'c2', accountNumber: '4000999999' })],
    );
    expect(r.status).toBe('suggested');
    expect(r.reason).toMatch(/^2 payments scored 75\+; pick one/);
    expect(r.candidates.map(c => c.actionId).sort()).toEqual(['a1', 'a2']);
  });

  it('lists at most the top 3 candidates, best first', () => {
    const cands = [1, 2, 3, 4, 5].map(i => pay({ actionId: `a${i}`, accountNumber: null, cif: null, debtorName: null, loggedAt: `2026-09-${String(9 + i).padStart(2, '0')}T00:00:00Z` }));
    const [r] = matchStatement([line({ txnDate: '2026-09-12' })], cands);
    expect(r.status).toBe('suggested');
    expect(r.candidates).toHaveLength(MAX_SUGGESTIONS);
    expect(r.candidates[0].actionId).toBe('a3'); // same day
    expect(r.candidates.map(c => c.score)).toEqual([50, 48, 48]);
  });

  it('never matches one payment to two lines: the higher score wins, the other line falls back', () => {
    const results = matchStatement(
      [
        line({ key: 1, text: '4000123456' }), // 85
        line({ key: 2, text: '4000123456 RASHID QURESHI' }), // 100
      ],
      [pay()],
    );
    expect(results[1]).toMatchObject({ key: 2, status: 'auto_matched', matchedActionId: 'a1' });
    expect(results[0]).toMatchObject({ key: 1, status: 'unmatched', matchedActionId: null });
    expect(results[0].reason).toBe('Best payment already auto-matched to line 2');
  });

  it('breaks equal-score contests by line order', () => {
    const results = matchStatement([line({ key: 1, text: '4000123456' }), line({ key: 2, text: '4000123456' })], [pay()]);
    expect(results.map(r => r.status)).toEqual(['auto_matched', 'unmatched']);
  });

  it('gives each of two identical bank lines its own payment when there are two', () => {
    const results = matchStatement(
      [line({ key: 1, text: '4000123456' }), line({ key: 2, text: '4000123456' })],
      [pay({ actionId: 'a1' }), pay({ actionId: 'a2' })],
    );
    // Both payments share the account, so each line sees two high candidates: a human must pick.
    expect(results.map(r => r.status)).toEqual(['suggested', 'suggested']);
  });

  it('drops an auto-matched payment from the other lines\' suggestions', () => {
    const results = matchStatement(
      [line({ key: 1, text: '4000123456' }), line({ key: 2, text: 'CASH', txnDate: '2026-09-10' })],
      [pay({ actionId: 'a1' }), pay({ actionId: 'a2', accountNumber: '4111111111', cif: null })],
    );
    expect(results[0]).toMatchObject({ status: 'auto_matched', matchedActionId: 'a1' });
    expect(results[1].status).toBe('suggested');
    expect(results[1].candidates.map(c => c.actionId)).toEqual(['a2']);
  });

  it('leaves a line unmatched when nothing links to it', () => {
    const [r] = matchStatement([line({ amount: 123.45 })], [pay()]);
    expect(r).toEqual({ key: 1, status: 'unmatched', matchedActionId: null, score: null, candidates: [], reason: 'No logged payment with this amount or account' });
  });

  it('leaves every line unmatched when there are no candidates at all', () => {
    const results = matchStatement([line({ key: 1 }), line({ key: 2 })], []);
    expect(results.map(r => r.status)).toEqual(['unmatched', 'unmatched']);
  });

  it(`does not suggest a weak candidate below ${SUGGEST_SCORE}`, () => {
    const [r] = matchStatement([line({ amount: 4990, txnDate: null })], [pay({ accountNumber: null, cif: null, debtorName: null })]);
    expect(r.status).toBe('unmatched');
    expect(r.reason).toMatch(/^No payment scored 35\+ \(best 10: amount within 1%/);
  });

  it('is deterministic for the same input', () => {
    const input = () => matchStatement([line({ text: '4000123456' }), line({ key: 2 })], [pay(), pay({ actionId: 'a2', accountNumber: null, cif: null })]);
    expect(input()).toEqual(input());
  });
});
