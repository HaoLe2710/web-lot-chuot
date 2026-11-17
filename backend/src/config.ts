export type NodeEnvironment = 'development' | 'test' | 'production';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface AppConfig {
  nodeEnv: NodeEnvironment;
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  customerOrigin: string;
  adminOrigin: string;
  allowedOrigins: string[];
  databaseUrl?: string;
  queueDatabaseUrl?: string;
  databaseSslCaPath?: string;
  databaseSslCaBase64?: string;
  pgPoolMax: number;
  authJwtSecret?: string;
  cloudinary?: CloudinaryConfig;
}

function readPort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 4000;

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function readPoolMax(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 4;

  const poolMax = Number(value);
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 10) {
    throw new Error('PG_POOL_MAX must be an integer between 1 and 10.');
  }

  return poolMax;
}

function readOrigin(value: string | undefined, fallback: string, name: string): string {
  const origin = value?.trim() || fallback;
  let parsed: URL;

  try {
    parsed = new URL(origin);
  } catch {
    throw new Error(name + ' must be a valid origin URL.');
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.origin !== origin ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    throw new Error(name + ' must contain only an HTTP(S) origin.');
  }

  return parsed.origin;
}

function readDatabaseUrl(value: string | undefined, name: string): string | undefined {
  const databaseUrl = value?.trim();
  if (!databaseUrl) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error(name + ' must be a valid PostgreSQL connection URI.');
  }

  if (
    (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') ||
    parsed.hostname === '' ||
    parsed.pathname.length < 2
  ) {
    throw new Error(name + ' must point to a PostgreSQL database.');
  }

  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  const sslFlag = parsed.searchParams.get('ssl')?.toLowerCase();
  const hasExplicitTls =
    sslMode === 'require' ||
    sslMode === 'verify-ca' ||
    sslMode === 'verify-full' ||
    sslFlag === 'true' ||
    sslFlag === '1';
  if (!hasExplicitTls) {
    throw new Error(
      name + ' must explicitly require TLS with sslmode=require, verify-ca, verify-full, or ssl=true.',
    );
  }

  return databaseUrl;
}

function readCloudinary(env: NodeJS.ProcessEnv): CloudinaryConfig | undefined {
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim() ?? '';
  const apiKey = env.CLOUDINARY_API_KEY?.trim() ?? '';
  const apiSecret = env.CLOUDINARY_API_SECRET?.trim() ?? '';
  const values = [cloudName, apiKey, apiSecret];

  if (values.every((value) => value === '')) return undefined;
  if (values.some((value) => value === '')) {
    throw new Error('Cloudinary configuration must provide all three credentials.');
  }

  return { cloudName, apiKey, apiSecret };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') {
    throw new Error('NODE_ENV must be development, test, or production.');
  }

  const customerOrigin = readOrigin(
    env.CUSTOMER_ORIGIN,
    'http://localhost:3000',
    'CUSTOMER_ORIGIN',
  );
  const adminOrigin = readOrigin(env.ADMIN_ORIGIN, 'http://localhost:3001', 'ADMIN_ORIGIN');
  const logLevel = env.LOG_LEVEL?.trim() || (nodeEnv === 'development' ? 'debug' : 'info');
  const acceptedLogLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
  if (!acceptedLogLevels.includes(logLevel)) {
    throw new Error('LOG_LEVEL must be a supported Pino level.');
  }

  const databaseUrl = readDatabaseUrl(env.DATABASE_URL, 'DATABASE_URL');
  const queueDatabaseUrl = readDatabaseUrl(env.QUEUE_DATABASE_URL, 'QUEUE_DATABASE_URL');
  const authJwtSecret = env.AUTH_JWT_SECRET?.trim();
  if (authJwtSecret && Buffer.byteLength(authJwtSecret, 'utf8') < 32) {
    throw new Error('AUTH_JWT_SECRET must contain at least 32 bytes.');
  }
  const databaseSslCaPath = env.DATABASE_SSL_CA_PATH?.trim();
  const databaseSslCaBase64 = env.DATABASE_SSL_CA_BASE64?.trim();
  const cloudinary = readCloudinary(env);

  return {
    nodeEnv,
    host: nodeEnv === 'production' ? '0.0.0.0' : env.HOST?.trim() || '127.0.0.1',
    port: readPort(env.PORT),
    logLevel: logLevel as AppConfig['logLevel'],
    customerOrigin,
    adminOrigin,
    allowedOrigins: [...new Set([customerOrigin, adminOrigin])],
    pgPoolMax: readPoolMax(env.PG_POOL_MAX),
    ...(databaseUrl ? { databaseUrl } : {}),
    ...(queueDatabaseUrl ? { queueDatabaseUrl } : {}),
    ...(authJwtSecret ? { authJwtSecret } : {}),
    ...(databaseSslCaPath ? { databaseSslCaPath } : {}),
    ...(databaseSslCaBase64 ? { databaseSslCaBase64 } : {}),
    ...(cloudinary ? { cloudinary } : {}),
  };
}
