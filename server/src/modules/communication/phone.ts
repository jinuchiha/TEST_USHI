/** Calling codes for the markets this CRM serves. Extend when a new country is onboarded. */
export const COUNTRY_CODES: Record<string, string> = { AE: '971', PK: '92' };

const MIN_E164_DIGITS = 8;
const MAX_E164_DIGITS = 15;

/**
 * Normalise a phone number as typed by an officer or imported from a bank sheet to E.164
 * ("+971501234567"). Handles "+971 50…", "00971…", UAE local "050…"/"50…", Pakistan local
 * "0300…"/"300…" and "+92…". Numbers with no country prefix fall back to `defaultCountry`.
 * Returns null when the input cannot be a phone number.
 */
export function normalisePhone(raw: string | null | undefined, defaultCountry = 'AE'): string | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().replace(/^whatsapp:/i, '');
  const hasPlus = cleaned.startsWith('+');
  let digits = cleaned.replace(/\D/g, '');
  if (!digits) return null;

  if (!hasPlus) {
    if (digits.startsWith('00')) {
      digits = digits.slice(2);
    } else if (/^05\d{8}$/.test(digits)) {
      digits = `971${digits.slice(1)}`; // UAE mobile, local trunk format
    } else if (/^03\d{9}$/.test(digits)) {
      digits = `92${digits.slice(1)}`; // Pakistan mobile, local trunk format
    } else if (/^5\d{8}$/.test(digits)) {
      digits = `971${digits}`;
    } else if (/^3\d{9}$/.test(digits)) {
      digits = `92${digits}`;
    } else if (digits.startsWith('0')) {
      digits = `${COUNTRY_CODES[defaultCountry.toUpperCase()] ?? COUNTRY_CODES.AE}${digits.slice(1)}`;
    } else if (!Object.values(COUNTRY_CODES).some(code => digits.startsWith(code) && digits.length > code.length + 7)) {
      digits = `${COUNTRY_CODES[defaultCountry.toUpperCase()] ?? COUNTRY_CODES.AE}${digits}`;
    }
  }

  if (digits.length < MIN_E164_DIGITS || digits.length > MAX_E164_DIGITS) return null;
  return `+${digits}`;
}

/** True when both inputs normalise to the same E.164 number. */
export function samePhone(a: string | null | undefined, b: string | null | undefined, defaultCountry = 'AE'): boolean {
  const x = normalisePhone(a, defaultCountry);
  return x !== null && x === normalisePhone(b, defaultCountry);
}
