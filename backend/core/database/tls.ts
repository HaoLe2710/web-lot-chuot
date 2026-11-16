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
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseTlsConfigurationError';
  }
}

export interface DatabaseTlsSettings {
  connectionString: string;
  connectionFields: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  caPath: string;
  ssl: ConnectionOptions;
}

function decodeDatabaseUriPart(value: string, field: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new DatabaseTlsConfigurationError(`DATABASE_URL contains invalid encoding in ${field}.`);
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

function readCaCertificate(pathValue?: string): { path: string; contents: string } {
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
        ? `Aiven CA certificate file is missing: ${displayDatabaseSslCaPath(pathValue)}.`
        : `Aiven CA certificate file cannot be read: ${displayDatabaseSslCaPath(pathValue)}.`;
    throw new DatabaseTlsConfigurationError(label);
  }

  const blocks = [...contents.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)];
  if (blocks.length === 0) {
    throw new DatabaseTlsConfigurationError(
      `Aiven CA certificate file contains no PEM certificate: ${displayDatabaseSslCaPath(pathValue)}.`,
    );
  }

  try {
    if (!blocks.some((block) => new X509Certificate(block[0]).ca)) {
      throw new Error('No CA certificate found.');
    }
  } catch {
    throw new DatabaseTlsConfigurationError(
      `Aiven CA certificate file is not a valid CA bundle: ${displayDatabaseSslCaPath(pathValue)}.`,
    );
  }

  return { path: caPath, contents };
}

export function buildDatabaseTlsSettings(
  databaseUrl: string,
  caContents: string,
  caPath = resolveDatabaseSslCaPath(),
): DatabaseTlsSettings {
  const uri = new URL(databaseUrl);
  if (uri.protocol !== 'postgres:' && uri.protocol !== 'postgresql:') {
    throw new DatabaseTlsConfigurationError('DATABASE_URL must use PostgreSQL.');
  }
  if (!uri.hostname) {
    throw new DatabaseTlsConfigurationError('DATABASE_URL must include a PostgreSQL hostname.');
  }
  if (!caContents.trim()) {
    throw new DatabaseTlsConfigurationError(
      `Aiven CA certificate file is empty: ${displayDatabaseSslCaPath(caPath)}.`,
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
    caPath,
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
): DatabaseTlsSettings {
  const ca = readCaCertificate(pathValue);
  return buildDatabaseTlsSettings(databaseUrl, ca.contents, ca.path);
}
