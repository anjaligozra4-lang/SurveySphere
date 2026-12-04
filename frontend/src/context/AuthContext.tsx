import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiFetch, clearTokens, getAccessToken, saveTokens } from '@/api/client';
import type { TokenPairResponse, UserRole, UserSummary } from '@/types/auth';
import { clearOfflineCache } from '@/utils/offlineStore';

interface AuthContextValue {
  user: UserSummary | null;
  loading: boolean;
  login: (
    email: string,
    password: string,
    rememberMe: boolean,
    expectedRole?: UserRole
  ) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function roleHomePath(role: UserRole): string {
  if (role === 'admin') return '/admin/overview';
  if (role === 'supervisor') return '/supervisor/overview';
  return '/worker/overview';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserSummary>('/auth/me');
      setUser(me);
    } catch {
      clearTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (
      email: string,
      password: string,
      rememberMe: boolean,
      expectedRole?: UserRole
    ) => {
      const data = await apiFetch<TokenPairResponse>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          email,
          password,
          remember_me: rememberMe,
          ...(expectedRole ? { expected_role: expectedRole } : {}),
        }),
      });
      if (expectedRole && data.user.role !== expectedRole) {
        clearTokens();
        setUser(null);
        throw new Error(
          `Role mismatch: this account is registered as ${data.user.role.replace('_', ' ')}, not ${expectedRole.replace('_', ' ')}.`
        );
      }
      saveTokens(data.access_token, data.refresh_token, rememberMe);
      setUser(data.user);
      return data.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      if (getAccessToken()) {
        await apiFetch('/auth/logout', { method: 'POST' });
      }
    } catch {
      // always clear local tokens on logout
    } finally {
      clearTokens();
      await clearOfflineCache();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
