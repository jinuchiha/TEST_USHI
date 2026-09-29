import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { ComplianceService } from './compliance.service';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * GET routes that expose debtor PII (CNIC, phones, balances): every read is recorded as "who looked".
 * Keys are Express route patterns as Nest registers them (req.route.path). There is no setGlobalPrefix
 * in main.ts — controllers carry the "api/" prefix themselves — so the pattern includes it.
 */
export const SENSITIVE_READS: Record<string, string> = {
  '/api/cases/:id': 'case.view',
  '/api/cases/search': 'case.search',
  '/api/debtors': 'debtor.list',
  '/api/debtors/:id': 'debtor.view',
  '/api/loans/:id': 'loan.view',
  '/api/tracing/contacts/:debtorId': 'tracing.view',
  '/api/communication/messages': 'message.history.view',
  '/api/compliance/events': 'compliance.trail.view',
  '/api/compliance/export': 'compliance.trail.export',
};

/** Routes whose own service writes a richer domain event; the generic HTTP event would only duplicate it. */
const SKIP = new Set(['/api/health', '/api/communication/webhooks/twilio']);

/**
 * Body keys whose values are never stored. Word-shaped on purpose: a bare /pin|otp/ also matched
 * "mapping" (the import column mapping) and "footprint", hiding exactly what the trail should show.
 */
const SECRET_KEY = /password|passwd|passcode|passphrase|^pass$|token|secret|authorization|cookie|api_?key|private_?key|credential|^otp|otp$|^pin(_?code)?$/i;
const MAX_STRING = 500;
const MAX_KEYS = 40;
/** A redacted body larger than this (e.g. a bulk JSON import) is replaced by a summary. */
const MAX_BODY_JSON = 8_000;

/** Copy of a request body safe to store: secrets masked, long strings and huge objects cut. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value !== 'object') return value;
  if (depth >= 4) return '[nested]';
  if (Array.isArray(value)) {
    const items = value.slice(0, 20).map(v => redact(v, depth + 1));
    return value.length > 20 ? [...items, `…${value.length - 20} more`] : items;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS)) {
    out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

/** redact() plus a size cap, so one bulk request cannot bloat the trail with thousands of debtor rows. */
export function redactBody(body: unknown): unknown {
  const redacted = redact(body);
  const size = (JSON.stringify(redacted) ?? '').length;
  if (size <= MAX_BODY_JSON) return redacted;
  const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body).slice(0, MAX_KEYS) : [];
  return { truncated: true, bytes: size, keys };
}

/** Multer uploads (single, array or fields): names and sizes only, never the content. */
function uploadedFiles(req: any): { name: string; size: number }[] | undefined {
  const raw: any[] = req.file
    ? [req.file]
    : Array.isArray(req.files)
      ? req.files
      : req.files && typeof req.files === 'object'
        ? Object.values(req.files as Record<string, any[]>).flat()
        : [];
  const files = raw.slice(0, 20).map(f => ({ name: String(f?.originalname ?? ''), size: Number(f?.size ?? 0) }));
  return files.length ? files : undefined;
}

function caseIdFrom(route: string, params: Record<string, string>, body: any): string | null {
  if (route.startsWith('/api/cases/:id')) return params.id ?? null;
  return params.caseId ?? body?.caseId ?? null;
}

@Injectable()
export class ComplianceInterceptor implements NestInterceptor {
  constructor(private compliance: ComplianceService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    const route: string = req.route?.path ?? req.path ?? req.url;
    const method: string = req.method;
    const readAction = method === 'GET' ? SENSITIVE_READS[route] : undefined;
    if (SKIP.has(route) || (!MUTATING.has(method) && !readAction)) return next.handle();

    const started = Date.now();
    let written = false;
    // Runs after the handler, so route-level interceptors (multer) have already filled req.body / req.file.
    const write = (outcome: 'success' | 'failed' | 'denied', status: number, error?: string) => {
      if (written) return; // a handler observable may emit more than once
      written = true;
      req.complianceRecorded = true; // tells the exception filter not to log this request twice
      const user = req.user;
      const isLogin = route === '/api/auth/login';
      const files = uploadedFiles(req);
      void this.compliance.record({
        action: isLogin ? 'auth.login' : readAction ?? `http.${method} ${route}`,
        outcome,
        actorId: user?.id ?? null,
        actorRole: user?.role ?? null,
        // Failed logins have no user yet: keep the attempted email (never the password).
        actorName: user?.name ?? (isLogin ? String(req.body?.email ?? '') : null),
        entityType: route.split('/')[2] ?? null,
        entityId: req.params?.id ?? req.params?.debtorId ?? null,
        caseId: caseIdFrom(route, req.params ?? {}, req.body),
        ip: req.ip ?? null,
        userAgent: req.headers?.['user-agent'] ?? null,
        details: {
          status,
          durationMs: Date.now() - started,
          ...(MUTATING.has(method) && req.body && Object.keys(req.body).length ? { body: redactBody(req.body) } : {}),
          ...(readAction && req.query && Object.keys(req.query).length ? { query: redact(req.query) } : {}),
          ...(files ? { files } : {}),
          ...(error ? { error: error.slice(0, 300) } : {}),
        },
      });
    };

    return next.handle().pipe(
      tap({
        next: () => write('success', context.switchToHttp().getResponse()?.statusCode ?? 200),
        error: (err: any) => {
          const status = Number(err?.status ?? err?.getStatus?.() ?? 500);
          write(status === 401 || status === 403 ? 'denied' : 'failed', status, err?.message);
        },
      }),
    );
  }
}
