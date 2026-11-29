import type { DataMode } from '../types';

// Ensure import.meta.env is defined in non-Vite environments (e.g. Node tests / scripts)
if (typeof import.meta !== 'undefined' && !import.meta.env) {
  (import.meta as unknown as { env: Record<string, string | undefined> }).env =
    typeof process !== 'undefined' ? process.env : {};
}

export const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8000/api/v1';

export type AuthStrategy = 'bearer' | 'cookie';

export const AUTH_STRATEGY: AuthStrategy =
  import.meta.env.VITE_AUTH_STRATEGY === 'cookie' ? 'cookie' : 'bearer';

const DATA_MODE_STORAGE_KEY = 'shopsync_data_mode';
const ACCESS_TOKEN_STORAGE_KEY = 'shopsync_access_token';
const SESSION_PERSIST_KEY = 'shopsync_remember_session';

/**
 * In-memory token store for highest XSS resilience when using Bearer JWTs.
 * Optionally mirrors to sessionStorage (default) or localStorage (only when
 * user explicitly opts into "Remember me"). When FastAPI enables HttpOnly
 * cookies (VITE_AUTH_STRATEGY=cookie), no token is stored in JS at all.
 */
let inMemoryAccessToken: string | null = null;

export function getDefaultDataMode(): DataMode {
  const envMode = import.meta.env.VITE_DATA_MODE as string | undefined;
  if (envMode === 'api' || envMode === 'sample') {
    return envMode;
  }
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(DATA_MODE_STORAGE_KEY);
    if (stored === 'api' || stored === 'sample') {
      return stored;
    }
  }
  return 'sample';
}

export function setStoredDataMode(mode: DataMode): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(DATA_MODE_STORAGE_KEY, mode);
  }
}

export function getAccessToken(): string | null {
  if (AUTH_STRATEGY === 'cookie') return null;
  if (inMemoryAccessToken) return inMemoryAccessToken;
  if (typeof window === 'undefined') return null;

  const sessionTok = window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  if (sessionTok) {
    inMemoryAccessToken = sessionTok;
    return sessionTok;
  }

  const persistentTok = window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  if (persistentTok) {
    inMemoryAccessToken = persistentTok;
    return persistentTok;
  }

  return null;
}

/** True when the user asked to stay signed in on this device. */
export function isSessionPersistent(): boolean {
  return typeof window !== 'undefined' && window.localStorage.getItem(SESSION_PERSIST_KEY) === '1';
}

export function setAccessToken(token: string | null, rememberMe = false): void {
  if (AUTH_STRATEGY === 'cookie') return;
  inMemoryAccessToken = token;
  if (typeof window === 'undefined') return;

  if (!token) {
    window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(SESSION_PERSIST_KEY);
    return;
  }

  if (rememberMe) {
    window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
    window.localStorage.setItem(SESSION_PERSIST_KEY, '1');
    window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } else {
    window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
    window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(SESSION_PERSIST_KEY);
  }
}
