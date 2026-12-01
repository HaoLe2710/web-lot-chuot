// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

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
});
