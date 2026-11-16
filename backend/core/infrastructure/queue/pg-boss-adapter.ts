import { createHash } from 'node:crypto';
import { PgBoss } from 'pg-boss';
import type { QueueJob, QueueMessage, QueuePort } from '../../contracts/queue.js';
import type { AppConfig } from '../../../src/config.js';
import { createDatabaseTlsSettings } from '../../database/tls.js';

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

export function createPgBossQueue(
  config: Pick<AppConfig, 'databaseUrl' | 'databaseSslCaPath' | 'databaseSslCaBase64'>,
): QueuePort {
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required for pg-boss.');
  const tls = createDatabaseTlsSettings(
    config.databaseUrl,
    config.databaseSslCaPath,
    config.databaseSslCaBase64,
  );
  const boss = new PgBoss({
    connectionString: tls.connectionString,
    ssl: tls.ssl,
    schema: pgBossFoundationPolicy.schema,
    max: pgBossFoundationPolicy.maxConnections,
    connectionTimeoutMillis: 5_000,
  });
  let started = false;
  let startPromise: Promise<void> | undefined;
  let stopPromise: Promise<void> | undefined;

  return {
    async start() {
      if (started) return;
      startPromise ??= boss.start().then(() => {
        started = true;
      });
      await startPromise;
    },
    async publish<TPayload extends Record<string, unknown>>(
      message: QueueMessage<TPayload>,
    ): Promise<string | null> {
      if (!started) throw new Error('The persistent queue must be started before publishing.');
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
      return boss.work<TPayload>(
        name,
        {
          localConcurrency: pgBossFoundationPolicy.workerConcurrency,
          batchSize: 1,
        },
        async (jobs) => {
          for (const job of jobs) {
            await handler({
              id: job.id,
              name: job.name,
              payload: job.data,
              retryCount: job.retryCount,
            });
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
