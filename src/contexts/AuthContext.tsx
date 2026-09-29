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
      setCurrentUser(null);
    });
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    try {
      // The server sets the refresh token as an httpOnly cookie; only the access token is kept.
      const res = await authApi.login(email, password);
      apiClient.setAccessToken(res.accessToken);
      setCurrentUser(toUser(res.user));
      return true;
    } catch {
      return false;
    }
  }, []);

  const logout = useCallback(() => {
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
