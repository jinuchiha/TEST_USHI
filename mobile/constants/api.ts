import * as SecureStore from 'expo-secure-store';

const API_BASE = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await SecureStore.getItemAsync('accessToken');
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  fetch: apiFetch,
  getBase: () => API_BASE,
};

export const Endpoints = {
  LOGIN: '/api/auth/login',
  REFRESH: '/api/auth/refresh',
  LOGOUT: '/api/auth/logout',
  ME: '/api/auth/me',
  CASES: '/api/cases',
  CASE: (id: string) => `/api/cases/${id}`,
  CASE_ACTIONS: (caseId: string) => `/api/cases/${caseId}/actions`,
  CASE_PAYMENT: (caseId: string) => `/api/cases/${caseId}/actions/payment`,
  CASE_STATUS: (id: string) => `/api/cases/${id}/status`,
};
