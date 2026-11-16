import { createHash } from 'node:crypto';
import { PgBoss } from 'pg-boss';
import pino, { type Logger } from 'pino';
import type { QueueJob, QueueMessage, QueuePort } from '../../contracts/queue.js';
import type { AppConfig } from '../../../src/config.js';
import { createDatabaseTlsSettings } from '../../database/tls.js';

type QueueLogger = Pick<Logger, 'error' | 'warn'>;

export const pgBossFoundationPolicy = {
  schema: 'pgboss',
  maxConnections: 1,
  workerConcurrency: 1,
  retryLimit: 5,
  retryDelaySeconds: 10,
  retryBackoff: true,
  retryDelayMaxSeconds: 300,
  expireInSeconds: 900,
} as const;

function stableJobId(name: string, idempotencyKey: string): string {
  const bytes = createHash('sha256').update(name).update(':').update(idempotencyKey).digest();
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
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

export function createPgBossQueue(
  config: Pick<
    AppConfig,
    'databaseUrl' | 'queueDatabaseUrl' | 'databaseSslCaPath' | 'databaseSslCaBase64'
  >,
  logger: QueueLogger = pino({
    level: 'info',
    redact: {
      paths: ['*.password', '*.databaseUrl', '*.queueDatabaseUrl', '*.connectionString', '*.ca'],
      remove: true,
    },
  }),
): QueuePort {
  const databaseUrl = config.queueDatabaseUrl ?? config.databaseUrl;
  if (!databaseUrl) throw new Error('QUEUE_DATABASE_URL or DATABASE_URL is required for pg-boss.');
  const tls = createDatabaseTlsSettings(
    databaseUrl,
    config.databaseSslCaPath,
    config.databaseSslCaBase64,
  );
  const boss = new PgBoss({
    connectionString: tls.connectionString,
    ssl: tls.ssl,
    schema: pgBossFoundationPolicy.schema,
    max: pgBossFoundationPolicy.maxConnections,
    connectionTimeoutMillis: 5_000,
    // pg-boss schema upgrades are an explicit operator task, never an application startup side effect.
    migrate: false,
  });
  let started = false;
  let startPromise: Promise<void> | undefined;
  let stopPromise: Promise<void> | undefined;
  const queueCreations = new Map<string, Promise<void>>();

  boss.on('error', (error: unknown) => {
    logger.error({ errorType: safeErrorType(error) }, 'pg-boss reported an error.');
  });
  boss.on('warning', () => {
    logger.warn({}, 'pg-boss reported a warning.');
  });

  async function ensureQueue(name: string): Promise<void> {
    if (!started) throw new Error('The persistent queue must be started before ensuring a queue.');
    const existingCreation = queueCreations.get(name);
    if (existingCreation) return existingCreation;

    const creation = (async () => {
      const existingQueue = await boss.getQueue(name);
      if (existingQueue) return;
      await boss.createQueue(name, {
        retryLimit: pgBossFoundationPolicy.retryLimit,
        retryDelay: pgBossFoundationPolicy.retryDelaySeconds,
        retryBackoff: pgBossFoundationPolicy.retryBackoff,
        retryDelayMax: pgBossFoundationPolicy.retryDelayMaxSeconds,
        expireInSeconds: pgBossFoundationPolicy.expireInSeconds,
      });
    })();
    queueCreations.set(name, creation);
    try {
      await creation;
    } finally {
      if (queueCreations.get(name) === creation) queueCreations.delete(name);
    }
  }

  return {
    async start() {
      if (started) return;
      startPromise ??= boss.start().then(() => {
        started = true;
      });
      await startPromise;
    },
    ensureQueue,
    async publish<TPayload extends Record<string, unknown>>(
      message: QueueMessage<TPayload>,
    ): Promise<string | null> {
      if (!started) throw new Error('The persistent queue must be started before publishing.');
      await ensureQueue(message.name);
      return boss.send(message.name, message.payload, {
        id: stableJobId(message.name, message.idempotencyKey),
        retryLimit: pgBossFoundationPolicy.retryLimit,
        retryDelay: pgBossFoundationPolicy.retryDelaySeconds,
        retryBackoff: pgBossFoundationPolicy.retryBackoff,
        retryDelayMax: pgBossFoundationPolicy.retryDelayMaxSeconds,
        expireInSeconds: pgBossFoundationPolicy.expireInSeconds,
      });
    },
    async registerWorker<TPayload extends Record<string, unknown>>(
      name: string,
      handler: (job: QueueJob<TPayload>) => Promise<void>,
    ): Promise<string> {
      if (!started) throw new Error('The persistent queue must be started before registering workers.');
      await ensureQueue(name);
      return boss.work<TPayload>(
        name,
        {
          localConcurrency: pgBossFoundationPolicy.workerConcurrency,
          batchSize: 1,
        },
        async (jobs) => {
          for (const job of jobs) {
            try {
              await handler({
                id: job.id,
                name: job.name,
                payload: job.data,
                retryCount: job.retryCount,
              });
            } catch (error) {
              logger.error(
                {
                  errorType: safeErrorType(error),
                  jobId: job.id,
                  jobName: job.name,
                  retryCount: job.retryCount,
                },
                'Persistent queue job failed; pg-boss will apply its retry policy.',
              );
              throw error;
            }
          }
        },
      );
    },
    async stop() {
      if (!started) {
        await startPromise?.catch(() => undefined);
      }
      if (!started) return;
      stopPromise ??= boss.stop().then(() => {
        started = false;
        startPromise = undefined;
        stopPromise = undefined;
      });
      await stopPromise;
    },
  };
}
