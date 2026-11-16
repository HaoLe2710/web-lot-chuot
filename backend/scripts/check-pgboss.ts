import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { PgBoss } from 'pg-boss';
import { createDatabaseClient } from '../core/database/client.js';
import { createDatabaseTlsSettings } from '../core/database/tls.js';
import { loadConfig } from '../src/config.js';
import { startWorkerRuntime } from '../src/worker.js';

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

async function waitForCompletion(
  inspector: PgBoss,
  queueName: string,
  jobId: string,
  timeoutMs: number,
): Promise<{ state: string; retryCount: number } | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const jobs = await inspector.findJobs<{ testRun: string }>(queueName, { id: jobId });
    const job = jobs[0];
    if (job?.state === 'completed') return { state: job.state, retryCount: job.retryCount };
    if (job?.state === 'failed' || job?.state === 'cancelled') {
      return { state: job.state, retryCount: job.retryCount };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return undefined;
}

let stage = 'preflight';

async function runPgBossCheck(): Promise<void> {
  const config = loadConfig();
  const databaseUrl = config.queueDatabaseUrl ?? config.databaseUrl;
  if (!databaseUrl) throw new Error('DATABASE_URL or QUEUE_DATABASE_URL is not configured.');

  // This script is an explicitly scoped dev smoke check. Never use the business integration suite here.
  const testConfig = { ...config, nodeEnv: 'test' as const, databaseUrl, pgPoolMax: 1 };
  const tls = createDatabaseTlsSettings(
    databaseUrl,
    config.databaseSslCaPath,
    config.databaseSslCaBase64,
  );
  const database = createDatabaseClient(testConfig);
  let inspector: PgBoss | undefined;
  let inspectorStarted = false;
  let worker: Awaited<ReturnType<typeof startWorkerRuntime>> | undefined;
  let workerStarted = false;
  let jobId: string | null = null;
  let queueName: string | undefined;
  const workerAttempts: number[] = [];
  const workerLogRecords: string[] = [];
  let resolveRetry: (() => void) | undefined;
  let rejectRetry: ((error: Error) => void) | undefined;
  let retryTimeout: NodeJS.Timeout | undefined;
  let testObjectsCleaned = false;
  const retryObserved = new Promise<void>((resolve, reject) => {
    resolveRetry = resolve;
    rejectRetry = reject;
  });
  void retryObserved.catch(() => undefined);

  try {
    await database.check();
    const before = await database.inspect();
    if (!before.tlsEncrypted) throw new Error('Database TLS was not encrypted.');
    if (!before.pgBossSchemaExists || !before.pgBossSchemaUsage) {
      throw new Error('The configured role cannot access the existing pgboss schema.');
    }
    await database.close();

    inspector = new PgBoss({
      connectionString: tls.connectionString,
      ssl: tls.ssl,
      schema: 'pgboss',
      max: 1,
      connectionTimeoutMillis: 5_000,
      migrate: false,
    });
    stage = 'start-inspector';
    await inspector.start();
    inspectorStarted = true;

    const testRun = randomUUID().replaceAll('-', '');
    queueName = `foundation_smoke_${testRun}`;
    stage = 'start-worker';
    const testLogger = pino(
      { level: 'error' },
      { write: (line: string) => workerLogRecords.push(line) },
    );
    worker = await startWorkerRuntime({
      config: testConfig,
      logger: testLogger,
      registrations: [
        {
          name: queueName,
          handler: async (job) => {
            workerAttempts.push(job.retryCount);
            if (job.payload.retryOnce === true && job.retryCount === 0) {
              throw new Error('Intentional first-attempt failure for the pg-boss smoke check.');
            }
            if (job.payload.testRun !== testRun) {
              throw new Error('pg-boss delivered an unexpected test payload.');
            }
            resolveRetry?.();
          },
        },
      ],
    });
    workerStarted = true;

    stage = 'enqueue';
    jobId = await worker.queue.publish({
      name: queueName,
      payload: { testRun, retryOnce: true },
      idempotencyKey: `foundation-smoke-${testRun}`,
    });
    if (!jobId) throw new Error('pg-boss did not return an id for the test job.');
    const duplicateId = await worker.queue.publish({
      name: queueName,
      payload: { testRun, retryOnce: true },
      idempotencyKey: `foundation-smoke-${testRun}`,
    });
    if (duplicateId !== null && duplicateId !== jobId) {
      throw new Error('The idempotency key returned an unexpected second job id.');
    }

    stage = 'retry';
    await Promise.race([
      retryObserved,
      new Promise<never>((_, reject) =>
        (retryTimeout = setTimeout(
          () => reject(new Error('Timed out waiting for the pg-boss retry attempt.')),
          90_000,
        )),
      ),
    ]);
    const completed = await waitForCompletion(inspector, queueName, jobId, 15_000);
    if (!completed || completed.state !== 'completed' || completed.retryCount < 1) {
      throw new Error('The pg-boss test job did not complete after a verified retry.');
    }
    if (!workerAttempts.includes(0) || !workerAttempts.some((attempt) => attempt >= 1)) {
      throw new Error('The pg-boss worker did not observe both initial and retry attempts.');
    }
    if (!workerLogRecords.some((line) => line.includes('Persistent queue job failed'))) {
      throw new Error('The worker did not emit a safe failure log for the intentional retry.');
    }

    stage = 'shutdown';
    await worker.stop();
    workerStarted = false;

    stage = 'cleanup';
    await inspector.deleteJob(queueName, jobId);
    await inspector.deleteQueue(queueName);

    const verificationClient = createDatabaseClient(testConfig);
    let after: Awaited<ReturnType<typeof verificationClient.inspect>>;
    let pgBossTableCount = 0;
    let remainingQueueCount = 0;
    let remainingJobCount = 0;
    try {
      after = await verificationClient.inspect();
      const tables = await verificationClient.pool.query<{ table_count: string }>(
        "SELECT count(*) AS table_count FROM information_schema.tables WHERE table_schema = 'pgboss' AND table_type = 'BASE TABLE'",
      );
      pgBossTableCount = Number(tables.rows[0]?.table_count ?? 0);
      const leftovers = await verificationClient.pool.query<{
        queue_count: string;
        job_count: string;
      }>(
        'SELECT (SELECT count(*) FROM pgboss.queue WHERE name = $1) AS queue_count, ' +
          'count(*) AS job_count FROM pgboss.job WHERE name = $1 AND id = $2::uuid',
        [queueName, jobId],
      );
      remainingQueueCount = Number(leftovers.rows[0]?.queue_count ?? 0);
      remainingJobCount = Number(leftovers.rows[0]?.job_count ?? 0);
    } finally {
      await verificationClient.close();
    }
    if (!after.pgBossSchemaExists || !after.pgBossSchemaUsage) {
      throw new Error('The existing pgboss schema is no longer accessible.');
    }
    if (pgBossTableCount === 0) throw new Error('No pre-existing pg-boss internal tables were found.');
    if (remainingQueueCount !== 0 || remainingJobCount !== 0) {
      throw new Error('The uniquely named pg-boss smoke queue or job remains after cleanup.');
    }
    testObjectsCleaned = true;
    stage = 'complete';

    process.stdout.write(
      JSON.stringify(
        {
          tlsVerified: true,
          pgBossSchema: 'pgboss',
          pgBossSchemaUsage: after.pgBossSchemaUsage,
          pgBossInternalTables: pgBossTableCount,
          workerJobState: completed.state,
          workerAttempts,
          retryFailureLoggedSafely: true,
          idempotentDuplicateAccepted: duplicateId === null || duplicateId === jobId,
          workerShutdownCompleted: !workerStarted,
          testQueueAndJobCleaned: remainingQueueCount === 0 && remainingJobCount === 0,
          roleIsSuperuser: after.databaseRoleIsSuperuser,
          roleCanCreateDatabase: after.databaseRoleCanCreateDatabase,
          roleCanCreateRole: after.databaseRoleCanCreateRole,
          applicationPoolMax: 1,
          pgBossPoolMaxEach: 1,
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    await worker?.stop().catch(() => undefined);
    if (!testObjectsCleaned && inspectorStarted && inspector && queueName) {
      if (jobId) await inspector.deleteJob(queueName, jobId).catch(() => undefined);
      await inspector.deleteQueue(queueName).catch(() => undefined);
    }
    if (inspectorStarted) await inspector?.stop().catch(() => undefined);
    if (workerStarted) await worker?.stop().catch(() => undefined);
    await database.close().catch(() => undefined);
    if (retryTimeout) clearTimeout(retryTimeout);
    rejectRetry?.(new Error('pg-boss smoke check finished before the retry was observed.'));
  }
}

void runPgBossCheck().catch((error: unknown) => {
  process.stderr.write(
    'pg-boss smoke check failed during ' + stage + ' (' + safeErrorType(error) + ').\n',
  );
  process.exitCode = 1;
});
