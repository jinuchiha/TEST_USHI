import { LoginLockout, MAX_FAILURES, WINDOW_MS, LOCK_MS } from './login-lockout';

describe('LoginLockout', () => {
  let t: number;
  let lockout: LoginLockout;

  beforeEach(() => {
    t = 1_000_000;
    lockout = new LoginLockout(() => t);
  });

  const fail = (email: string, times: number) => {
    for (let i = 0; i < times; i++) lockout.recordFailure(email);
  };

  it('allows logins below the failure limit', () => {
    fail('a@x.com', MAX_FAILURES - 1);
    expect(lockout.lockedFor('a@x.com')).toBe(0);
  });

  it('locks the account after MAX_FAILURES, case-insensitive', () => {
    fail('A@X.com ', MAX_FAILURES);
    expect(lockout.lockedFor('a@x.com')).toBe(LOCK_MS);
  });

  it('unlocks after LOCK_MS', () => {
    fail('a@x.com', MAX_FAILURES);
    t += LOCK_MS;
    expect(lockout.lockedFor('a@x.com')).toBe(0);
  });

  it('forgets old failures outside the window', () => {
    fail('a@x.com', MAX_FAILURES - 1);
    t += WINDOW_MS + 1;
    fail('a@x.com', 1);
    expect(lockout.lockedFor('a@x.com')).toBe(0);
  });

  it('a successful login clears the counter', () => {
    fail('a@x.com', MAX_FAILURES - 1);
    lockout.recordSuccess('a@x.com');
    fail('a@x.com', MAX_FAILURES - 1);
    expect(lockout.lockedFor('a@x.com')).toBe(0);
  });

  it('locks one account without affecting another', () => {
    fail('a@x.com', MAX_FAILURES);
    expect(lockout.lockedFor('b@x.com')).toBe(0);
  });
});
