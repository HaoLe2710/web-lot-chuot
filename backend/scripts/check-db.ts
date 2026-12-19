import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import {
  DatabaseTlsConfigurationError,
} from '../core/database/tls.js';
import { loadConfig } from '../src/config.js';

function safeErrorLabel(error: unknown): string {
  if (error instanceof DatabaseTlsConfigurationError) return error.message;
  if (typeof error !== 'object' || error === null) return 'UnknownError';

  const details = error as { name?: unknown; code?: unknown; cause?: unknown };
  const name =
    typeof details.name === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(details.name)
      ? details.name
      : 'Error';
  const directCode =
    typeof details.code === 'string' && /^[A-Z0-9_]+$/.test(details.code)
      ? details.code
      : undefined;
  const cause =
    typeof details.cause === 'object' && details.cause !== null
      ? (details.cause as { code?: unknown })
      : undefined;
  const causeCode =
    typeof cause?.code === 'string' && /^[A-Z0-9_]+$/.test(cause.code)
      ? cause.code
      : undefined;

  return [name, directCode ?? causeCode].filter(Boolean).join(':');
}

async function checkDatabase(): Promise<void> {
  let database: ReturnType<typeof createDatabaseClient> | undefined;
  try {
    const config = loadConfig();
    if (!config.databaseUrl) {
      throw new Error('DATABASE_URL is not configured.');
    }

    database = createDatabaseClient(config);
    await database.check();
    const inspection = await database.inspect();
    if (!inspection.tlsEncrypted) {
      throw new Error('The PostgreSQL connection did not report TLS encryption.');
    }

    const parsedVersion = inspection.serverVersion.match(/^(\d+)(?:\.(\d+))?/);
    const version = parsedVersion ? parsedVersion[0] : 'available';
    process.stdout.write('Database check passed: SELECT 1 succeeded.\n');
    process.stdout.write('PostgreSQL version: ' + version + '.\n');
    process.stdout.write(
      'Backend-to-database-endpoint TLS is encrypted, and strict CA and hostname verification succeeded.\n',
    );
    process.stdout.write(
      'PostgreSQL reported server-side session TLS as ' +
        (inspection.serverSideTlsEncrypted ? 'encrypted' : 'unencrypted') +
        '. A pooler may terminate the backend TLS session before PostgreSQL.\n',
    );
    process.stdout.write(
      'pg-boss schema pgboss: ' +
        (inspection.pgBossSchemaExists ? 'already exists' : 'not created') +
        '.\n',
    );
    process.stdout.write(
      'pg-boss initialization permission: ' +
        (inspection.pgBossCanInitialize ? 'available' : 'not available') +
        '. No pg-boss startup or schema changes were performed.\n',
    );
    process.stdout.write(
      'Database role elevation: ' +
        (inspection.databaseRoleIsSuperuser ? 'superuser' : 'not superuser') +
        '; CREATE DATABASE=' +
        inspection.databaseRoleCanCreateDatabase +
        '; CREATE ROLE=' +
        inspection.databaseRoleCanCreateRole +
        '.\n',
    );
  } finally {
    await database?.close();
  }
}

void checkDatabase().catch((error: unknown) => {
  process.stderr.write(
    'Database check failed (' +
      safeErrorLabel(error) +
      '). Check network access, TLS mode, and the configured PostgreSQL CA path.\n',
  );
  process.exitCode = 1;
});
