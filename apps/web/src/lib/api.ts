import { DemoError, IS_DEMO, demoRequest } from './demo';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (IS_DEMO) {
    try {
      return (await demoRequest(method, path)) as T;
    } catch (e) {
      if (e instanceof DemoError) throw new ApiError(e.status, e.message, 'demo');
      throw e;
    }
  }
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(method !== 'GET' ? { 'x-rayza-csrf': '1' } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('rayza:unauthorized'));
  }
  if (!res.ok) {
    let p: { title?: string; code?: string; details?: unknown; issues?: { message: string }[] } =
      {};
    try {
      p = await res.json();
    } catch {
      /* not JSON */
    }
    throw new ApiError(
      res.status,
      p.issues?.[0]?.message ?? p.title ?? res.statusText,
      p.code ?? 'error',
      p.details ?? p.issues,
    );
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => request<T>('POST', p, b),
  put: <T>(p: string, b: unknown) => request<T>('PUT', p, b),
  del: <T>(p: string) => request<T>('DELETE', p),
};
