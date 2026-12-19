import 'dotenv/config';
import argon2 from 'argon2';
import { Pool, type PoolClient } from 'pg';
import { createDatabaseTlsSettings } from '../core/database/tls.js';
import { isVerifiedDatabaseTlsStream } from '../core/database/client.js';

const TARGET_PROJECT_REF = 'onthsnzokuzripifahpx';
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

interface AdminAccount {
  id: string;
  status: string;
  has_admin_role: boolean;
  catalog_permission_count: number;
  credential_count: number;
  unrevoked_refresh_token_count: number;
}

function fail(code: string): never {
  throw new Error(`ADMIN_RECOVERY_${code}`);
}

function parseArguments(): { apply: boolean; projectConfirmed: boolean } {
  const args = process.argv.slice(2).filter((argument) => argument !== '--');
  const apply = args.includes('--apply');
  const confirmProject = args.find((argument) => argument.startsWith('--confirm-project='))?.slice('--confirm-project='.length);
  const unexpected = args.filter((argument) => argument !== '--apply' && !argument.startsWith('--confirm-project='));
  if (unexpected.length > 0 || (!apply && args.length > 0)) fail('INVALID_ARGUMENTS');
  if (apply && confirmProject !== TARGET_PROJECT_REF) fail('PROJECT_CONFIRMATION_REQUIRED');
  return { apply, projectConfirmed: confirmProject === TARGET_PROJECT_REF };
}

function configuredTarget(): { email: string; uri: string } {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const uri = process.env.SUPABASE_URI?.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('ADMIN_EMAIL_MISSING_OR_INVALID');
  if (!uri) fail('SUPABASE_OPERATOR_URI_MISSING');
  return { email, uri };
}

function validateTargetUri(rawUri: string): URL {
  let uri: URL;
  try {
    uri = new URL(rawUri);
  } catch {
    fail('OPERATOR_URI_INVALID');
  }

  const username = decodeURIComponent(uri.username);
  const exactSessionPoolerTarget =
    uri.hostname.endsWith('.pooler.supabase.com') && username === `postgres.${TARGET_PROJECT_REF}`;
  const exactDirectTarget =
    uri.hostname === `db.${TARGET_PROJECT_REF}.supabase.co` && username === 'postgres';
  if (
    (!exactSessionPoolerTarget && !exactDirectTarget) ||
    uri.pathname !== '/postgres' ||
    uri.port !== '5432'
  ) {
    fail('TARGET_MISMATCH');
  }
  return uri;
}

function makePool(uri: URL): Pool {
  const databaseUrl = uri.toString();
  const tls = createDatabaseTlsSettings(
    databaseUrl,
    process.env.DATABASE_SSL_CA_PATH || process.env.SUPABASE_SSL_CA_PATH,
    process.env.DATABASE_SSL_CA_BASE64,
  );
  if (!tls.ssl.rejectUnauthorized || tls.ssl.servername !== uri.hostname || !tls.ssl.ca) {
    fail('STRICT_TLS_REQUIRED');
  }
  return new Pool({
    connectionString: tls.connectionString,
    ssl: tls.ssl,
    max: 1,
    connectionTimeoutMillis: 5_000,
    query_timeout: 8_000,
    statement_timeout: 8_000,
    keepAlive: true,
  });
}

async function readAdminAccount(client: PoolClient, email: string): Promise<AdminAccount> {
  const result = await client.query<AdminAccount>(
    `SELECT
       u.id,
       u.status,
       EXISTS (
         SELECT 1
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = u.id AND r.code = 'ADMIN' AND r.is_active = true
       ) AS has_admin_role,
       (
         SELECT COUNT(DISTINCT p.code)::int
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id AND r.is_active = true
         INNER JOIN role_permissions rp ON rp.role_id = r.id
         INNER JOIN permissions p ON p.id = rp.permission_id
         WHERE ur.user_id = u.id AND p.code LIKE 'catalog:%'
       ) AS catalog_permission_count,
       (SELECT COUNT(*)::int FROM user_credentials uc WHERE uc.user_id = u.id) AS credential_count,
       (SELECT COUNT(*)::int FROM refresh_tokens rt WHERE rt.user_id = u.id AND rt.revoked_at IS NULL) AS unrevoked_refresh_token_count
     FROM users u
     WHERE lower(u.email) = $1`,
    [email],
  );
  if (result.rows.length === 0) fail('ADMIN_ACCOUNT_NOT_FOUND');
  if (result.rows.length !== 1) fail('ADMIN_ACCOUNT_NOT_UNIQUE');
  const account = result.rows[0];
  if (!account) fail('ADMIN_ACCOUNT_NOT_FOUND');
  if (account.status !== 'ACTIVE' || !account.has_admin_role || account.catalog_permission_count < 1) {
    fail('TARGET_IS_NOT_ACTIVE_ADMIN');
  }
  if (account.credential_count !== 1) fail('PASSWORD_CREDENTIAL_NOT_UNIQUE');
  return account;
}

function readRecoveryPassword(): string {
  const password = process.env.ADMIN_RECOVERY_PASSWORD;
  if (!password) fail('RECOVERY_PASSWORD_MISSING');
  if (Buffer.byteLength(password, 'utf8') < 12 || password.length > 128) fail('RECOVERY_PASSWORD_INVALID');
  return password;
}

async function main(): Promise<void> {
  const { apply, projectConfirmed } = parseArguments();
  const { email, uri: rawUri } = configuredTarget();
  const uri = validateTargetUri(rawUri);
  const pool = makePool(uri);
  const client = await pool.connect();
  try {
    const metadata = await client.query<{
      current_database: string;
      current_user: string;
      server_version: string;
      server_version_num: string;
      upstream_tls: boolean;
    }>(
      `SELECT current_database(), current_user, current_setting('server_version') AS server_version,
         current_setting('server_version_num') AS server_version_num,
         COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS upstream_tls`,
    );
    const database = metadata.rows[0];
    if (!database) fail('DATABASE_METADATA_MISSING');
    if (
      database.current_database !== 'postgres' ||
      !['postgres', `postgres.${TARGET_PROJECT_REF}`].includes(database.current_user) ||
      !database.server_version_num.startsWith('17') ||
      !isVerifiedDatabaseTlsStream(client.connection.stream)
    ) {
      fail('DATABASE_TARGET_OR_TLS_MISMATCH');
    }

    await client.query('BEGIN READ ONLY');
    let account: AdminAccount;
    try {
      account = await readAdminAccount(client, email);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }

    if (!apply) {
      process.stdout.write(`${JSON.stringify({
        mode: 'check-only',
        project_ref: TARGET_PROJECT_REF,
        database: database.current_database,
        role: database.current_user,
        postgres_version: database.server_version,
        client_tls_verified: true,
        pooler_upstream_tls: database.upstream_tls,
        account_match_count: 1,
        account_status: account.status,
        active_admin_role: account.has_admin_role,
        catalog_permission_count: account.catalog_permission_count,
        password_credential_count: account.credential_count,
        unrevoked_refresh_token_count: account.unrevoked_refresh_token_count,
        recovery_password_configured: Boolean(process.env.ADMIN_RECOVERY_PASSWORD),
        project_confirmation_supplied: projectConfirmed,
        database_writes: 0,
      })}\n`);
      return;
    }

    const password = readRecoveryPassword();
    const passwordHash = await argon2.hash(password, ARGON2ID_OPTIONS);
    await client.query('BEGIN');
    try {
      const lockedAccount = await client.query<{ id: string; status: string }>(
        `SELECT u.id, u.status FROM users u WHERE lower(u.email) = $1 FOR UPDATE`,
        [email],
      );
      const locked = lockedAccount.rows[0];
      if (!locked || lockedAccount.rows.length !== 1 || locked.status !== 'ACTIVE' || locked.id !== account.id) {
        fail('ADMIN_ACCOUNT_CHANGED_DURING_RECOVERY');
      }
      const revalidated = await readAdminAccount(client, email);
      if (revalidated.id !== locked.id) fail('ADMIN_ACCOUNT_CHANGED_DURING_RECOVERY');
      const credential = await client.query<{ password_hash: string }>(
        'SELECT password_hash FROM user_credentials WHERE user_id = $1 FOR UPDATE',
        [locked.id],
      );
      if (credential.rows.length !== 1 || !credential.rows[0]) fail('PASSWORD_CREDENTIAL_NOT_UNIQUE');
      if (await argon2.verify(credential.rows[0].password_hash, password).catch(() => false)) {
        fail('NEW_PASSWORD_MUST_DIFFER');
      }
      const updated = await client.query(
        'UPDATE user_credentials SET password_hash = $1, password_changed_at = now() WHERE user_id = $2',
        [passwordHash, locked.id],
      );
      if (updated.rowCount !== 1) fail('PASSWORD_UPDATE_FAILED');
      const revoked = await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [locked.id],
      );
      await client.query('COMMIT');
      process.stdout.write(`${JSON.stringify({
        mode: 'applied',
        project_ref: TARGET_PROJECT_REF,
        account_match_count: 1,
        password_hash: 'argon2id',
        active_refresh_tokens_revoked: revoked.rowCount ?? 0,
        existing_access_tokens: `stateless JWTs can remain valid for at most ${ACCESS_TOKEN_TTL_SECONDS} seconds after issuance`,
      })}\n`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  const code = error instanceof Error && error.message.startsWith('ADMIN_RECOVERY_')
    ? error.message
    : 'ADMIN_RECOVERY_FAILED';
  process.stderr.write(`${code}\n`);
  process.exitCode = 1;
});
