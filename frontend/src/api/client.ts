import type { TokenPairResponse } from '@/types/auth';

const RAW_API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? '';

function normalizeConfiguredOrigin(raw: string): string {
  const trimmed = raw.replace(/\/+$/, '');
  if (!trimmed || trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function resolveApiBase(raw: string): string {
  const normalized = normalizeConfiguredOrigin(raw);
  if (!normalized) return '/api/v1';
  return normalized.endsWith('/api/v1') ? normalized : `${normalized}/api/v1`;
}

export const API_BASE = resolveApiBase(RAW_API_URL);

export function getTrackingWsUrl(): string {
  const explicitWs = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (explicitWs) {
    const cleanedWs = explicitWs.replace(/\/+$/, '');
    const withScheme = /^wss?:\/\//i.test(cleanedWs)
      ? cleanedWs
      : cleanedWs.startsWith('http')
        ? cleanedWs.replace(/^http/i, 'ws')
        : `wss://${cleanedWs}`;
    return withScheme.endsWith('/ws/tracking') ? withScheme : `${withScheme}/ws/tracking`;
  }

  const normalizedApi = normalizeConfiguredOrigin(RAW_API_URL);
  if (normalizedApi && /^https?:\/\//i.test(normalizedApi)) {
    const backendOrigin = normalizedApi.replace(/\/api\/v1$/, '');
    return `${backendOrigin.replace(/^http/i, 'ws')}/ws/tracking`;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/tracking`;
}

const ACCESS_KEY = 'surveysphere_access_token';
const REFRESH_KEY = 'surveysphere_refresh_token';
const STORAGE_MODE_KEY = 'surveysphere_storage_mode';

function getStorage(): Storage {
  const mode = localStorage.getItem(STORAGE_MODE_KEY);
  return mode === 'local' ? localStorage : sessionStorage;
}

export function saveTokens(access: string, refresh: string, rememberMe: boolean): void {
  localStorage.setItem(STORAGE_MODE_KEY, rememberMe ? 'local' : 'session');
  const target = rememberMe ? localStorage : sessionStorage;
  const other = rememberMe ? sessionStorage : localStorage;
  other.removeItem(ACCESS_KEY);
  other.removeItem(REFRESH_KEY);
  target.setItem(ACCESS_KEY, access);
  target.setItem(REFRESH_KEY, refresh);
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY) ?? sessionStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY) ?? sessionStorage.getItem(REFRESH_KEY);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(STORAGE_MODE_KEY);
}

let refreshPromise: Promise<string | null> | null = null;

async function attemptTokenRefresh(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!res.ok) {
          clearTokens();
          return null;
        }
        const data = (await res.json()) as TokenPairResponse;
        const rememberMe = getStorage() === localStorage;
        saveTokens(data.access_token, data.refresh_token, rememberMe);
        return data.access_token;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 45_000;

async function fetchWithTimeout(input: string, init: RequestInit): Promise<Response> {
  if (init.signal) {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        504,
        'The server is taking longer than expected to respond (it may be waking up). Please retry.'
      );
    }
    throw new ApiError(
      0,
      'Unable to reach the SurveySphere server. Check your connection and try again.'
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  if (!(rest.body instanceof FormData) && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json');
  }

  if (!skipAuth) {
    const token = getAccessToken();
    if (token) {
      reqHeaders.set('Authorization', `Bearer ${token}`);
    }
  }

  let response = await fetchWithTimeout(`${API_BASE}${path}`, {
    ...rest,
    headers: reqHeaders,
  });

  if (response.status === 401 && !skipAuth) {
    const newToken = await attemptTokenRefresh();
    if (newToken) {
      reqHeaders.set('Authorization', `Bearer ${newToken}`);
      response = await fetchWithTimeout(`${API_BASE}${path}`, {
        ...rest,
        headers: reqHeaders,
      });
    }
  }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === 'string') {
        detail = errBody.detail;
      } else if (Array.isArray(errBody?.detail) && errBody.detail.length > 0) {
        detail = errBody.detail
          .map((item: { msg?: string }) => item?.msg || 'Validation error')
          .join('. ');
      }
    } catch {
      // ignore non-json error response
    }
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
