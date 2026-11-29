import type { ApiErrorShape } from '../types';
import { API_BASE_URL, AUTH_STRATEGY, getAccessToken, setAccessToken } from './config';

export class ApiError extends Error implements ApiErrorShape {
  status: number;
  code?: string;
  details?: Record<string, string[]>;

  constructor({ status, message, code, details }: ApiErrorShape) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorizedCallback: UnauthorizedHandler | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedHandler): void {
  onUnauthorizedCallback = handler;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  params?: Record<string, string | number | boolean | undefined | null>;
  skipAuth?: boolean;
}

function buildUrl(path: string, params?: RequestOptions['params']): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${API_BASE_URL}${cleanPath}`);

  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, params, skipAuth = false, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');

  if (!skipAuth && AUTH_STRATEGY === 'bearer') {
    const token = getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, params), {
      ...rest,
      headers,
      credentials: AUTH_STRATEGY === 'cookie' ? 'include' : 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: `Unable to reach the ShopSync API at ${API_BASE_URL}. Confirm the FastAPI server is running or switch to Sample Preview mode.`,
    });
  }

  if (response.status === 401) {
    const isUnauthenticatedEndpoint =
      skipAuth ||
      path.includes('/auth/login') ||
      path.includes('/auth/register') ||
      path.includes('/auth/invitations');

    if (!isUnauthenticatedEndpoint) {
      setAccessToken(null);
      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
      throw new ApiError({
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Your session has expired. Please sign in again.',
      });
    }
    // For login and unauthenticated endpoints, do not revoke existing session state
    // or trigger session-expired callbacks; fall through to parse the backend error payload.
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await response.json().catch(() => null) : await response.text();

  if (!response.ok) {
    let detailMessage: string | undefined;
    let code: string | undefined;
    let details: Record<string, string[]> | undefined;

    if (payload && typeof payload === 'object') {
      const errObj = (payload as Record<string, unknown>).error as Record<string, unknown> | undefined;
      if (errObj && typeof errObj === 'object') {
        if (typeof errObj.message === 'string') {
          detailMessage = errObj.message;
        }
        if (typeof errObj.code === 'string') {
          code = errObj.code;
        }
        if (Array.isArray(errObj.details)) {
          details = {};
          for (const d of errObj.details as Array<{ field?: string; message?: string }>) {
            const key = d.field || 'general';
            if (!details[key]) details[key] = [];
            if (d.message) details[key].push(d.message);
          }
        } else if (errObj.details && typeof errObj.details === 'object') {
          details = errObj.details as Record<string, string[]>;
        }
      }

      if (!detailMessage) {
        const anyPayload = payload as Record<string, unknown>;
        if (typeof anyPayload.detail === 'string') {
          detailMessage = anyPayload.detail;
        } else if (typeof anyPayload.message === 'string') {
          detailMessage = anyPayload.message;
        } else if (Array.isArray(anyPayload.detail)) {
          detailMessage = (anyPayload.detail as Array<{ msg?: string; message?: string }>)
            .map((d) => d.msg || d.message)
            .filter(Boolean)
            .join('; ');
        }
      }

      const anyPayload = payload as Record<string, unknown>;
      if (!code && typeof anyPayload.code === 'string') {
        code = anyPayload.code;
      }
      if (!details && anyPayload.errors && typeof anyPayload.errors === 'object') {
        details = anyPayload.errors as Record<string, string[]>;
      }
    }

    let message = detailMessage;
    if (!message) {
      message =
        response.status === 401
          ? 'Invalid email or password.'
          : `Request failed with status ${response.status}.`;
    } else if (
      response.status === 401 &&
      message.toLowerCase().includes('invalid email or password') &&
      !message.endsWith('.')
    ) {
      message = `${message}.`;
    }

    throw new ApiError({
      status: response.status,
      message,
      code,
      details,
    });
  }

  return payload as T;
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
