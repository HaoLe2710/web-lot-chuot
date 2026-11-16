import 'dotenv/config';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import pino, { type Logger } from 'pino';
import type { QueueJob, QueuePort } from '../core/contracts/queue.js';
import { createDatabaseClient } from '../core/database/client.js';
import { createPgBossQueue } from '../core/infrastructure/queue/pg-boss-adapter.js';
import type { AppConfig } from './config.js';
import { loadConfig } from './config.js';

export interface WorkerHandlerRegistration {
  name: string;
  handler: (job: QueueJob<Record<string, unknown>>) => Promise<void>;
}

export interface WorkerRuntime {
  queue: QueuePort;
  stop(): Promise<void>;
}

export interface WorkerRuntimeOptions {
  config?: AppConfig;
  logger?: Logger;
  registrations?: readonly WorkerHandlerRegistration[];
}

// These queues are reserved for their owning modules once real handlers exist.
// Keep this composition root empty until those use cases have been implemented.
export const plannedBusinessQueues = [
  'order.expire',
  'order.notify',
  'production.prepare',
  'production.notify',
] as const;

function createWorkerLogger(config: AppConfig): Logger {
  return pino({
    level: config.logLevel,
    redact: {
      paths: [
        '*.password',
        '*.databaseUrl',
        '*.queueDatabaseUrl',
        '*.connectionString',
        '*.ca',
        '*.DATABASE_URL',
        '*.QUEUE_DATABASE_URL',
        '*.DATABASE_SSL_CA_BASE64',
      ],
      remove: true,
    },
  });
}

function safeErrorType(error: unknown): string {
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

async function verifyProductionQueueRole(config: AppConfig): Promise<void> {
  if (!config.queueDatabaseUrl) {
    throw new Error('QUEUE_DATABASE_URL is required for a production worker.');
  }

  const database = createDatabaseClient({
    ...config,
    databaseUrl: config.queueDatabaseUrl,
    pgPoolMax: 1,
  });
  try {
    await database.check();
    const inspection = await database.inspect();
    if (!inspection.tlsEncrypted) {
      throw new Error('The worker database connection is not using verified TLS.');
    }
    if (!inspection.pgBossSchemaExists) {
      throw new Error('The pgboss schema must be provisioned before starting the worker.');
    }
    if (!inspection.pgBossSchemaUsage) {
      throw new Error('The worker database role needs USAGE on the pgboss schema.');
    }
    if (
      inspection.databaseRoleIsSuperuser ||
      inspection.databaseRoleCanCreateDatabase ||
      inspection.databaseRoleCanCreateRole
    ) {
      throw new Error('The production worker database role has elevated cluster privileges.');
    }
  } finally {
    await database.close();
  }
}

export async function startWorkerRuntime(options: WorkerRuntimeOptions = {}): Promise<WorkerRuntime> {
  const config = options.config ?? loadConfig();
  const logger = options.logger ?? createWorkerLogger(config);
  const registrations = options.registrations ?? [];

  if (config.nodeEnv === 'production') await verifyProductionQueueRole(config);

  const queue = createPgBossQueue(config, logger);
  try {
    await queue.start();
    for (const registration of registrations) {
      await queue.registerWorker(registration.name, registration.handler);
    }
  } catch (error) {
    await queue.stop().catch(() => undefined);
    throw error;
  }

  if (registrations.length === 0) {
    logger.warn(
      { plannedBusinessQueues },
      'Worker started without business handlers; no application jobs will be consumed.',
    );
  } else {
    logger.info({ handlerCount: registrations.length }, 'Worker started.');
  }

  let stopPromise: Promise<void> | undefined;
  return {
    queue,
    stop() {
      stopPromise ??= queue.stop().then(() => {
        logger.info('Worker stopped.');
      });
      return stopPromise;
    },
  };
}

async function runWorkerProcess(): Promise<void> {
  const config = loadConfig();
  const logger = createWorkerLogger(config);
  try {
    // Business modules will provide real registrations here when their handlers exist.
    const runtime = await startWorkerRuntime({ config, logger, registrations: [] });
    let shutdown: Promise<void> | undefined;
    const close = (signal: NodeJS.Signals): void => {
      logger.info({ signal }, 'Worker shutdown requested.');
      shutdown ??= runtime.stop().catch((error: unknown) => {
        logger.error({ errorType: safeErrorType(error) }, 'Worker shutdown failed.');
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
  } catch (error) {
    logger.error({ errorType: safeErrorType(error) }, 'Worker startup failed.');
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && pathToFileURL(resolve(invokedPath)).href === import.meta.url) {
  void runWorkerProcess();
}
