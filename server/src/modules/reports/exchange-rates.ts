/**
 * AED conversion rates for reporting. MUST stay identical to EXCHANGE_RATES in the frontend's
 * /utils.ts (the dashboards' client-side fallback uses those) — exchange-rates.spec.ts parses
 * utils.ts and fails the build if the two drift. Update both together when rates refresh.
 */
export const EXCHANGE_RATES_TO_AED: Readonly<Record<string, number>> = Object.freeze({
  AED: 1,
  SAR: 0.98,
  BHD: 9.74,
  KWD: 11.95,
  QAR: 1.01,
  OMR: 9.55,
  EGP: 0.071,
  JOD: 5.18,
  USD: 3.67,
});

export interface Money {
  /** Sum in each loan currency (unconverted). */
  byCurrency: Record<string, number>;
  /** Everything converted to AED. Unknown currencies convert 1:1, matching utils.ts convertToAED. */
  aed: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const toAed = (amount: number, currency: string | null | undefined): number =>
  amount * (EXCHANGE_RATES_TO_AED[(currency || 'AED').toUpperCase()] ?? 1);

/** Folds per-currency amounts into a Money value (immutable: returns a new object). */
export function toMoney(entries: Iterable<[string, number]>): Money {
  const byCurrency: Record<string, number> = {};
  let aed = 0;
  for (const [currency, amount] of entries) {
    if (!amount) continue;
    const key = (currency || 'AED').toUpperCase();
    byCurrency[key] = round2((byCurrency[key] ?? 0) + amount);
    aed += toAed(amount, key);
  }
  return { byCurrency, aed: round2(aed) };
}
