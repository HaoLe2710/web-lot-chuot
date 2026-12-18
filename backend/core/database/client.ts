import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import type { Duplex } from 'node:stream';
import type { TLSSocket } from 'node:tls';
import type { AppConfig } from '../../src/config.js';
import { createDatabaseTlsSettings } from './tls.js';
import * as schema from './schema/index.js';

export interface DatabaseInspection {
  serverVersion: string;
  /** The backend-to-endpoint TLS socket is encrypted and certificate-authorized. */
  tlsEncrypted: boolean;
  /** PostgreSQL's view of its connection, which may describe the pooler's upstream leg. */
  serverSideTlsEncrypted: boolean;
  pgBossSchemaExists: boolean;
  pgBossSchemaUsage: boolean;
  pgBossCanInitialize: boolean;
  databaseRoleIsSuperuser: boolean;
  databaseRoleCanCreateDatabase: boolean;
  databaseRoleCanCreateRole: boolean;
}

export function isVerifiedDatabaseTlsStream(stream: Duplex): boolean {
  const tlsSocket = stream as TLSSocket;
  return tlsSocket.encrypted === true && tlsSocket.authorized === true;
}

export interface DatabaseClient {
  db: ReturnType<typeof drizzle>;
  pool: Pool;
  check: () => Promise<void>;
  inspect: () => Promise<DatabaseInspection>;
  close: () => Promise<void>;
}

function connectionSettings(config: AppConfig): Pick<PoolConfig, 'connectionString' | 'ssl'> {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required for a PostgreSQL connection.');
  }

  const tls = createDatabaseTlsSettings(
    config.databaseUrl,
    config.databaseSslCaPath,
    config.databaseSslCaBase64,
  );

  return {
    connectionString: tls.connectionString,
    ssl: tls.ssl,
  };
}

export function createDatabaseClient(config: AppConfig): DatabaseClient {
  const pool = new Pool({
    ...connectionSettings(config),
    max: config.pgPoolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    query_timeout: 7_000,
    statement_timeout: 5_000,
    keepAlive: true,
  });
  let closePromise: Promise<void> | undefined;

  return {
    db: drizzle(pool, { schema }),
    pool,
    async check() {
      const result = await pool.query<{ value: number }>('SELECT 1 AS value');
      if (result.rows[0]?.value !== 1) {
        throw new Error('PostgreSQL returned an unexpected connectivity result.');
      }
    },
    async inspect() {
      const metadataQuery =
        "SELECT current_setting('server_version') AS server_version, " +
        'COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) ' +
        'AS server_side_tls_encrypted, ' +
        "has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_schema, " +
        "EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'pgboss') AS pgboss_schema_exists, " +
        "COALESCE((SELECT has_schema_privilege(current_user, oid, 'USAGE') " +
        "AND has_schema_privilege(current_user, oid, 'CREATE') FROM pg_namespace " +
        "WHERE nspname = 'pgboss'), false) AS pgboss_schema_writable, " +
        "COALESCE((SELECT has_schema_privilege(current_user, oid, 'USAGE') " +
        "FROM pg_namespace WHERE nspname = 'pgboss'), false) AS pgboss_schema_usage, " +
        'COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) ' +
        'AS role_is_superuser, ' +
        'COALESCE((SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user), false) ' +
        'AS role_can_create_database, ' +
        'COALESCE((SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user), false) ' +
        'AS role_can_create_role';
      const client = await pool.connect();
      try {
        const result = await client.query<{
          server_version: string;
          server_side_tls_encrypted: boolean;
          can_create_schema: boolean;
          pgboss_schema_exists: boolean;
          pgboss_schema_writable: boolean;
          pgboss_schema_usage: boolean;
          role_is_superuser: boolean;
          role_can_create_database: boolean;
          role_can_create_role: boolean;
        }>(metadataQuery);
        const row = result.rows[0];
        if (!row) throw new Error('PostgreSQL returned no connection metadata.');

        return {
          serverVersion: row.server_version,
          tlsEncrypted: isVerifiedDatabaseTlsStream(client.connection.stream),
          serverSideTlsEncrypted: row.server_side_tls_encrypted,
          pgBossSchemaExists: row.pgboss_schema_exists,
          pgBossSchemaUsage: row.pgboss_schema_usage,
          pgBossCanInitialize: row.pgboss_schema_exists
            ? row.pgboss_schema_writable
            : row.can_create_schema,
          databaseRoleIsSuperuser: row.role_is_superuser,
          databaseRoleCanCreateDatabase: row.role_can_create_database,
          databaseRoleCanCreateRole: row.role_can_create_role,
        };
      } finally {
        client.release();
      }
    },
    close() {
      closePromise ??= pool.end();
      return closePromise;
    },
  };
}
