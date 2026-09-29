# Runbook: database backups and restore

The CRM database (CockroachDB Cloud) holds debtor PII: CNIC / Emirates ID numbers, phone
numbers, balances. Every copy of it is as sensitive as production. Two layers protect it:

1. **CockroachDB Cloud managed backups.** Cockroach Labs takes these automatically. They are the
   first thing to use after a cluster-level disaster.
2. **Our own encrypted logical backup** (`npm run backup:db`). It is independent of the vendor
   account, can be restored into any PostgreSQL-compatible database, and is what you use to recover
   individual tables or to rehearse a restore.

---

## 1. CockroachDB Cloud managed backups

> Cockroach Labs changes plan names, defaults and console layout from time to time. The notes
> below are accurate as far as we know, but **check the official docs before relying on them in an
> incident**: "Managed Backups" (CockroachDB Cloud docs) and "Restore Data from a Backup" /
> "Backup and Restore Overview" (docs at cockroachlabs.com/docs/cockroachcloud/).

### Verify that backups exist (monthly, and after any plan change)

1. Sign in at <https://cockroachlabs.cloud> with an account that has Cluster Admin rights.
2. Open the CRM cluster. In the left navigation, open **Backup and Restore** (the page name in the
   console at the time of writing).
3. Check that the list shows recent backups and that the newest one is less than 24 hours old.
   Note the **frequency** and **retention** shown for the cluster.
4. On Standard / Advanced plans the frequency and retention can be changed on this page (the
   "Managed Backups" doc describes the allowed values). On the Basic (formerly "Serverless") plan
   the schedule is fixed by Cockroach Labs. Read the "Managed Backups" page for your plan's
   defaults and do not assume a value.
5. Write the result (date, newest backup time, retention) in the ops log.

If the page shows no backups, or you cannot see the page at all, open a ticket with Cockroach Labs
support straight away, and meanwhile rely on the logical backups below.

### Restore from a managed backup

* The restore is started from the same **Backup and Restore** page (select a backup, then
  **Restore**). Depending on the plan it restores the whole cluster, or can target a database or
  table. On some plans a restore needs a support ticket. The "Managed Backups" doc lists what your
  plan allows.
* A cluster restore **overwrites current data**. Before you start: stop the API (so agents stop
  writing), and take a logical backup of the current state (section 2) so nothing is lost if the
  wrong backup is picked.
* After the restore: start the API, check `GET /api/health`, and have a manager spot-check a few
  recently edited cases.

### Self-managed `BACKUP` to your own cloud storage (optional)

CockroachDB can also run `BACKUP INTO 'external://…'` to a bucket you control (docs: "Take Full
and Incremental Backups", "Take and Restore Encrypted Backups"). If you use this, the bucket must be
owned by the company, private, and in an approved region, and the backup must be encrypted
(`WITH encryption_passphrase` or KMS). Do not use a personal or third-party bucket.

---

## 2. Encrypted logical backup (`backup:db` / `restore:db`)

### What it produces

```
server/backups/2026-09-29T02-00-00-000Z/
  manifest.json                     table list, row counts, sha256 / IV / auth tag per file, columns
  000-users.ndjson.gz.enc           one JSON object per row per line, gzip, then AES-256-GCM
  001-debtors.ndjson.gz.enc
  ...
```

* **Scope:** every base table in the `public` schema. Tables are listed in foreign-key order
  (parents first), which is also the restore order.
* **Consistency:** on CockroachDB every page reads at one timestamp (`AS OF SYSTEM TIME` taken at
  the start), so the backup is a single point-in-time snapshot. On PostgreSQL it uses one
  `REPEATABLE READ READ ONLY` transaction. The backup must finish within the cluster's GC TTL
  (several hours on CockroachDB Cloud; check the "Managed Backups" doc or
  `SHOW ZONE CONFIGURATION FROM DATABASE`). For this database size that is not a concern.
* **Memory:** tables are read with keyset pagination (`WHERE pk > last ORDER BY pk LIMIT 5000`)
  and streamed to disk, so a table is never loaded into memory whole.
* **Values:** every value is stored in the database's own text form (no Date or number
  conversion), so timestamps keep microseconds and numerics and bigints stay exact. Generated
  columns and CockroachDB hidden columns (`rowid`) are skipped; the database recomputes them.
* **Encryption:** AES-256-GCM, a fresh random 96-bit IV per file, and a 128-bit auth tag. The
  table name is bound in as additional authenticated data, so files cannot be swapped between
  tables. The manifest stores IV, tag, sha256 and a short **key fingerprint** (not the key) so a
  restore can report "wrong key" clearly. The manifest itself holds no row data.
* **Retention:** after a successful run, sub-folders of `BACKUP_DIR` whose timestamp names are
  older than `BACKUP_RETENTION_DAYS` (default 14) are deleted. The run you just made is never
  deleted, and nothing else in the folder is touched.
* **Failure:** any error exits non-zero. A run in progress writes to `<timestamp>.partial` and
  renames it only once the manifest is written, so an aborted run never looks like a good backup.
* Files are created with mode 0600 and folders with 0700 (POSIX). On Windows, keep `BACKUP_DIR`
  on a disk only the service account and admins can read.

### Setup (once, on the machine that runs the API)

1. Generate the key:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
2. Put it in `server/.env` as `BACKUP_ENCRYPTION_KEY=...`.
3. **Store a second copy of the key outside this machine** (the company password manager or
   vault, restricted to the owners). If the key is lost, the backups cannot be restored. If the key
   leaks, generate a new one. Old backups stay readable only with the old key, so keep the old key
   until those backups have aged out.
4. Never paste the key into chat, tickets, CI logs or commits. The scripts never print it.
5. Optionally set `BACKUP_DIR` (default `server/backups`, which is git-ignored) and
   `BACKUP_RETENTION_DAYS`.

### Run a backup by hand

```bash
cd server
npm run backup:db
```

### Schedule it

**Windows (Task Scheduler)**, since the API runs on a Windows host:

```powershell
$action  = New-ScheduledTaskAction -Execute "cmd.exe" `
           -Argument '/c cd /d D:\CODING\CRM\server && npm run backup:db >> backups\backup.log 2>&1'
$trigger = New-ScheduledTaskTrigger -Daily -At 2:00am
Register-ScheduledTask -TaskName "CRM DB backup" -Action $action -Trigger $trigger `
  -User "SYSTEM" -RunLevel Highest -Description "Encrypted logical backup of the CRM database"
```

(Adjust the path. `backup.log` holds table names and row counts only, never row data or the key.)
In Task Scheduler, under the task's **Settings**, tick "Run task as soon as possible after a
scheduled start is missed".

**Linux (cron)**:

```cron
0 2 * * * cd /opt/crm/server && npm run backup:db >> /var/log/crm-backup.log 2>&1
```

**Know when it fails:** point a heartbeat or cron monitor at the job (for example, Sentry Crons
or any uptime tool's heartbeat URL, called only after `npm run backup:db` succeeds:
`npm run backup:db && curl -fsS <heartbeat-url>`). The heartbeat carries no data.

### Copy backups off the machine

A backup on the same disk as the database host does not survive losing that host. Copy the
timestamped folders (already encrypted) to company-controlled storage, such as an internal NAS or
a private company bucket with its own retention. Keep the encryption key somewhere else. Do **not**
copy them to personal cloud drives, and do **not** attach them to CI artifacts. The repository
workflows deliberately never upload backups.

### Restore

The restore always writes into an explicitly named target (`RESTORE_DB_*`). It never falls back
to `DB_*`.

```bash
cd server
# 1. Dry run (the default). Decrypts and authenticates every file and checks the row counts, and
#    if RESTORE_DB_HOST is set, also checks that every table and column exists in the target.
#    Writes nothing.
npm run restore:db -- backups/2026-09-29T02-00-00-000Z

# 2. Apply. Rows are inserted with INSERT ... ON CONFLICT DO NOTHING in batches of 500.
npm run restore:db -- backups/2026-09-29T02-00-00-000Z --apply
```

Target environment variables (in `server/.env` or the shell): `RESTORE_DB_HOST`,
`RESTORE_DB_PORT`, `RESTORE_DB_NAME`, `RESTORE_DB_USER`, `RESTORE_DB_PASSWORD`, `RESTORE_DB_SSL`.

How it behaves:

* **Production guard:** if `RESTORE_DB_HOST` + `RESTORE_DB_NAME` equal `DB_HOST` + `DB_NAME`, it
  refuses to run unless you add `--i-know-this-is-production`. Another database on the same
  cluster (e.g. `restore_check`) is allowed. The guard compares names, so a different hostname or
  IP for the same cluster is not detected. Double-check the target yourself.
* **Verification before any write:** each file's sha256 must match the manifest, and each file is
  fully decrypted once (which checks the GCM auth tag) before a single row is inserted. A modified,
  truncated or swapped file, or the wrong key, stops the restore with a non-zero exit.
* **Schema:** create the target schema first (run the migrations, or start the API once against it
  with the usual setup). In `--apply` mode a missing table or column aborts. Extra columns in the
  target are fine (they take their defaults).
* **Idempotent:** existing rows (same primary key or unique key) are skipped, so re-running is
  safe, and so is restoring into a database that already has part of the data. Existing rows are
  **not** updated to the backup's values.
* **Foreign keys:** tables go in parent-first order. Rows rejected by a foreign key (for example a
  user whose manager is restored later) are retried after all tables, until everything is placed.
  If a parent row is missing from both the backup and the target, the restore reports it and exits
  non-zero. Rows inserted up to that point stay (inserts are not wrapped in one transaction), and
  after fixing the cause you simply run it again.
* **Sequences:** `serial` / identity sequences are not advanced by the restore. On PostgreSQL, run
  `SELECT setval(pg_get_serial_sequence('tbl','id'), max(id)) FROM tbl;` for such tables. (The CRM
  entities mostly use UUID keys.)

### Restore drill (monthly)

1. Create an empty database on the cluster, e.g. `CREATE DATABASE restore_check;`, and create the
   schema in it.
2. `RESTORE_DB_NAME=restore_check npm run restore:db -- <latest backup> --apply`
3. Compare row counts of a few large tables against production. Then
   `DROP DATABASE restore_check CASCADE;`. It holds PII, so do not leave it lying around.
4. Record the result in the ops log.

### Automated self-test

`.github/workflows/backup-selftest.yml` runs weekly (and on PRs that touch the backup code)
against a throwaway PostgreSQL service with **synthetic data only**. It checks that the backup
refuses to run without a key, that the backup completes, that restoring into "production" is
refused, that a dry run writes nothing, that apply and re-apply give identical data, and that a
tampered file is rejected. It never sees production credentials and uploads nothing.
