import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';

const ACCESS_COOKIE = 'pod_admin_access';
const REFRESH_COOKIE = 'pod_admin_refresh';
const COOKIE_PATH = '/api/v1/admin';
const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;
const DEFAULT_READINESS_TIMEOUT_MS = 10_000;
const MAX_UPSTREAM_TIMEOUT_MS = 30_000;
const MAX_READINESS_TIMEOUT_MS = 75_000;
const loginBodySchema = z.object({ email: z.string().email().max(320), password: z.string().min(1).max(128) }).strict();
const tokenResultSchema = z.object({
  data: z.object({
    accessToken: z.string().min(1),
    accessExpiresIn: z.number().int().positive(),
    refreshToken: z.string().min(32),
    refreshExpiresIn: z.number().int().positive(),
    user: z.object({ id: z.string(), email: z.string(), displayName: z.string().nullable() }),
  }),
});

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

interface TokenResult {
  accessToken: string;
  accessExpiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
  user: { id: string; email: string; displayName: string | null };
}

type RefreshResult =
  | { kind: 'success'; tokens: TokenResult }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable' }
  | { kind: 'invalid-response' }
  | { kind: 'upstream-error'; response: Response };

function problem(request: NextRequest, status: number, code: string, title: string, detail: string): NextResponse {
  return NextResponse.json({
    type: `urn:pod:problem:${code.toLowerCase()}`,
    title,
    status,
    detail,
    code,
    requestId: request.headers.get('x-request-id') ?? randomUUID(),
  }, { status, headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' } });
}

function apiOrigin(): string | null {
  const value = process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isMutation(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

function isInventoryStockMutation(method: string, path: string): boolean {
  return method === 'POST' && /^inventory\/items\/[a-zA-Z0-9_-]+\/(?:receipts|adjustments)$/.test(path);
}

function isOrderCommandMutation(method: string, path: string): boolean {
  return method === 'POST' && /^orders\/[a-zA-Z0-9_-]+\/(?:confirm|cancel|start-processing|ship|complete)$/.test(path);
}

function expectedOrigin(request: NextRequest): string {
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ?? request.headers.get('host');
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? request.nextUrl.protocol.slice(0, -1);
  if (!host || !protocol) return request.nextUrl.origin;
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return request.nextUrl.origin;
  }
}

function originAllowed(request: NextRequest): boolean {
  const targetOrigin = expectedOrigin(request);
  const origin = request.headers.get('origin');
  if (origin) return origin === targetOrigin;

  const fetchSite = request.headers.get('sec-fetch-site');
  const referer = request.headers.get('referer');
  if (fetchSite && fetchSite !== 'same-origin') return false;
  if (referer) {
    try {
      return new URL(referer).origin === targetOrigin;
    } catch {
      return false;
    }
  }
  return fetchSite === 'same-origin';
}

function setAuthCookies(response: NextResponse, tokens: TokenResult): void {
  const secure = process.env.NODE_ENV === 'production';
  const common = { httpOnly: true, secure, sameSite: 'lax' as const, path: COOKIE_PATH };
  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, { ...common, maxAge: tokens.accessExpiresIn });
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, { ...common, maxAge: tokens.refreshExpiresIn });
}

function clearAuthCookies(response: NextResponse): void {
  const common = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: COOKIE_PATH, maxAge: 0 };
  response.cookies.set(ACCESS_COOKIE, '', common);
  response.cookies.set(REFRESH_COOKIE, '', common);
}

async function parseBody(request: NextRequest): Promise<unknown | null> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(length) && length > 100_000) return null;
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function configuredTimeout(name: string, fallback: number, maximum: number): number {
  const value = process.env[name]?.trim();
  if (!value || !/^\d+$/.test(value)) return fallback;
  const timeout = Number(value);
  return Number.isSafeInteger(timeout) && timeout >= 1_000 && timeout <= maximum
    ? timeout
    : fallback;
}

async function upstreamFetch(
  path: string,
  init: RequestInit,
  timeoutMs = configuredTimeout('ADMIN_BFF_UPSTREAM_TIMEOUT_MS', DEFAULT_UPSTREAM_TIMEOUT_MS, MAX_UPSTREAM_TIMEOUT_MS),
): Promise<Response> {
  const origin = apiOrigin();
  if (!origin) throw new Error('API endpoint is not configured.');
  return fetch(new URL(`/api/v1/${path}`, origin), {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function tokenResult(value: unknown): TokenResult | null {
  const parsed = tokenResultSchema.safeParse(value);
  return parsed.success ? parsed.data.data : null;
}

async function rotateRefreshToken(refreshToken: string): Promise<RefreshResult> {
  try {
    const response = await upstreamFetch('admin/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (response.status === 401) return { kind: 'unauthorized' };
    if (!response.ok) return { kind: 'upstream-error', response };
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      return { kind: 'invalid-response' };
    }
    const tokens = tokenResult(value);
    return tokens ? { kind: 'success', tokens } : { kind: 'invalid-response' };
  } catch {
    return { kind: 'unavailable' };
  }
}

function forwardResponse(upstream: Response, body: ArrayBuffer, tokens?: TokenResult | null): NextResponse {
  const headers = new Headers({
    'cache-control': 'no-store',
    'content-type': upstream.headers.get('content-type') ?? 'application/json',
  });
  const requestId = upstream.headers.get('x-request-id');
  if (requestId) headers.set('x-request-id', requestId);
  const response = new NextResponse(body, { status: upstream.status, headers });
  if (tokens) setAuthCookies(response, tokens);
  return response;
}

async function login(request: NextRequest): Promise<NextResponse> {
  const body = await parseBody(request);
  const parsed = loginBodySchema.safeParse(body);
  if (!parsed.success) return problem(request, 400, 'INVALID_REQUEST', 'Bad Request', 'Enter a valid email and password.');
  try {
    const upstream = await upstreamFetch('admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    if (!upstream.ok) return forwardResponse(upstream, await upstream.arrayBuffer());
    const tokens = tokenResult(await upstream.json());
    if (!tokens) return problem(request, 502, 'INVALID_AUTH_RESPONSE', 'Bad Gateway', 'The authentication service returned an invalid response.');
    const response = NextResponse.json({ data: { user: tokens.user } }, { headers: { 'cache-control': 'no-store' } });
    setAuthCookies(response, tokens);
    return response;
  } catch {
    return problem(request, 503, 'API_UNAVAILABLE', 'Service Unavailable', 'The admin API did not respond. Try again shortly.');
  }
}

async function refresh(request: NextRequest): Promise<NextResponse> {
  const rawToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!rawToken) return problem(request, 401, 'UNAUTHORIZED', 'Unauthorized', 'Sign in to continue.');
  const result = await rotateRefreshToken(rawToken);
  if (result.kind === 'unauthorized') {
    const response = problem(request, 401, 'UNAUTHORIZED', 'Unauthorized', 'Your admin session has expired. Sign in again.');
    clearAuthCookies(response);
    return response;
  }
  if (result.kind === 'unavailable') {
    return problem(request, 503, 'API_UNAVAILABLE', 'Service Unavailable', 'The admin API did not respond. Your session was kept. Try again shortly.');
  }
  if (result.kind === 'invalid-response') {
    return problem(request, 502, 'INVALID_AUTH_RESPONSE', 'Bad Gateway', 'The authentication service returned an invalid response. Your session was kept.');
  }
  if (result.kind === 'upstream-error') {
    return forwardResponse(result.response, await result.response.arrayBuffer());
  }
  const response = NextResponse.json({ data: { user: result.tokens.user } }, { headers: { 'cache-control': 'no-store' } });
  setAuthCookies(response, result.tokens);
  return response;
}

async function readiness(request: NextRequest): Promise<NextResponse> {
  if (!apiOrigin()) return problem(request, 503, 'API_NOT_CONFIGURED', 'Service Unavailable', 'Set the server API base URL before checking Backend readiness.');
  try {
    const upstream = await upstreamFetch(
      'health/ready',
      { method: 'GET', headers: { accept: 'application/json' } },
      configuredTimeout('ADMIN_BFF_READINESS_TIMEOUT_MS', DEFAULT_READINESS_TIMEOUT_MS, MAX_READINESS_TIMEOUT_MS),
    );
    return forwardResponse(upstream, await upstream.arrayBuffer());
  } catch {
    return problem(request, 503, 'API_UNAVAILABLE', 'Service Unavailable', 'The admin API readiness check did not complete.');
  }
}

async function logout(request: NextRequest): Promise<NextResponse> {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  let upstream: Response | undefined;
  try {
    if (refreshToken) {
      upstream = await upstreamFetch('admin/auth/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    }
  } catch {
    // Clear the browser cookies even when the API cannot be reached.
  }
  const response = upstream && !upstream.ok
    ? forwardResponse(upstream, await upstream.arrayBuffer())
    : NextResponse.json({ data: { ok: true } }, { headers: { 'cache-control': 'no-store' } });
  clearAuthCookies(response);
  return response;
}

async function proxy(request: NextRequest, path: string): Promise<NextResponse> {
  const accessCookie = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshCookie = request.cookies.get(REFRESH_COOKIE)?.value;
  const target = `admin/${path}${request.nextUrl.search}`;
  const method = request.method;
  const contentType = request.headers.get('content-type');
  const idempotencyKey = isInventoryStockMutation(method, path) || isOrderCommandMutation(method, path)
    ? request.headers.get('idempotency-key')
    : null;
  const rawBody = isMutation(method) ? await request.text() : '';
  if (rawBody.length > 100_000) return problem(request, 413, 'REQUEST_TOO_LARGE', 'Content Too Large', 'The catalog request is too large.');

  const send = (accessToken?: string) => upstreamFetch(target, {
    method,
    headers: {
      ...(contentType ? { 'content-type': contentType } : {}),
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...(request.headers.get('accept') ? { accept: request.headers.get('accept') as string } : {}),
      ...(request.headers.get('x-request-id') ? { 'x-request-id': request.headers.get('x-request-id') as string } : {}),
      ...(idempotencyKey !== null ? { 'idempotency-key': idempotencyKey } : {}),
    },
    ...(rawBody ? { body: rawBody } : {}),
  });

  try {
    let upstream = await send(accessCookie);
    let rotated: TokenResult | null = null;
    if (upstream.status === 401 && refreshCookie) {
      const refreshResult = await rotateRefreshToken(refreshCookie);
      if (refreshResult.kind === 'success') {
        rotated = refreshResult.tokens;
        upstream = await send(rotated.accessToken);
      } else if (refreshResult.kind === 'unauthorized') {
        const response = problem(request, 401, 'UNAUTHORIZED', 'Unauthorized', 'Your admin session has expired. Sign in again.');
        clearAuthCookies(response);
        return response;
      } else if (refreshResult.kind === 'upstream-error') {
        return forwardResponse(refreshResult.response, await refreshResult.response.arrayBuffer());
      } else if (refreshResult.kind === 'invalid-response') {
        return problem(request, 502, 'INVALID_AUTH_RESPONSE', 'Bad Gateway', 'The authentication service returned an invalid response. Your session was kept.');
      } else {
        return problem(request, 503, 'API_UNAVAILABLE', 'Service Unavailable', 'The admin API did not respond while checking your session. Your session was kept. Try again shortly.');
      }
    }
    return forwardResponse(upstream, await upstream.arrayBuffer(), rotated);
  } catch {
    return problem(request, 503, 'API_UNAVAILABLE', 'Service Unavailable', 'The admin API did not respond. No network retry was made. Check the latest state before resending a change.');
  }
}

async function handle(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  if (isMutation(request.method) && !originAllowed(request)) {
    return problem(request, 403, 'CSRF_REJECTED', 'Forbidden', 'This request did not come from the admin site.');
  }
  const { path: segments } = await context.params;
  if (request.method === 'GET' && segments.length === 2 && segments[0] === 'health' && segments[1] === 'ready') {
    return readiness(request);
  }
  if (segments.length === 0 || segments[0] !== 'admin' || segments.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) {
    return problem(request, 404, 'NOT_FOUND', 'Not Found', 'The requested admin endpoint was not found.');
  }
  if (!apiOrigin()) return problem(request, 503, 'API_NOT_CONFIGURED', 'Service Unavailable', 'Set the server API base URL before using the admin catalog.');
  const path = segments.slice(1).join('/');

  if (path === 'auth/login' && request.method === 'POST') return login(request);
  if (path === 'auth/refresh' && request.method === 'POST') return refresh(request);
  if (path === 'auth/logout' && request.method === 'POST') return logout(request);
  return proxy(request, path);
}

export function GET(request: NextRequest, context: RouteContext) { return handle(request, context); }
export function POST(request: NextRequest, context: RouteContext) { return handle(request, context); }
export function PUT(request: NextRequest, context: RouteContext) { return handle(request, context); }
export function PATCH(request: NextRequest, context: RouteContext) { return handle(request, context); }
