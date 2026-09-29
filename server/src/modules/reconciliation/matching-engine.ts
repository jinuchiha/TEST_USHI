/**
 * Bank-statement matching engine (pure: no I/O, deterministic for the same input).
 *
 * Every statement credit line is scored against every unverified logged payment:
 *   amount exact (to the cent) ............ +40   required for an auto-match
 *   amount within 1% (bank fee, rounding) . +10
 *   loan account no. / CIF in the line .... +35   strong identifier
 *   debtor name tokens in the reference ... +15 (2+ tokens) / +7 (1 token)
 *   txn date vs logged/attribution date ... +10 same day, +8 / +6 / +4 at 1 / 2 / 3 days, 0 beyond ±3
 * A payment is only a candidate when the amount is exact/close or the account/CIF appears.
 *
 * Auto-match: exactly one candidate scores >= AUTO_MATCH_SCORE (so it needs exact amount + account/CIF)
 * and its amount equals the line amount. Pairs are assigned greedily by score so one payment is never
 * matched to two lines. Everything else with a candidate >= SUGGEST_SCORE is 'suggested' with the top 3.
 * Auto-matches are proposals: nothing is verified until a Finance user confirms.
 */

export const AUTO_MATCH_SCORE = 75;
export const SUGGEST_SCORE = 35;
export const DATE_WINDOW_DAYS = 3;
export const MAX_SUGGESTIONS = 3;

const SCORE = {
  amountExact: 40,
  amountClose: 10,
  account: 35,
  nameMany: 15,
  nameOne: 7,
  datePerDay: [10, 8, 6, 4] as readonly number[],
};
const CLOSE_AMOUNT_RATIO = 0.01;
/** Identifiers shorter than this are too likely to appear by chance inside a reference. */
const MIN_IDENTIFIER_LENGTH = 5;
const MIN_NAME_TOKEN_LENGTH = 3;
/** Honorifics / particles / names so common in UAE-Pakistan portfolios that they identify no one. */
const NAME_STOPWORDS = new Set([
  'MR', 'MRS', 'MS', 'MISS', 'DR', 'BIN', 'BINT', 'BINTE', 'IBN', 'AL', 'EL', 'ABU', 'UMM', 'SHEIKH', 'SYED', 'SYEDA',
  'MOHAMMED', 'MOHAMMAD', 'MUHAMMAD', 'MOHAMED', 'MUHAMMED', 'MOHD', 'MD', 'KHAN', 'ALI', 'AHMED', 'AHMAD',
]);
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StatementLineInput {
  /** Stable key for this line (line number). */
  key: number;
  amount: number;
  /** YYYY-MM-DD or null when the statement date could not be read. */
  txnDate: string | null;
  /** Reference / description / narration text. */
  text: string;
  accountRef: string | null;
}

export interface PaymentCandidateInput {
  actionId: string;
  caseId: string;
  amount: number;
  /** When the officer logged it. */
  loggedAt: string | Date;
  /** Date the officer attributed the payment to, if any. */
  attributionDate: string | null;
  accountNumber: string | null;
  cif: string | null;
  debtorName: string | null;
}

export type MatchStatus = 'auto_matched' | 'suggested' | 'unmatched';

export interface ScoredCandidate {
  actionId: string;
  caseId: string;
  score: number;
  amountExact: boolean;
  reasons: string[];
}

export interface LineMatchResult {
  key: number;
  status: MatchStatus;
  matchedActionId: string | null;
  score: number | null;
  reason: string;
  /** Top candidates (at most MAX_SUGGESTIONS) for suggested lines; the matched one for auto matches. */
  candidates: ScoredCandidate[];
}

const toCents = (n: number) => Math.round((Number(n) || 0) * 100);
const alnum = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s: string) => new Set(s.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean));

function toDayMs(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  const iso = value instanceof Date ? value.toISOString() : String(value);
  const day = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

interface PreparedLine {
  input: StatementLineInput;
  cents: number;
  flat: string;
  wordSet: Set<string>;
  accountFlat: string;
  dayMs: number | null;
}

interface PreparedCandidate {
  input: PaymentCandidateInput;
  cents: number;
  account: string;
  cif: string;
  nameTokens: string[];
  dayMs: number[];
}

function prepareLine(line: StatementLineInput): PreparedLine {
  return {
    input: line,
    cents: toCents(line.amount),
    flat: alnum(line.text),
    wordSet: words(line.text),
    accountFlat: alnum(line.accountRef).replace(/^X+/, ''), // masked 'XXXX1234' keeps its visible tail
    dayMs: toDayMs(line.txnDate),
  };
}

function prepareCandidate(c: PaymentCandidateInput): PreparedCandidate {
  const nameTokens = [...words(c.debtorName ?? '')]
    .filter(t => t.length >= MIN_NAME_TOKEN_LENGTH && !NAME_STOPWORDS.has(t) && !/^\d+$/.test(t));
  const dayMs = [toDayMs(c.attributionDate), toDayMs(c.loggedAt)].filter((d): d is number => d !== null);
  return { input: c, cents: toCents(c.amount), account: alnum(c.accountNumber), cif: alnum(c.cif), nameTokens, dayMs };
}

/** Does this identifier appear in the line's reference text or equal/end the statement account column? */
function identifierHit(id: string, line: PreparedLine): 'reference' | 'account column' | null {
  if (id.length < MIN_IDENTIFIER_LENGTH) return null;
  const acct = line.accountFlat;
  // Statements often show a masked or shortened account ("XXXX12345"), so a matching tail counts.
  if (acct && (acct === id || acct.endsWith(id) || (acct.length >= MIN_IDENTIFIER_LENGTH && id.endsWith(acct)))) {
    return 'account column';
  }
  return line.flat.includes(id) ? 'reference' : null;
}

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Score one (line, payment) pair; null when the pair shares neither amount nor identifier. */
export function scorePair(line: StatementLineInput, candidate: PaymentCandidateInput): ScoredCandidate | null {
  return scorePrepared(prepareLine(line), prepareCandidate(candidate));
}

function scorePrepared(line: PreparedLine, c: PreparedCandidate): ScoredCandidate | null {
  const reasons: string[] = [];
  let score = 0;

  const amountExact = line.cents === c.cents && line.cents > 0;
  const diff = Math.abs(line.cents - c.cents);
  const amountClose = !amountExact && c.cents > 0 && diff <= Math.round(c.cents * CLOSE_AMOUNT_RATIO);
  if (amountExact) {
    score += SCORE.amountExact;
    reasons.push(`amount ${money(line.cents)} matches exactly`);
  } else if (amountClose) {
    score += SCORE.amountClose;
    reasons.push(`amount within 1% (logged ${money(c.cents)}, bank ${money(line.cents)})`);
  }

  const accountHit = identifierHit(c.account, line);
  const cifHit = accountHit ? null : identifierHit(c.cif, line);
  if (accountHit) {
    score += SCORE.account;
    reasons.push(`account ${c.input.accountNumber} found in ${accountHit}`);
  } else if (cifHit) {
    score += SCORE.account;
    reasons.push(`CIF ${c.input.cif} found in ${cifHit}`);
  }

  if (!amountExact && !amountClose && !accountHit && !cifHit) return null;

  const foundNames = c.nameTokens.filter(t => line.wordSet.has(t));
  if (foundNames.length >= 2 || (foundNames.length === 1 && c.nameTokens.length === 1)) {
    score += SCORE.nameMany;
    reasons.push(`debtor name ${foundNames.join(' ')} in reference`);
  } else if (foundNames.length === 1) {
    score += SCORE.nameOne;
    reasons.push(`debtor name token ${foundNames[0]} in reference`);
  }

  if (line.dayMs !== null && c.dayMs.length) {
    const days = Math.min(...c.dayMs.map(d => Math.round(Math.abs(d - line.dayMs!) / DAY_MS)));
    if (days <= DATE_WINDOW_DAYS) {
      score += SCORE.datePerDay[days];
      reasons.push(days === 0 ? 'same day as logged' : `${days} day${days > 1 ? 's' : ''} from logged date`);
    }
  }

  return { actionId: c.input.actionId, caseId: c.input.caseId, score, amountExact, reasons };
}

const byScore = (a: ScoredCandidate, b: ScoredCandidate) => b.score - a.score || a.actionId.localeCompare(b.actionId);

/**
 * Match statement lines to logged payments. Each payment is auto-matched to at most one line
 * (highest score wins, ties by line order); a line never auto-matches when two payments tie for it.
 */
export function matchStatement(lines: StatementLineInput[], candidates: PaymentCandidateInput[]): LineMatchResult[] {
  const prepared = candidates.map(prepareCandidate);
  const scored = new Map<number, ScoredCandidate[]>();
  for (const line of lines) {
    const pl = prepareLine(line);
    const list: ScoredCandidate[] = [];
    for (const c of prepared) {
      const s = scorePrepared(pl, c);
      if (s) list.push(s);
    }
    scored.set(line.key, list.sort(byScore));
  }

  // Auto-match proposals: lines with exactly one high, exact-amount candidate. Greedy by score, unique payments.
  const proposals = lines
    .map(line => {
      const high = scored.get(line.key)!.filter(s => s.score >= AUTO_MATCH_SCORE);
      return { line, high };
    })
    .filter(p => p.high.length === 1 && p.high[0].amountExact)
    .sort((a, b) => b.high[0].score - a.high[0].score || a.line.key - b.line.key);

  const takenActions = new Map<string, number>();
  const autoMatched = new Map<number, ScoredCandidate>();
  for (const { line, high } of proposals) {
    if (takenActions.has(high[0].actionId)) continue;
    takenActions.set(high[0].actionId, line.key);
    autoMatched.set(line.key, high[0]);
  }

  return lines.map(line => {
    const match = autoMatched.get(line.key);
    if (match) {
      return {
        key: line.key, status: 'auto_matched', matchedActionId: match.actionId, score: match.score,
        reason: `Auto-matched (score ${match.score}): ${match.reasons.join('; ')}`, candidates: [match],
      };
    }
    const all = scored.get(line.key)!;
    const available = all.filter(s => !takenActions.has(s.actionId) && s.score >= SUGGEST_SCORE);
    const top = available.slice(0, MAX_SUGGESTIONS);
    if (!top.length) {
      const takenElsewhere = all.find(s => takenActions.has(s.actionId) && s.score >= SUGGEST_SCORE);
      return {
        key: line.key, status: 'unmatched', matchedActionId: null, score: null, candidates: [],
        reason: takenElsewhere
          ? `Best payment already auto-matched to line ${takenActions.get(takenElsewhere.actionId)}`
          : all.length ? `No payment scored ${SUGGEST_SCORE}+ (best ${all[0].score}: ${all[0].reasons.join('; ')})` : 'No logged payment with this amount or account',
      };
    }
    const highCount = all.filter(s => s.score >= AUTO_MATCH_SCORE).length;
    const why = highCount > 1
      ? `${highCount} payments scored ${AUTO_MATCH_SCORE}+; pick one`
      : top[0].score >= AUTO_MATCH_SCORE && !top[0].amountExact
        ? 'Strong match but the amount differs; confirm manually'
        : all[0] && takenActions.has(all[0].actionId)
          ? `Best payment already auto-matched to line ${takenActions.get(all[0].actionId)}`
          : `Best score ${top[0].score} is below the auto-match threshold ${AUTO_MATCH_SCORE}`;
    return {
      key: line.key, status: 'suggested', matchedActionId: null, score: top[0].score, candidates: top,
      reason: `${why}. Top: ${top[0].reasons.join('; ')}`,
    };
  });
}
