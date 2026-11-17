import createClient from 'openapi-fetch';
import type { paths } from './schema';

const noStoreSameOriginFetch: typeof fetch = (input, init) => fetch(input, {
  ...init,
  cache: 'no-store',
  credentials: 'same-origin',
});

export function createApiClient(baseUrl = '') {
  return createClient<paths>({ baseUrl, fetch: noStoreSameOriginFetch });
}

export function apiOrigin(apiBaseUrl: string | undefined): string | null {
  if (!apiBaseUrl?.trim()) return null;
  try {
    const parsed = new URL(apiBaseUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}
