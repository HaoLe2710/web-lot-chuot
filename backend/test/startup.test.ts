import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runApiStartup } from '../src/main.js';
import {
  createStartupDiagnostic,
  type StartupDiagnostic,
} from '../src/startup-diagnostics.js';

const testCaCertificate = readFileSync(
  new URL('./fixtures/test-ca.fixture', import.meta.url),
  'utf8',
);

const testDatabaseUrl =
  'postgres://test-user:test-password@db.example.invalid/catalog?sslmode=require';

function baseEnvironment(port: number): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: String(port),
    LOG_LEVEL: 'silent',
    DATABASE_URL: testDatabaseUrl,
    DATABASE_SSL_CA_BASE64: Buffer.from(testCaCertificate).toString('base64'),
    AUTH_JWT_SECRET: 'startup-test-secret-with-at-least-thirty-two-bytes',
  };
}

async function findUnusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The test server did not receive a TCP port.');
  }
  const port = address.port;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

describe('API startup diagnostics', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports a missing AUTH_JWT_SECRET before initializing the database', async () => {
    const diagnostics: StartupDiagnostic[] = [];
    const environment = baseEnvironment(40000);
    delete environment.AUTH_JWT_SECRET;

    const app = await runApiStartup({
      env: environment,
      installSignalHandlers: false,
      diagnosticWriter: (diagnostic) => diagnostics.push(diagnostic),
    });

    expect(app).toBeUndefined();
    expect(diagnostics).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'api_startup_failed',
        stage: 'identity_configuration',
        errorName: 'AppConfigurationError',
        errorCode: 'AUTH_JWT_SECRET_REQUIRED',
      }),
    ]);
    expect(JSON.stringify(diagnostics)).not.toContain('test-password');
  });

  it('reports an invalid PostgreSQL CA bundle without logging its value or error message', async () => {
    const diagnostics: StartupDiagnostic[] = [];
    const environment = baseEnvironment(40000);
    environment.DATABASE_SSL_CA_BASE64 = Buffer.from('not a PEM certificate').toString('base64');

    const app = await runApiStartup({
      env: environment,
      installSignalHandlers: false,
      diagnosticWriter: (diagnostic) => diagnostics.push(diagnostic),
    });

    expect(app).toBeUndefined();
    expect(diagnostics).toEqual([
      expect.objectContaining({
        event: 'api_startup_failed',
        stage: 'database_configuration',
        errorName: 'DatabaseTlsConfigurationError',
        errorCode: 'DATABASE_CA_PEM_MISSING',
      }),
    ]);
    expect(JSON.stringify(diagnostics)).not.toContain('test-password');
    expect(JSON.stringify(diagnostics)).not.toContain('not a PEM certificate');
  });

  it('reports a database URL that does not require TLS as a configuration error', async () => {
    const diagnostics: StartupDiagnostic[] = [];
    const environment = baseEnvironment(40000);
    environment.DATABASE_URL = 'postgres://test-user:test-password@db.example.invalid/catalog';

    const app = await runApiStartup({
      env: environment,
      installSignalHandlers: false,
      diagnosticWriter: (diagnostic) => diagnostics.push(diagnostic),
    });

    expect(app).toBeUndefined();
    expect(diagnostics).toEqual([
      expect.objectContaining({
        event: 'api_startup_failed',
        stage: 'configuration',
        errorName: 'AppConfigurationError',
        errorCode: 'DATABASE_TLS_REQUIRED',
      }),
    ]);
    expect(JSON.stringify(diagnostics)).not.toContain('test-password');
  });

  it('replaces unallowlisted error names and codes without including message or stack', () => {
    const privateConnectionString =
      'postgres://test-user:test-password@db.example.invalid/catalog?sslmode=require';
    const error = Object.assign(new Error(privateConnectionString), {
      name: 'PrivateCertificateFailure',
      code: 'jwt-secret-bearing-custom-code',
    });

    const diagnostic = createStartupDiagnostic(
      'error',
      'api_startup_failed',
      'database_configuration',
      error,
    );

    expect(diagnostic).toMatchObject({
      errorName: 'UnknownError',
      errorCode: 'UNLISTED_OR_UNAVAILABLE',
    });
    expect(JSON.stringify(diagnostic)).not.toContain(privateConnectionString);
    expect(JSON.stringify(diagnostic)).not.toContain('jwt-secret-bearing-custom-code');
  });

  it('starts the configured API, initializes Fastify plugins, and serves liveness', async () => {
    const port = await findUnusedPort();
    const diagnostics: StartupDiagnostic[] = [];
    const app = await runApiStartup({
      env: baseEnvironment(port),
      installSignalHandlers: false,
      diagnosticWriter: (diagnostic) => diagnostics.push(diagnostic),
    });

    try {
      expect(app).toBeDefined();
      expect(app?.server.listening).toBe(true);
      const response = await app?.inject({ method: 'GET', url: '/api/v1/health' });
      expect(response?.statusCode).toBe(200);
      expect(response?.json()).toEqual({ data: { status: 'ok', service: 'pod-api' } });
      expect(diagnostics).toEqual([]);
    } finally {
      await app?.close();
    }
  });
});
