import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import { DatabaseTlsConfigurationError } from '../core/database/tls.js';
import { loadConfig } from '../src/config.js';

type DatabaseObject = {
  schema_name: string;
  object_name: string;
  object_type: string;
};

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

async function inspectDatabase(): Promise<void> {
  let database: ReturnType<typeof createDatabaseClient> | undefined;
  try {
    const config = loadConfig();
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not configured.');
    database = createDatabaseClient(config);

    const [identityResult, schemaResult, objectResult, extensionResult, journalResult] =
      await Promise.all([
        database.pool.query<{
          database_name: string;
          current_schema: string | null;
          server_version: string;
        }>(
          'SELECT current_database() AS database_name, current_schema() AS current_schema, ' +
            "current_setting('server_version') AS server_version",
        ),
        database.pool.query<{ schema_name: string }>(
          "SELECT nspname AS schema_name FROM pg_namespace " +
          "WHERE nspname <> 'information_schema' AND left(nspname, 3) <> 'pg_' " +
            'ORDER BY nspname',
        ),
        database.pool.query<DatabaseObject>(
          'SELECT n.nspname AS schema_name, c.relname AS object_name, ' +
            "CASE c.relkind WHEN 'r' THEN 'table' WHEN 'p' THEN 'partitioned_table' " +
            "WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized_view' " +
            "WHEN 'S' THEN 'sequence' WHEN 'f' THEN 'foreign_table' END AS object_type " +
            'FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace ' +
            "WHERE n.nspname <> 'information_schema' AND left(n.nspname, 3) <> 'pg_' " +
            "AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f') " +
            'ORDER BY n.nspname, c.relname',
        ),
        database.pool.query<{ extension_name: string; schema_name: string }>(
          'SELECT e.extname AS extension_name, n.nspname AS schema_name ' +
            'FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ' +
            'ORDER BY e.extname',
        ),
        database.pool.query<{ migration_table: string | null }>(
          "SELECT to_regclass('drizzle.__drizzle_migrations')::text AS migration_table",
        ),
      ]);

    const activityResult = await database.pool.query<{
      pid: number;
      state: string | null;
      wait_event_type: string | null;
      wait_event: string | null;
      query_start: string | null;
    }>(
      'SELECT pid, state, wait_event_type, wait_event, query_start::text AS query_start ' +
        'FROM pg_stat_activity WHERE datname = current_database() ' +
        'AND pid <> pg_backend_pid() AND backend_type = \'client backend\' ORDER BY pid',
    );

    const identity = identityResult.rows[0];
    if (!identity) throw new Error('PostgreSQL returned no database identity.');

    let migrationHistory: Array<{ id: number; hash: string; created_at: string | number | null }> =
      [];
    if (journalResult.rows[0]?.migration_table) {
      const historyResult = await database.pool.query<{
        id: number;
        hash: string;
        created_at: string | number | null;
      }>(
        'SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id',
      );
      migrationHistory = historyResult.rows;
    }

    const result = {
      inspectedReadOnly: true,
      database: identity.database_name,
      currentSchema: identity.current_schema,
      serverVersion: identity.server_version,
      schemas: schemaResult.rows.map((row) => row.schema_name),
      objects: objectResult.rows,
      extensions: extensionResult.rows,
      drizzleMigrationTable: journalResult.rows[0]?.migration_table ?? null,
      migrationHistory,
      activeSessions: activityResult.rows,
    };
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } finally {
    await database?.close();
  }
}

void inspectDatabase().catch((error: unknown) => {
  process.stderr.write('Read-only database inspection failed (' + safeErrorLabel(error) + ').\n');
  process.exitCode = 1;
});
