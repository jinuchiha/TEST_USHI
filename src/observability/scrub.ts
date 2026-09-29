/**
 * PII scrubbing for everything sent to Sentry. Pure functions, no Sentry import, so the
 * rules are unit-tested in isolation (scrub.test.ts). This is a copy of the server rules in
 * server/src/observability/scrub.ts — keep the two in sync when changing a rule.
 *
 * Debtor data (CNIC, Emirates ID, phone numbers, emails, balances, names) must never
 * leave the system. The strategy is defence in depth:
 *   1. the SDK is configured to collect nothing optional (see sentry.ts: no replay, no default PII);
 *   2. this module rebuilds `request` and `user` from an allowlist and drops the rest;
 *   3. every remaining string in the event is pattern-scrubbed, and values under
 *      sensitive-looking keys are replaced wholesale.
 */

export const REDACTED = '[REDACTED]';
const MAX_DEPTH = 12;

/** Order matters: the most specific patterns run first so a JWT is not half-eaten by the email rule, etc. */
const PII_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // JWT / JWS (header.payload.signature) and bare base64url JSON headers.
  [/\beyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*){0,2}/g, '[REDACTED_JWT]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]'],
  // Emirates ID: 784-YYYY-NNNNNNN-C (15 digits). Before CNIC: shapes overlap.
  [/\b784-?\d{4}-?\d{7}-?\d\b/g, '[REDACTED_EID]'],
  // Pakistani CNIC: NNNNN-NNNNNNN-N (13 digits).
  [/\b\d{5}-?\d{7}-?\d\b/g, '[REDACTED_CNIC]'],
  // International UAE / PK numbers: +971…, 00971…, +92…, 0092…
  [/(?:\+|\b00)(?:971|92)[\s-]?\d(?:[\s-]?\d){6,10}\b/g, '[REDACTED_PHONE]'],
  // Local mobiles: UAE 05X XXX XXXX, PK 03XX XXXXXXX.
  [/\b0(?:5\d|3\d{2})(?:[\s-]?\d){7}\b/g, '[REDACTED_PHONE]'],
  // Any other long digit run (account/card numbers, unformatted IDs and phones).
  [/\b\d{10,}\b/g, '[REDACTED_NUMBER]'],
];

/** Values stored under keys like these are replaced entirely, whatever their shape. */
const SENSITIVE_KEY =
  /pass(word|wd)?|secret|token|authorization|cookie|header|session|cnic|emirates|national.?id|passport|phone|mobile|msisdn|whatsapp|e-?mail|balance|iban|account.?(no|num)|salary|birth|address|debtor|guarantor|full.?name|first.?name|last.?name|^name$|^username$|^body$|^data_?body$/i;

/** Keys that carry query strings — dropped outright. */
const QUERY_KEY = /^(query_string|query|url\.query|http\.query|search)$/i;

/** Keys that carry URLs — the query string and fragment are stripped. */
const URL_KEY = /(^|[._])(url|href|from|to|target|referr?er|full)$/i;

/** Stack-frame local variables: never sent. */
const DROP_KEY = /^vars$/;

export function scrubString(value: string): string {
  return PII_PATTERNS.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), value);
}

/** "https://x/a/b?phone=05…#frag" → "https://x/a/b" (then pattern-scrubbed, since paths can hold IDs too). */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return scrubString(cut === -1 ? url : url.slice(0, cut));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns a scrubbed deep copy; the input is never mutated. */
export function deepScrub(value: unknown, key = '', depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (key && SENSITIVE_KEY.test(key)) return REDACTED;
  if (typeof value === 'string') return URL_KEY.test(key) ? stripQuery(value) : scrubString(value);
  if (typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map(item => deepScrub(item, '', depth + 1));
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => !QUERY_KEY.test(k) && !DROP_KEY.test(k))
      .map(([k, v]) => [k, deepScrub(v, k, depth + 1)]),
  );
}

export interface ScrubbedUser {
  id?: string;
  role?: string;
}

/** Only {id, role} ever reaches Sentry — never name, email, username or IP. */
export function pickUser(user: unknown): ScrubbedUser | undefined {
  if (!isPlainObject(user)) return undefined;
  const id = typeof user.id === 'string' || typeof user.id === 'number' ? String(user.id) : undefined;
  const role = typeof user.role === 'string' ? user.role : undefined;
  if (id === undefined && role === undefined) return undefined;
  return { ...(id !== undefined && { id }), ...(role !== undefined && { role }) };
}

/** Rebuild the request from an allowlist: method, query-less URL and the user-agent header only. */
export function scrubRequest(request: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(request)) return undefined;
  const headers = isPlainObject(request.headers) ? request.headers : {};
  const uaKey = Object.keys(headers).find(k => k.toLowerCase() === 'user-agent');
  const userAgent = uaKey && typeof headers[uaKey] === 'string' ? (headers[uaKey] as string) : undefined;
  return {
    ...(typeof request.method === 'string' && { method: request.method }),
    ...(typeof request.url === 'string' && { url: stripQuery(request.url) }),
    ...(userAgent && { headers: { 'user-agent': userAgent } }),
  };
}

export interface BreadcrumbLike {
  category?: string;
}

/** Console breadcrumbs are dropped (log lines routinely contain PII); the rest are deep-scrubbed. */
export function scrubBreadcrumb<T extends BreadcrumbLike>(breadcrumb: T): T | null {
  if (breadcrumb.category === 'console') return null;
  return deepScrub(breadcrumb) as T;
}


/** Applies every rule to a Sentry event (error or transaction). Returns a new object. */
export function scrubEvent<T extends object>(event: T): T {
  const { request, user, breadcrumbs, ...rest } = event as Record<string, unknown>;
  const scrubbedRequest = scrubRequest(request);
  const scrubbedUser = pickUser(user);
  const scrubbedBreadcrumbs = Array.isArray(breadcrumbs)
    ? (breadcrumbs as BreadcrumbLike[]).map(b => scrubBreadcrumb(b)).filter((b): b is BreadcrumbLike => b !== null)
    : undefined;
  return {
    ...(deepScrub(rest) as Record<string, unknown>),
    ...(scrubbedRequest && { request: scrubbedRequest }),
    ...(scrubbedUser && { user: scrubbedUser }),
    ...(scrubbedBreadcrumbs && { breadcrumbs: scrubbedBreadcrumbs }),
  } as T;
}
