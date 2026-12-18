import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConnectionOptions } from 'node:tls';

const DEFAULT_CA_PATH = './certs/aiven-ca.pem';
const SSL_QUERY_PARAMETERS = new Set([
  'ssl',
  'sslcert',
  'sslkey',
  'sslmode',
  'sslrootcert',
  'uselibpqcompat',
]);

function findBackendRoot(startDirectory: string): string {
  let directory = startDirectory;

  while (true) {
    const manifestPath = resolve(directory, 'package.json');
    if (existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
          name?: unknown;
        };
        if (manifest.name === '@pod/backend') return directory;
      } catch {
        // Keep searching; a parent package manifest may identify the backend root.
      }
    }

    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }

  throw new Error('Could not locate the @pod/backend package root.');
}

const backendRoot = findBackendRoot(dirname(fileURLToPath(import.meta.url)));

export class DatabaseTlsConfigurationError extends Error {
  constructor(
    readonly code: DatabaseTlsConfigurationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DatabaseTlsConfigurationError';
  }
}

export type DatabaseTlsConfigurationErrorCode =
  | 'DATABASE_URL_ENCODING_INVALID'
  | 'DATABASE_CA_EMPTY'
  | 'DATABASE_CA_PEM_MISSING'
  | 'DATABASE_CA_INVALID'
  | 'DATABASE_CA_BASE64_INVALID'
  | 'DATABASE_CA_FILE_MISSING'
  | 'DATABASE_CA_FILE_UNREADABLE'
  | 'DATABASE_TLS_URL_INVALID';

export interface DatabaseTlsSettings {
  connectionString: string;
  connectionFields: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  caPath?: string;
  ssl: ConnectionOptions;
}

function decodeDatabaseUriPart(value: string, field: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_URL_ENCODING_INVALID',
      `DATABASE_URL contains invalid encoding in ${field}.`,
    );
  }
}

export function resolveDatabaseSslCaPath(pathValue?: string): string {
  const configuredPath = pathValue?.trim() || DEFAULT_CA_PATH;
  return isAbsolute(configuredPath)
    ? configuredPath
    : resolve(backendRoot, configuredPath);
}

export function displayDatabaseSslCaPath(pathValue?: string): string {
  const absolutePath = resolveDatabaseSslCaPath(pathValue);
  const relativePath = relative(backendRoot, absolutePath);
  if (relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath))) {
    return ['backend', relativePath].filter(Boolean).join('/').split(sep).join('/');
  }
  return absolutePath;
}

export function normalizeDatabaseUrlForTls(databaseUrl: string): string {
  const uri = new URL(databaseUrl);
  for (const key of new Set(uri.searchParams.keys())) {
    if (SSL_QUERY_PARAMETERS.has(key.toLowerCase())) uri.searchParams.delete(key);
  }
  return uri.toString();
}

function validateCaCertificate(contents: string, source: string): string {
  if (!contents.trim()) {
    throw new DatabaseTlsConfigurationError('DATABASE_CA_EMPTY', `PostgreSQL CA certificate is empty: ${source}.`);
  }

  const blocks = [
    ...contents.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g),
  ];
  if (blocks.length === 0) {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_CA_PEM_MISSING',
      `PostgreSQL CA certificate contains no PEM certificate: ${source}.`,
    );
  }

  try {
    if (!blocks.some((block) => new X509Certificate(block[0]).ca)) {
      throw new Error('No CA certificate found.');
    }
  } catch {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_CA_INVALID',
      `PostgreSQL CA certificate is not a valid CA bundle: ${source}.`,
    );
  }

  return contents;
}

function decodeCaCertificateBase64(value: string): string {
  const compact = value.trim().replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_CA_BASE64_INVALID',
      'DATABASE_SSL_CA_BASE64 must be valid Base64-encoded PEM certificate data.',
    );
  }

  const unpadded = compact.replace(/=+$/, '');
  const suppliedPadding = compact.length - unpadded.length;
  const requiredPadding = (4 - (unpadded.length % 4)) % 4;
  if (
    unpadded.length % 4 === 1 ||
    (suppliedPadding > 0 &&
      (compact.length % 4 !== 0 || suppliedPadding !== requiredPadding))
  ) {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_CA_BASE64_INVALID',
      'DATABASE_SSL_CA_BASE64 must be valid Base64-encoded PEM certificate data.',
    );
  }

  const normalized = unpadded + '='.repeat((4 - (unpadded.length % 4)) % 4);
  const decoded = Buffer.from(normalized, 'base64');
  if (
    decoded.length === 0 ||
    decoded.toString('base64').replace(/=+$/, '') !== unpadded
  ) {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_CA_BASE64_INVALID',
      'DATABASE_SSL_CA_BASE64 must be valid Base64-encoded PEM certificate data.',
    );
  }

  return decoded.toString('utf8');
}

function readCaCertificate(
  pathValue?: string,
  base64Value?: string,
): { path?: string; contents: string } {
  const encodedCertificate = base64Value?.trim();
  if (encodedCertificate) {
    const contents = decodeCaCertificateBase64(encodedCertificate);
    return {
      contents: validateCaCertificate(contents, 'DATABASE_SSL_CA_BASE64'),
    };
  }

  const caPath = resolveDatabaseSslCaPath(pathValue);
  let contents: string;

  try {
    contents = readFileSync(caPath, 'utf8');
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    const label =
      code === 'ENOENT'
        ? `PostgreSQL CA certificate file is missing: ${displayDatabaseSslCaPath(pathValue)}.`
        : `PostgreSQL CA certificate file cannot be read: ${displayDatabaseSslCaPath(pathValue)}.`;
    throw new DatabaseTlsConfigurationError(
      code === 'ENOENT' ? 'DATABASE_CA_FILE_MISSING' : 'DATABASE_CA_FILE_UNREADABLE',
      label,
    );
  }

  return {
    path: caPath,
    contents: validateCaCertificate(contents, displayDatabaseSslCaPath(pathValue)),
  };
}

export function buildDatabaseTlsSettings(
  databaseUrl: string,
  caContents: string,
  caPath?: string,
): DatabaseTlsSettings {
  let uri: URL;
  try {
    uri = new URL(databaseUrl);
  } catch {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_TLS_URL_INVALID',
      'DATABASE_URL must be a valid PostgreSQL connection URI.',
    );
  }
  if (uri.protocol !== 'postgres:' && uri.protocol !== 'postgresql:') {
    throw new DatabaseTlsConfigurationError('DATABASE_TLS_URL_INVALID', 'DATABASE_URL must use PostgreSQL.');
  }
  if (!uri.hostname) {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_TLS_URL_INVALID',
      'DATABASE_URL must include a PostgreSQL hostname.',
    );
  }
  if (!caContents.trim()) {
    throw new DatabaseTlsConfigurationError(
      'DATABASE_CA_EMPTY',
      `PostgreSQL CA certificate is empty: ${caPath ? displayDatabaseSslCaPath(caPath) : 'DATABASE_SSL_CA_BASE64'}.`,
    );
  }

  return {
    connectionString: normalizeDatabaseUrlForTls(databaseUrl),
    connectionFields: {
      host: uri.hostname,
      port: uri.port ? Number(uri.port) : 5432,
      user: decodeDatabaseUriPart(uri.username, 'username'),
      password: decodeDatabaseUriPart(uri.password, 'password'),
      database: decodeDatabaseUriPart(uri.pathname.slice(1), 'database name'),
    },
    ...(caPath ? { caPath } : {}),
    ssl: {
      ca: caContents,
      rejectUnauthorized: true,
      servername: uri.hostname,
      minVersion: 'TLSv1.2',
    },
  };
}

export function createDatabaseTlsSettings(
  databaseUrl: string,
  pathValue?: string,
  base64Value?: string,
): DatabaseTlsSettings {
  const ca = readCaCertificate(pathValue, base64Value);
  return buildDatabaseTlsSettings(databaseUrl, ca.contents, ca.path);
}
