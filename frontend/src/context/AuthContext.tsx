import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { sampleState } from '../data/sampleData';
import { registerUnauthorizedHandler } from '../services/api';
import { authService, type BackendTokenResponse } from '../services/auth.service';
import {
  AUTH_STRATEGY,
  getAccessToken,
  getDefaultDataMode,
  setAccessToken,
  setStoredDataMode,
} from '../services/config';
import type {
  AuthSession,
  BusinessWorkspace,
  DataMode,
  LoginPayload,
  RegisterPayload,
  User,
} from '../types';

const SAMPLE_SIGNED_OUT_KEY = 'shopsync_sample_signed_out';

interface AuthContextValue {
  session: AuthSession | null;
  user: User | null;
  business: BusinessWorkspace | null;
  workspaces: BusinessWorkspace[];
  dataMode: DataMode;
  isAuthenticated: boolean;
  isLoadingSession: boolean;
  sessionExpiredMessage: string | null;
  login: (payload: LoginPayload, overrideMode?: DataMode) => Promise<void>;
  register: (payload: RegisterPayload, overrideMode?: DataMode) => Promise<void>;
  logout: () => Promise<void>;
  adoptToken: (res: BackendTokenResponse) => Promise<void>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  setDataMode: (mode: DataMode) => Promise<void>;
  updateLocalBusiness: (business: BusinessWorkspace) => void;
  updateLocalUser: (user: User) => void;
  clearSessionExpiredMessage: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [dataMode, setDataModeState] = useState<DataMode>(() => getDefaultDataMode());
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setSession(null);
      setSessionExpiredMessage('Your session expired or was revoked. Sign in again to continue.');
    });
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      setIsLoadingSession(true);
      try {
        if (dataMode === 'sample') {
          const explicitlySignedOut =
            typeof window !== 'undefined' &&
            window.sessionStorage.getItem(SAMPLE_SIGNED_OUT_KEY) === '1';
          if (explicitlySignedOut) {
            if (active) setSession(null);
            return;
          }
          const current = await authService.getCurrentSession('sample');
          if (active) setSession(current);
          return;
        }

        // In live API mode, check token or cookie session
        if (AUTH_STRATEGY === 'bearer' && !getAccessToken()) {
          if (active) setSession(null);
          return;
        }
        const current = await authService.getCurrentSession('api');
        if (active) setSession(current);
      } catch {
        if (active) setSession(null);
      } finally {
        if (active) setIsLoadingSession(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [dataMode]);

  const login = useCallback(
    async (payload: LoginPayload, overrideMode?: DataMode) => {
      const targetMode = overrideMode ?? dataMode;
      const nextSession = await authService.login(payload, targetMode);
      if (targetMode !== dataMode) {
        setStoredDataMode(targetMode);
        setDataModeState(targetMode);
      }
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(SAMPLE_SIGNED_OUT_KEY);
      }
      setSessionExpiredMessage(null);
      setSession(nextSession);
    },
    [dataMode]
  );

  const register = useCallback(
    async (payload: RegisterPayload, overrideMode?: DataMode) => {
      const targetMode = overrideMode ?? dataMode;
      const nextSession = await authService.register(payload, targetMode);
      if (targetMode !== dataMode) {
        setStoredDataMode(targetMode);
        setDataModeState(targetMode);
      }
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(SAMPLE_SIGNED_OUT_KEY);
      }
      setSessionExpiredMessage(null);
      setSession(nextSession);
    },
    [dataMode]
  );

  const logout = useCallback(async () => {
    await authService.logout(dataMode);
    if (dataMode === 'sample' && typeof window !== 'undefined') {
      window.sessionStorage.setItem(SAMPLE_SIGNED_OUT_KEY, '1');
    }
    setSession(null);
  }, [dataMode]);

  const adoptToken = useCallback(async (res: BackendTokenResponse) => {
    const nextSession = await authService.adoptToken(res, true);
    setStoredDataMode('api');
    setDataModeState('api');
    setSessionExpiredMessage(null);
    setSession(nextSession);
  }, []);

  const switchWorkspace = useCallback(
    async (workspaceId: string) => {
      if (dataMode === 'api') {
        // The tenant is part of the access token, so switching needs a new token.
        setSession(await authService.switchTenant(workspaceId));
        return;
      }
      setSession((prev) => {
        const nextBiz = prev?.workspaces.find((w) => w.id === workspaceId);
        if (!prev || !nextBiz) return prev;
        sampleState.activeWorkspaceId = workspaceId;
        return { ...prev, business: nextBiz };
      });
    },
    [dataMode]
  );

  const setDataMode = useCallback(async (nextMode: DataMode) => {
    setStoredDataMode(nextMode);
    setSessionExpiredMessage(null);
    if (nextMode === 'api') {
      setAccessToken(null);
      setSession(null);
    } else if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(SAMPLE_SIGNED_OUT_KEY);
    }
    setDataModeState(nextMode);
  }, []);

  const updateLocalBusiness = useCallback((updated: BusinessWorkspace) => {
    setSession((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        business: updated,
        workspaces: prev.workspaces.map((w) => (w.id === updated.id ? updated : w)),
      };
    });
  }, []);

  const updateLocalUser = useCallback((updated: User) => {
    setSession((prev) => (prev ? { ...prev, user: updated } : prev));
  }, []);

  const clearSessionExpiredMessage = useCallback(() => {
    setSessionExpiredMessage(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        business: session?.business ?? null,
        workspaces: session?.workspaces ?? [],
        dataMode,
        isAuthenticated: Boolean(session),
        isLoadingSession,
        sessionExpiredMessage,
        login,
        register,
        logout,
        adoptToken,
        switchWorkspace,
        setDataMode,
        updateLocalBusiness,
        updateLocalUser,
        clearSessionExpiredMessage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
