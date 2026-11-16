import 'dotenv/config';
import type { FastifyInstance } from 'fastify';
import { createDatabaseClient, type DatabaseClient } from '../core/database/client.js';
import { DatabaseTlsConfigurationError } from '../core/database/tls.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function safeErrorLabel(error: unknown): string {
  if (error instanceof DatabaseTlsConfigurationError) return error.message;
  if (typeof error !== 'object' || error === null) return 'UnknownError';

  const details = error as { name?: unknown; code?: unknown; cause?: unknown };
  const name =
    typeof details.name === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(details.name)
      ? details.name
      : 'Error';
  const cause =
    typeof details.cause === 'object' && details.cause !== null
      ? (details.cause as { code?: unknown })
      : undefined;
  const code = [details.code, cause?.code].find(
    (value): value is string => typeof value === 'string' && /^[A-Z0-9_]+$/.test(value),
  );
  return [name, code].filter(Boolean).join(':');
}

async function checkAppDatabase(): Promise<void> {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is not configured.');
  const database: DatabaseClient = createDatabaseClient(config);
  let app: FastifyInstance | undefined;

  try {
    app = await buildApp({
      config: { ...config, host: '127.0.0.1', port: 0, logLevel: 'silent' },
      database,
    });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });

    const healthResponse = await fetch(`${address}/api/v1/health`);
    const healthBody = (await healthResponse.json()) as {
      data?: { status?: string; service?: string };
    };
    if (
      healthResponse.status !== 200 ||
      healthBody.data?.status !== 'ok' ||
      healthBody.data.service !== 'pod-api'
    ) {
      throw new Error('The live API liveness endpoint did not return 200.');
    }

    const readinessResponse = await fetch(`${address}/api/v1/health/ready`);
    const readinessBody = (await readinessResponse.json()) as {
      data?: { status?: string; dependencies?: { postgresql?: string } };
    };
    if (
      readinessResponse.status !== 200 ||
      readinessBody.data?.status !== 'ready' ||
      readinessBody.data.dependencies?.postgresql !== 'available'
    ) {
      throw new Error('The live API readiness endpoint did not return PostgreSQL-ready 200.');
    }

    const openApiResponse = await fetch(`${address}/docs/json`);
    const openApi = (await openApiResponse.json()) as {
      openapi?: string;
      paths?: Record<string, unknown>;
    };
    if (
      openApiResponse.status !== 200 ||
      !openApi.openapi ||
      !openApi.paths?.['/api/v1/health'] ||
      !openApi.paths['/api/v1/health/ready']
    ) {
      throw new Error('The live Swagger/OpenAPI document is incomplete.');
    }

    const swaggerUiResponse = await fetch(`${address}/docs`);
    if (swaggerUiResponse.status < 200 || swaggerUiResponse.status >= 400) {
      throw new Error('The live Swagger UI route returned an error.');
    }

    const poolBeforeClose = {
      total: database.pool.totalCount,
      idle: database.pool.idleCount,
      waiting: database.pool.waitingCount,
      maximum: config.pgPoolMax,
    };
    if (poolBeforeClose.total > config.pgPoolMax || poolBeforeClose.waiting !== 0) {
      throw new Error('The database pool exceeded its configured connection budget.');
    }

    await app.close();
    app = undefined;
    if (database.pool.totalCount !== 0 || database.pool.waitingCount !== 0) {
      throw new Error('The API graceful shutdown did not close the database pool.');
    }

    process.stdout.write(
      JSON.stringify(
        {
          apiLivenessStatus: healthResponse.status,
          apiReadinessStatus: readinessResponse.status,
          readinessDependency: readinessBody.data.dependencies.postgresql,
          openApiStatus: openApiResponse.status,
          openApiVersion: openApi.openapi,
          swaggerUiStatus: swaggerUiResponse.status,
          databasePoolBeforeClose: poolBeforeClose,
          databasePoolAfterClose: database.pool.totalCount,
          gracefulShutdown: true,
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    if (app) await app.close().catch(() => undefined);
    await database.close().catch(() => undefined);
  }
}

void checkAppDatabase().catch((error: unknown) => {
  process.stderr.write('Live API/database verification failed (' + safeErrorLabel(error) + ').\n');
  process.exitCode = 1;
});
