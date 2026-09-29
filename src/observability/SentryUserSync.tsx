import { useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { setSentryUser } from './sentry';

/** Mirrors the signed-in user into Sentry as {id, role} only. Renders nothing; no-op when Sentry is off. */
export function SentryUserSync(): null {
  const { currentUser } = useAuth();
  const id = currentUser?.id;
  const role = currentUser?.role;
  useEffect(() => {
    setSentryUser(id && role ? { id: String(id), role: String(role) } : null);
  }, [id, role]);
  return null;
}
