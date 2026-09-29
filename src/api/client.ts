export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/**
 * Sent on every request. The server requires it before accepting the httpOnly refresh cookie
 * (CSRF defence: cross-site forms cannot set custom headers) and uses it to recognise the web
 * client, which never receives the refresh token in a JSON body.
 */
const CSRF_HEADER = { 'X-Requested-With': 'recovantage' } as const;

/** Keys the pre-cookie client stored tokens under; wiped on boot. */
const LEGACY_TOKEN_KEYS = ['accessToken', 'refreshToken'] as const;

const REFRESH_LOCK_NAME = 'rv-auth-refresh';

/** These answer 401 for bad/absent credentials — never treat that as an expired session. */
const NO_REFRESH_PATHS = new Set(['/api/auth/login', '/api/auth/refresh', '/api/auth/logout']);

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | undefined>;
  timeoutMs?: number;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: string;
  agentCode?: string;
  target?: number;
  dailyTarget?: number;
}

export interface SessionResponse {
  accessToken: string;
  user: SessionUser;
}

type TokenListener = (token: string | null) => void;

class ApiClient {
  /** Access token lives only in memory — never in localStorage/sessionStorage. */
  private accessToken: string | null = null;
  private refreshInFlight: Promise<SessionResponse | null> | null = null;
  private tokenListeners = new Set<TokenListener>();
  private onAuthError: (() => void) | null = null;

  setAccessToken(token: string | null) {
    if (token === this.accessToken) return;
    this.accessToken = token;
    this.tokenListeners.forEach(listener => listener(token));
  }

  clearTokens() {
    this.setAccessToken(null);
    this.purgeLegacyStorage();
  }

  /** One-time cleanup of tokens the old client persisted in localStorage (XSS-readable). */
  purgeLegacyStorage() {
    try {
      LEGACY_TOKEN_KEYS.forEach(key => localStorage.removeItem(key));
    } catch {
      // Storage unavailable (private mode / blocked) — nothing to clean.
    }
  }

  getAccessToken() {
    return this.accessToken;
  }

  /** Subscribe to access-token changes (login, refresh, logout). Returns an unsubscribe fn. */
  onAccessTokenChange(listener: TokenListener): () => void {
    this.tokenListeners.add(listener);
    return () => { this.tokenListeners.delete(listener); };
  }

  setOnAuthError(callback: () => void) {
    this.onAuthError = callback;
  }

  /**
   * Exchanges the httpOnly refresh cookie for a new access token (the server rotates the cookie).
   * Concurrent callers share one request; across tabs a Web Lock serialises refreshes so a second
   * tab sends the already-rotated cookie instead of the revoked one.
   */
  refreshSession(): Promise<SessionResponse | null> {
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.withRefreshLock(() => this.doRefresh())
        .finally(() => { this.refreshInFlight = null; });
    }
    return this.refreshInFlight;
  }

  /** Revokes the refresh token server-side and clears the cookie. Best-effort. */
  async logout(): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: this.baseHeaders(),
      });
    } catch {
      // Offline / server down: local state is cleared regardless; cookie expires on its own.
    } finally {
      this.clearTokens();
    }
  }

  private async withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!locks) return fn();
    return locks.request(REFRESH_LOCK_NAME, fn);
  }

  private async doRefresh(): Promise<SessionResponse | null> {
    try {
      const response = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: this.baseHeaders(),
      });
      if (!response.ok) return null;
      const data = (await response.json()) as SessionResponse;
      if (!data?.accessToken) return null;
      this.setAccessToken(data.accessToken);
      return data;
    } catch {
      return null;
    }
  }

  private baseHeaders(): Record<string, string> {
    return {
      ...CSRF_HEADER,
      ...(import.meta.env.DEV ? { 'ngrok-skip-browser-warning': 'true' } : {}),
    };
  }

  private buildUrl(path: string, params?: Record<string, string | number | undefined>): string {
    const url = new URL(`${API_BASE}${path}`);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value));
        }
      });
    }
    return url.toString();
  }

  private buildHeaders(fetchOptions: RequestInit): Record<string, string> {
    const headers: Record<string, string> = {
      ...(fetchOptions.headers as Record<string, string> || {}),
      ...this.baseHeaders(),
    };
    if (this.accessToken) {
      headers['Authorization'] = `Bearer ${this.accessToken}`;
    }
    if (!(fetchOptions.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  }

  private async send(url: string, fetchOptions: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...fetchOptions,
        headers: this.buildHeaders(fetchOptions),
        credentials: 'include',
        signal: controller.signal,
      });
    } catch (err: any) {
      if (err.name === 'AbortError') {
        throw new Error('Request timed out — backend may be unreachable. Check that the server and Cloudflare tunnel are running.');
      }
      throw new Error(`Network error — cannot reach server. Check tunnel is running.\n${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Authenticated fetch with one silent refresh on 401; throws ApiError for non-2xx. */
  private async fetchAuthed(path: string, options: RequestOptions = {}): Promise<Response> {
    const { params, timeoutMs: timeoutOverride, ...fetchOptions } = options;
    const url = this.buildUrl(path, params);
    const timeoutMs = timeoutOverride ?? (fetchOptions.body instanceof FormData ? 120_000 : 30_000);

    let response = await this.send(url, fetchOptions, timeoutMs);

    if (response.status === 401 && !NO_REFRESH_PATHS.has(path)) {
      const session = await this.refreshSession();
      if (session) {
        response = await this.send(url, fetchOptions, timeoutMs);
      }
      if (!session || response.status === 401) {
        this.clearTokens();
        this.onAuthError?.();
        throw new Error('Authentication failed');
      }
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: response.statusText }));
      throw new ApiError(response.status, error.message || response.statusText, error);
    }
    return response;
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.fetchAuthed(path, options);
    if (response.status === 204) return {} as T;
    return response.json();
  }

  /**
   * GET a file (CSV export etc.) as a Blob. Uses the in-memory Bearer token like every other call,
   * so no token ever goes into a URL. filename comes from Content-Disposition when the server sends it.
   */
  async download(path: string, params?: Record<string, string | number | undefined>): Promise<{ blob: Blob; filename: string | null }> {
    const response = await this.fetchAuthed(path, { method: 'GET', params, timeoutMs: 120_000 });
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? null;
    return { blob: await response.blob(), filename };
  }

  get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
    return this.request<T>(path, { method: 'GET', params });
  }

  post<T>(path: string, body?: any, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
      ...options,
    });
  }

  patch<T>(path: string, body?: any): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  put<T>(path: string, body?: any): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }

  deleteWithBody<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'DELETE',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: any,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const apiClient = new ApiClient();
