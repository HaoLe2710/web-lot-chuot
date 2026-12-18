// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from './route';

const fetchMock = vi.fn<typeof fetch>();
const receiptPath = ['admin', 'inventory', 'items', 'inv_test', 'receipts'];
const adjustmentPath = ['admin', 'inventory', 'items', 'inv_test', 'adjustments'];
const orderCancelPath = ['admin', 'orders', 'ord_test', 'cancel'];
const receiptBody = { quantity: 100, note: 'Initial receipt' };
const adjustmentBody = { quantityDelta: -5, reason: 'Cycle count' };
const cancellationBody = { reason: 'Customer requested cancellation' };
const idempotencyKey = '11111111-1111-4111-8111-111111111111';

function makeRequest(
  path: string[],
  body: unknown,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest(`https://admin.dev.example/api/v1/${path.join('/')}`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      origin: 'https://admin.dev.example',
      'sec-fetch-site': 'same-origin',
      cookie: 'pod_admin_access=cookie-access-token; pod_admin_refresh=raw-refresh-token',
      authorization: 'Bearer browser-controlled-token',
      'x-unapproved-header': 'must-not-forward',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function callPost(path: string[], body: unknown, headers: Record<string, string> = {}) {
  return POST(makeRequest(path, body, headers), { params: Promise.resolve({ path }) });
}

async function callGet(path: string[]) {
  const request = new NextRequest(`https://admin.dev.example/api/v1/${path.join('/')}`, {
    method: 'GET',
    headers: { accept: 'application/json', cookie: 'pod_admin_access=cookie-access-token' },
  });
  return GET(request, { params: Promise.resolve({ path }) });
}

function lastUpstreamCall() {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('Expected an upstream request.');
  const [input, init] = call;
  return { url: String(input), init, headers: new Headers(init?.headers) };
}

describe('Admin BFF idempotency header forwarding', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubEnv('API_BASE_URL', 'https://api.dev.example');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    { name: 'receipt', path: receiptPath, body: receiptBody },
    { name: 'adjustment', path: adjustmentPath, body: adjustmentBody },
  ])('forwards the original key, method, path and JSON body for an inventory $name', async ({ path, body }) => {
    const expected = { data: { accepted: true } };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(expected), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    }));

    const response = await callPost(path, body, { 'idempotency-key': idempotencyKey });
    const upstream = lastUpstreamCall();

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(expected);
    expect(upstream.url).toBe(`https://api.dev.example/api/v1/${path.join('/')}`);
    expect(upstream.init?.method).toBe('POST');
    expect(upstream.init?.body).toBe(JSON.stringify(body));
    expect(upstream.headers.get('idempotency-key')).toBe(idempotencyKey);
    expect(upstream.headers.get('authorization')).toBe('Bearer cookie-access-token');
    expect(upstream.headers.get('cookie')).toBeNull();
    expect(upstream.headers.get('x-unapproved-header')).toBeNull();
  });

  it('does not invent a key when the browser omits it and preserves the backend 400 response', async () => {
    const problem = { status: 400, code: 'INVALID_REQUEST', detail: 'The request does not match the endpoint schema.' };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(problem), {
      status: 400,
      headers: { 'content-type': 'application/problem+json' },
    }));

    const response = await callPost(receiptPath, receiptBody);
    const upstream = lastUpstreamCall();

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(problem);
    expect(upstream.headers.has('idempotency-key')).toBe(false);
  });

  it('forwards idempotency keys for order commands without forwarding browser authorization', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'ord_test', status: 'CANCELLED' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    const response = await callPost(orderCancelPath, cancellationBody, { 'idempotency-key': idempotencyKey });
    const upstream = lastUpstreamCall();

    expect(response.status).toBe(200);
    expect(upstream.url).toBe(`https://api.dev.example/api/v1/${orderCancelPath.join('/')}`);
    expect(upstream.headers.get('idempotency-key')).toBe(idempotencyKey);
    expect(upstream.headers.get('authorization')).toBe('Bearer cookie-access-token');
    expect(upstream.headers.get('cookie')).toBeNull();
  });

  it('keeps the header allowlist scoped to stock writes and order commands and preserves CSRF checks', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: {} }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    }));

    await callPost(['admin', 'inventory', 'items'], { code: 'MAT-TEST' }, { 'idempotency-key': idempotencyKey });
    expect(lastUpstreamCall().headers.has('idempotency-key')).toBe(false);

    await callPost(['admin', 'orders', 'ord_test'], {}, { 'idempotency-key': idempotencyKey });
    expect(lastUpstreamCall().headers.has('idempotency-key')).toBe(false);

    const rejected = makeRequest(receiptPath, receiptBody, {
      origin: 'https://attacker.example',
      'idempotency-key': idempotencyKey,
    });
    const response = await POST(rejected, { params: Promise.resolve({ path: receiptPath }) });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'CSRF_REJECTED' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('proxies the existing public Backend readiness endpoint without forwarding browser credentials', async () => {
    const health = { data: { status: 'ready', dependencies: { postgresql: 'available' } } };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(health), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));

    const response = await callGet(['health', 'ready']);
    const upstream = lastUpstreamCall();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(health);
    expect(upstream.url).toBe('https://api.dev.example/api/v1/health/ready');
    expect(upstream.init?.method).toBe('GET');
    expect(upstream.headers.get('authorization')).toBeNull();
    expect(upstream.headers.get('cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps the session cookies when refreshing times out', async () => {
    fetchMock.mockRejectedValueOnce(new Error('upstream timed out'));

    const response = await callPost(['admin', 'auth', 'refresh'], {});

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'API_UNAVAILABLE' });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clears session cookies only after the refresh endpoint explicitly rejects the token', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'content-type': 'application/problem+json' },
    }));

    const response = await callPost(['admin', 'auth', 'refresh'], {});

    expect(response.status).toBe(401);
    expect(response.cookies.getAll().map((cookie) => cookie.name)).toEqual(['pod_admin_access', 'pod_admin_refresh']);
    expect(response.cookies.getAll().every((cookie) => cookie.maxAge === 0)).toBe(true);
  });

  it('does not return an expired-session response when refresh times out after an initial 401', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'UNAUTHORIZED' }), { status: 401 }));
    fetchMock.mockRejectedValueOnce(new Error('upstream timed out'));

    const response = await callPost(['admin', 'catalog', 'products'], { name: 'Draft' });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'API_UNAVAILABLE' });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not automatically retry a mutation after an upstream network timeout', async () => {
    fetchMock.mockRejectedValueOnce(new Error('upstream timed out'));

    const response = await callPost(receiptPath, receiptBody, { 'idempotency-key': idempotencyKey });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'API_UNAVAILABLE' });
    expect(lastUpstreamCall().init?.body).toBe(JSON.stringify(receiptBody));
    expect(lastUpstreamCall().headers.get('idempotency-key')).toBe(idempotencyKey);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses the separately configured readiness timeout within the supported range', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    vi.stubEnv('ADMIN_BFF_READINESS_TIMEOUT_MS', '20000');
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { status: 'ready' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));

    await callGet(['health', 'ready']);

    expect(timeoutSpy).toHaveBeenCalledWith(20_000);
  });
});
