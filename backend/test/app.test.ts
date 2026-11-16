import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type DatabaseHealthPort } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function testConfig() {
  return loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
}

async function createTestApp(database?: DatabaseHealthPort) {
  return buildApp({ config: testConfig(), ...(database ? { database } : {}) });
}

describe('foundation API', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('binds production deployments to all container interfaces without requiring HOST', () => {
    const config = loadConfig({ NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '8080' });

    expect(config.host).toBe('0.0.0.0');
    expect(config.port).toBe(8080);
    expect(config.cloudinary).toBeUndefined();
  });

  it('loads both Base64 CA configuration and the local path fallback', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://test-user@db.example.com/test?sslmode=require',
      DATABASE_SSL_CA_PATH: './certs/aiven-ca.pem',
      DATABASE_SSL_CA_BASE64: '  dGVzdA==  ',
    });

    expect(config.databaseSslCaPath).toBe('./certs/aiven-ca.pem');
    expect(config.databaseSslCaBase64).toBe('dGVzdA==');
  });

  it('loads an optional TLS-required queue database URL for the standalone worker', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      QUEUE_DATABASE_URL: 'postgres://queue-role@db.example.com/queue?sslmode=require',
    });

    expect(config.queueDatabaseUrl).toBe(
      'postgres://queue-role@db.example.com/queue?sslmode=require',
    );
  });

  it('serves liveness while PostgreSQL is not configured', async () => {
    const app = await createTestApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: { status: 'ok', service: 'pod-api' },
    });
    await app.close();
  });

  it('reports readiness only when the PostgreSQL port succeeds', async () => {
    const database: DatabaseHealthPort = {
      check: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const app = await createTestApp(database);
    const response = await app.inject({ method: 'GET', url: '/api/v1/health/ready' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: { status: 'ready', dependencies: { postgresql: 'available' } },
    });
    await app.close();
    expect(database.close).toHaveBeenCalledOnce();
  });

  it('keeps liveness healthy but returns safe Problem Details when PostgreSQL fails', async () => {
    const database: DatabaseHealthPort = {
      check: vi.fn().mockRejectedValue(new Error('sensitive connection detail')),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const app = await createTestApp(database);
    const response = await app.inject({ method: 'GET', url: '/api/v1/health/ready' });
    const body = response.json();

    expect(response.statusCode).toBe(503);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(body).toMatchObject({
      status: 503,
      code: 'DATABASE_UNAVAILABLE',
      title: 'Service Unavailable',
    });
    expect(JSON.stringify(body)).not.toContain('sensitive connection detail');
    await app.close();
  });

  it('validates query input and returns RFC 9457 style errors', async () => {
    const app = await createTestApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health?unexpected=true',
    });

    expect(response.statusCode).toBe(400);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({
      status: 400,
      code: 'INVALID_REQUEST',
    });
    await app.close();
  });

  it('formats unhandled failures as safe Problem Details', async () => {
    const app = await createTestApp();
    app.get('/test/error', async () => {
      throw new Error('private internal detail');
    });
    const response = await app.inject({ method: 'GET', url: '/test/error' });

    expect(response.statusCode).toBe(500);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
    });
    expect(response.body).not.toContain('private internal detail');
    await app.close();
  });

  it('allows only the configured development origins without credentials', async () => {
    const app = await createTestApp();
    const allowed = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin: 'http://localhost:3000' },
    });
    const disallowed = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin: 'https://outside.example' },
    });

    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBeUndefined();
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });

  it('publishes a generated OpenAPI document with health routes', async () => {
    const app = await createTestApp();
    const response = await app.inject({ method: 'GET', url: '/docs/json' });
    const document = response.json();

    expect(response.statusCode).toBe(200);
    expect(document.paths['/api/v1/health']).toBeDefined();
    expect(document.paths['/api/v1/health/ready']).toBeDefined();
    await app.close();
  });
});
