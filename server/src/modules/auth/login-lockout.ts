/**
 * Per-account brute-force protection: after MAX_FAILURES wrong passwords inside WINDOW_MS the account
 * is locked for LOCK_MS, whatever IP the attempts come from. The per-IP throttle alone cannot do this
 * without also blocking a whole office that shares one IP.
 * ponytail: in-process memory; resets on restart and is per replica — move to Redis/DB for multi-instance.
 */
export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60_000;
export const LOCK_MS = 15 * 60_000;
const MAX_TRACKED = 10_000;

interface Entry {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

export class LoginLockout {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = Date.now) {}

  private key(email: string) {
    return email.trim().toLowerCase();
  }

  /** Milliseconds until the account unlocks, or 0 when it may try to log in. */
  lockedFor(email: string): number {
    const entry = this.entries.get(this.key(email));
    return entry ? Math.max(0, entry.lockedUntil - this.now()) : 0;
  }

  recordFailure(email: string): void {
    const key = this.key(email);
    const t = this.now();
    const prev = this.entries.get(key);
    const fresh = !prev || t - prev.firstFailureAt > WINDOW_MS;
    const failures = fresh ? 1 : prev.failures + 1;
    this.entries.set(key, {
      failures,
      firstFailureAt: fresh ? t : prev.firstFailureAt,
      lockedUntil: failures >= MAX_FAILURES ? t + LOCK_MS : prev?.lockedUntil ?? 0,
    });
    // Bound memory against attackers spraying random emails: drop the oldest entry.
    if (this.entries.size > MAX_TRACKED) this.entries.delete(this.entries.keys().next().value!);
  }

  recordSuccess(email: string): void {
    this.entries.delete(this.key(email));
  }
}
