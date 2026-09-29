# Runbook: error monitoring (Sentry) and uptime

Error monitoring is **off unless a DSN is configured**. With no DSN the SDKs are never
initialised and make no network calls. Both apps scrub PII before anything is sent (see
"What is scrubbed").

| Package | Version | Where |
|---|---|---|
| `@sentry/node` | ^11.1.0 | `server/` (init: `server/src/observability/instrument.ts`, first import of `main.ts`) |
| `@sentry/react` | ^11.1.0 | root frontend (init: `src/observability/instrument.ts`, first import of `index.tsx`) |

---

## 1. Create the Sentry projects

1. In Sentry, create (or use) the company organisation. If you can choose the data region, pick
   the one that matches your data-residency policy (Sentry offers US and EU regions, chosen when the
   organisation is created).
2. Create two projects: **crm-api** (platform *Node.js*) and **crm-web** (platform *React*).
3. For **each** project, open **Settings → Security & Privacy** and turn on (server-side,
   defence in depth on top of our own scrubbing):
   * **Data Scrubber** and **Use Default Scrubbers**
   * **Prevent Storing of IP Addresses**
   * **Additional Sensitive Fields**: `cnic`, `emirates`, `phone`, `mobile`, `whatsapp`,
     `balance`, `debtor`, `email`, `name`
4. Copy each project's DSN (**Settings → Client Keys (DSN)**). A DSN is not a secret in the
   password sense (browsers see the frontend one), but keep it out of the repo so that forks and
   local builds do not report into production.

## 2. Configure

### Backend (`server/.env` on the API host)

| Variable | Default | Meaning |
|---|---|---|
| `SENTRY_DSN` | *(empty = off)* | DSN of **crm-api** |
| `SENTRY_ENVIRONMENT` | `NODE_ENV` | e.g. `production`, `staging` |
| `SENTRY_RELEASE` | `debt-recovery-crm-server@<package.json version>` | set to the git SHA on deploy for per-release grouping |
| `SENTRY_TRACES_SAMPLE_RATE` | `0` | 0–1. Leave 0 (errors only) unless you need performance traces |

Restart the API. The startup log says either `Error monitoring enabled (SENTRY_DSN set)` or
`Error monitoring disabled (SENTRY_DSN not set)`. The DSN itself is never printed.

The backend reports **only unexpected errors**: responses with status ≥ 500 from the global
exception filter, plus uncaught exceptions and unhandled rejections. 4xx responses (validation,
401/403, 404) are never reported. They are client errors, and 401/403 are already recorded in
the compliance trail.

### Frontend (Vercel → Project → Settings → Environment Variables)

| Variable | Default | Meaning |
|---|---|---|
| `VITE_SENTRY_DSN` | *(empty = off)* | DSN of **crm-web**. Set it for the **Production** environment only (and Preview only if you want preview noise) |
| `VITE_SENTRY_ENVIRONMENT` | Vite mode (`production`) | e.g. `production` / `preview` |
| `VITE_SENTRY_RELEASE` | *(none)* | optional release name |
| `VITE_SENTRY_TRACES_SAMPLE_RATE` | `0` | 0–1. Browser tracing is only loaded when this is above 0 |

`VITE_*` values are baked in **at build time**, so trigger a redeploy after changing them. There
is no Content-Security-Policy on the Vercel site today. If one is added, allow `connect-src` to
the Sentry ingest host shown in the DSN.

**Session Replay is deliberately not installed.** Replays record the DOM, which is full of
debtor data. Do not enable it.

The signed-in user is attached as `{ id, role }` only (`src/observability/SentryUserSync.tsx`)
and cleared on logout. Never name, email or IP.

## 3. What is scrubbed

Implemented as pure, unit-tested functions in `server/src/observability/scrub.ts` (tests:
`scrub.spec.ts`, plus `sentry.capture.spec.ts`, which runs the real SDK with an in-memory transport).
The frontend has a copy in `src/observability/scrub.ts` (tests: `scrub.test.ts`). Keep the two in
sync.

1. **Nothing optional is collected.** SDK v10+ replaced `sendDefaultPii` with `dataCollection`.
   Both apps set `userInfo: false`, `cookies: false`, request headers limited to `user-agent`, no
   response headers, `httpBodies: []`, `urlQueryParams: false`, `stackFrameVariables: false` (no
   local variable values), and no DB query parameters, queue payloads, GenAI or GraphQL payloads.
   The server also disables `includeServerName`.
2. **Allowlist rebuild** (`beforeSend` / `beforeSendTransaction`):
   * `request` → only `method`, the URL **without query string or fragment**, and the `user-agent`
     header. Body, cookies, all other headers, query string and env are dropped.
   * `user` → only `id` and `role`.
3. **Pattern scrubbing** of every remaining string (message, exception values, extra, contexts,
   tags, span data, breadcrumbs, URLs):

   | Pattern | Replaced with |
   |---|---|
   | JWTs (`eyJ…`) | `[REDACTED_JWT]` |
   | Emails | `[REDACTED_EMAIL]` |
   | Emirates ID `784-YYYY-NNNNNNN-C` (with or without dashes) | `[REDACTED_EID]` |
   | CNIC `NNNNN-NNNNNNN-N` (with or without dashes) | `[REDACTED_CNIC]` |
   | Phones `+971…`, `00971…`, `+92…`, `0092…`, UAE `05X…`, PK `03XX…` | `[REDACTED_PHONE]` |
   | Any other run of 10+ digits (account/card numbers, bare IDs) | `[REDACTED_NUMBER]` |

4. **Sensitive keys:** any value under a key that looks like a password, token, authorization,
   cookie, header, session, CNIC, Emirates ID, passport, phone, mobile, WhatsApp, email, balance,
   IBAN, account number, salary, birth date, address, debtor, guarantor or person name is replaced
   with `[REDACTED]`, whatever its type. Stack-frame `vars` and any `query`/`query_string` keys are
   removed.
5. **Breadcrumbs:** console breadcrumbs are dropped entirely, because log lines routinely contain
   PII. HTTP and navigation breadcrumbs keep only query-less URLs.

Known limit: free-text that contains a debtor's **name** cannot be recognised by pattern.
Exception messages should therefore not interpolate names. The server's production error
responses already replace unexpected error messages with "Internal server error".

## 4. Test that events arrive

Do this in staging first. There is no debug route, by design.

**Backend.** On the API host, from `server/` after `npm run build`, with `SENTRY_DSN` set in `.env`:

```bash
node -e "require('./dist/observability/instrument'); const S = require('@sentry/node'); S.captureException(new Error('Sentry backend test 35202-1234567-1')); S.flush(5000).then(() => console.log('sent'))"
```

This is the SDK's documented way to verify a setup (capture an error, then flush). The issue
should appear in **crm-api** within a minute, with the number shown as `[REDACTED_CNIC]`, which
confirms that scrubbing is active.

**Frontend.** Open the deployed app with DevTools, and in the console run:

```js
setTimeout(() => { throw new Error('Sentry frontend test 0501234567'); });
```

The uncaught error goes through the SDK's global error handler and shows up in **crm-web** as
`Sentry frontend test [REDACTED_PHONE]`. Resolve both test issues afterwards.

## 5. Alerting (suggested)

In each project, under **Alerts → Create Alert**:

* **Issue alert:** "A new issue is created" → notify the on-call channel (email / Slack / Teams).
* **Issue alert:** "The issue is seen more than 50 times in 1 hour" → high priority.
* **Metric alert** (crm-api): number of errors > 20 in 5 minutes → page the on-call.
* Filter alerts to `environment:production`.
* Optional: a **Cron monitor** for the nightly `npm run backup:db`
  (see [RUNBOOK-backups.md](RUNBOOK-backups.md)).

## 6. Uptime monitoring: health endpoints

Defined in `server/src/app.controller.ts` (throttling skipped for all three):

| Endpoint | Returns |
|---|---|
| `GET /api/health` | `{ status: 'ok' \| 'degraded', timestamp, uptime, version, services.database { status, latencyMs }, memory { rss, heap } }`. Runs `SELECT 1` against the DB |
| `GET /api/ready` | `{ status: 'ready' }`, or an error (500) when the DB connection is not initialised |
| `GET /api/health/hr` | attendance/leave tables reachable, today's attendance record count, and an alert if it is 0 |

> **Important: these endpoints are currently behind `JwtAuthGuard`** (applied to the whole
> controller). An unauthenticated probe gets **401**, including the Dockerfile `HEALTHCHECK` and
> the k8s liveness/readiness probes, which call them without a token. Until that is changed
> (make `health`/`ready` public, keep `health/hr` guarded), an external monitor can only use
> "responds at all" semantics:
>
> * **Liveness/tunnel check:** monitor `GET https://<tunnel-host>/api/health` and treat **HTTP 401**
>   as up (use "expected status code 401" in UptimeRobot / Better Stack / Pingdom). This proves
>   that the tunnel, Node process and Nest routing are up. It does **not** prove the DB is up.
> * Once the endpoint is public: expect **200** plus keyword `"status":"ok"` (a `"degraded"` body
>   still returns 200, so use the keyword check), and alert when DB `latencyMs` goes over ~1000.
>
> Interval 1–5 min. Alert after 2 consecutive failures. Also monitor the Vercel frontend URL for
> HTTP 200.

The health response contains no PII, so it is safe to point third-party uptime services at it.
