import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, Role } from '../../types';
import { apiClient, authApi } from '../api';
import type { SessionUser } from '../api/client';

const toUser = (u: SessionUser): User => ({
  id: u.id,
  name: u.name,
  role: u.role as Role,
  agentCode: u.agentCode,
  target: u.target,
  dailyTarget: u.dailyTarget,
});

interface AuthContextType {
  currentUser: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => void;
  /** Always true — API mode only. Retained for backward compatibility with existing consumers. */
  useApi: true;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

/** Debtor and case data cached by App.tsx for offline fallback. It is personal data, so it must not outlive the session. */
const CASE_CACHE_KEYS = ['rv_api_cases', 'rv_api_debtors', 'rv_api_loans', 'rv_api_cache_ts'];

const clearCachedCaseData = (): void => {
  try {
    CASE_CACHE_KEYS.forEach(key => localStorage.removeItem(key));
    // Daily tasks, stats and streaks now come from the server; drop the old browser copies.
    Object.keys(localStorage)
      .filter(key => ['rv_daily_tasks_', 'rv_daily_stats_', 'rv_best_streak_'].some(prefix => key.startsWith(prefix)))
      .forEach(key => localStorage.removeItem(key));
  } catch {
    // Storage blocked (private mode): nothing was cached, so nothing to clear.
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Tokens used to live in localStorage (readable by any XSS). Wipe leftovers once; the
    // session now comes from the httpOnly refresh cookie and the access token stays in memory.
    apiClient.purgeLegacyStorage();
    let cancelled = false;
    apiClient.refreshSession()
      .then(session => {
        if (!cancelled && session) setCurrentUser(toUser(session.user));
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    apiClient.setOnAuthError(() => {
      clearCachedCaseData();
      setCurrentUser(null);
    });
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    try {
      // The server sets the refresh token as an httpOnly cookie; only the access token is kept.
      const res = await authApi.login(email, password);
      apiClient.setAccessToken(res.accessToken);
      clearCachedCaseData(); // never show one user's offline cache to the next
      setCurrentUser(toUser(res.user));
      return true;
    } catch {
      return false;
    }
  }, []);

  const logout = useCallback(() => {
    clearCachedCaseData();
    setCurrentUser(null);
    void apiClient.logout();
  }, []);

  return (
    <AuthContext.Provider value={{
      currentUser,
      isLoading,
      isAuthenticated: !!currentUser,
      login,
      logout,
      useApi: true,
    }}>
      {children}
    </AuthContext.Provider>
  );
};
