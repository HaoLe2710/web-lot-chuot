import { readFileSync } from 'node:fs';
import { parseMediaPathConfiguration, type MediaPathConfiguration } from '../core/shared/media-path-resolver.js';

export type NodeEnvironment = 'development' | 'test' | 'production';
export type DeploymentEnvironment = 'dev' | 'production';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CommercePolicyConfig {
  codEnabled: boolean;
  mockPaymentEnabled: boolean;
  mockShipmentEnabled: boolean;
  flatShippingFeeVnd: string | null;
  taxAmountVnd: string | null;
  cancellationEnabled: boolean;
}

export interface AppConfig {
  nodeEnv: NodeEnvironment;
  deploymentEnvironment: DeploymentEnvironment;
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
  productMediaMaxPerProduct: number;
  productMediaNamespace: string;
  mediaPathConfiguration: MediaPathConfiguration;
  commercePolicy: CommercePolicyConfig;
  authJwtSecret?: string;
  cloudinary?: CloudinaryConfig;
}

export type AppConfigurationErrorCode =
  | 'NODE_ENV_INVALID'
  | 'PORT_INVALID'
  | 'PG_POOL_MAX_INVALID'
  | 'CUSTOMER_ORIGIN_INVALID'
  | 'ADMIN_ORIGIN_INVALID'
  | 'LOG_LEVEL_INVALID'
  | 'DATABASE_URL_INVALID'
  | 'QUEUE_DATABASE_URL_INVALID'
  | 'DATABASE_TLS_REQUIRED'
  | 'QUEUE_DATABASE_TLS_REQUIRED'
  | 'AUTH_JWT_SECRET_TOO_SHORT'
  | 'AUTH_JWT_SECRET_REQUIRED'
  | 'CLOUDINARY_CONFIG_INCOMPLETE'
  | 'CLOUDINARY_CLOUD_NAME_INVALID'
  | 'PRODUCT_MEDIA_MAX_PER_PRODUCT_INVALID'
  | 'PRODUCT_MEDIA_NAMESPACE_INVALID'
  | 'PRODUCT_MEDIA_NAMESPACE_REQUIRED'
  | 'MEDIA_PATH_CONFIG_INVALID'
  | 'CHECKOUT_BOOLEAN_INVALID'
  | 'CHECKOUT_VND_AMOUNT_INVALID'
  | 'CHECKOUT_CONFIGURATION_INCOMPLETE'
  | 'DEPLOYMENT_ENVIRONMENT_INVALID'
  | 'MOCK_PROVIDER_OUTSIDE_DEV';

export class AppConfigurationError extends Error {
  constructor(
    readonly code: AppConfigurationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppConfigurationError';
  }
}

function readMediaPathConfiguration(): MediaPathConfiguration {
  try {
    const source = readFileSync(new URL('../config/media-paths.json', import.meta.url), 'utf8');
    return parseMediaPathConfiguration(JSON.parse(source) as unknown);
  } catch {
    throw new AppConfigurationError(
      'MEDIA_PATH_CONFIG_INVALID',
      'backend/config/media-paths.json is missing or invalid.',
    );
  }
}

function readPort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 4000;

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new AppConfigurationError('PORT_INVALID', 'PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function readPoolMax(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 4;

  const poolMax = Number(value);
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 10) {
    throw new AppConfigurationError(
      'PG_POOL_MAX_INVALID',
      'PG_POOL_MAX must be an integer between 1 and 10.',
    );
  }

  return poolMax;
}

function readProductMediaLimit(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 20;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new AppConfigurationError(
      'PRODUCT_MEDIA_MAX_PER_PRODUCT_INVALID',
      'PRODUCT_MEDIA_MAX_PER_PRODUCT must be an integer between 1 and 100.',
    );
  }
  return limit;
}

function readProductMediaNamespace(value: string | undefined, cloudinaryConfigured: boolean): string {
  const configured = value?.trim();
  if (!configured && cloudinaryConfigured) {
    throw new AppConfigurationError(
      'PRODUCT_MEDIA_NAMESPACE_REQUIRED',
      'Set PRODUCT_MEDIA_NAMESPACE when Cloudinary is configured to isolate environment assets.',
    );
  }
  const namespace = configured?.toLowerCase() || 'dev';
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(namespace)) {
    throw new AppConfigurationError(
      'PRODUCT_MEDIA_NAMESPACE_INVALID',
      'PRODUCT_MEDIA_NAMESPACE must be a short path-safe environment identifier.',
    );
  }
  return namespace;
}

function readOrigin(
  value: string | undefined,
  fallback: string,
  name: 'CUSTOMER_ORIGIN' | 'ADMIN_ORIGIN',
): string {
  const origin = value?.trim() || fallback;
  let parsed: URL;

  try {
    parsed = new URL(origin);
  } catch {
    const code = name === 'CUSTOMER_ORIGIN' ? 'CUSTOMER_ORIGIN_INVALID' : 'ADMIN_ORIGIN_INVALID';
    throw new AppConfigurationError(code, name + ' must be a valid origin URL.');
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.origin !== origin ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    const code = name === 'CUSTOMER_ORIGIN' ? 'CUSTOMER_ORIGIN_INVALID' : 'ADMIN_ORIGIN_INVALID';
    throw new AppConfigurationError(code, name + ' must contain only an HTTP(S) origin.');
  }

  return parsed.origin;
}

function readDatabaseUrl(
  value: string | undefined,
  name: 'DATABASE_URL' | 'QUEUE_DATABASE_URL',
): string | undefined {
  const databaseUrl = value?.trim();
  if (!databaseUrl) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    const code = name === 'DATABASE_URL' ? 'DATABASE_URL_INVALID' : 'QUEUE_DATABASE_URL_INVALID';
    throw new AppConfigurationError(code, name + ' must be a valid PostgreSQL connection URI.');
  }

  if (
    (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') ||
    parsed.hostname === '' ||
    parsed.pathname.length < 2
  ) {
    const code = name === 'DATABASE_URL' ? 'DATABASE_URL_INVALID' : 'QUEUE_DATABASE_URL_INVALID';
    throw new AppConfigurationError(code, name + ' must point to a PostgreSQL database.');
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
    const code = name === 'DATABASE_URL' ? 'DATABASE_TLS_REQUIRED' : 'QUEUE_DATABASE_TLS_REQUIRED';
    throw new AppConfigurationError(
      code,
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
    throw new AppConfigurationError(
      'CLOUDINARY_CONFIG_INCOMPLETE',
      'Cloudinary configuration must provide all three credentials.',
    );
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(cloudName)) {
    throw new AppConfigurationError('CLOUDINARY_CLOUD_NAME_INVALID', 'CLOUDINARY_CLOUD_NAME contains an invalid value.');
  }

  return { cloudName, apiKey, apiSecret };
}

function readBoolean(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = env[name]?.trim().toLowerCase();
  if (!value) return false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new AppConfigurationError('CHECKOUT_BOOLEAN_INVALID', `${name} must be true or false.`);
}

function readDeploymentEnvironment(env: NodeJS.ProcessEnv, nodeEnv: NodeEnvironment): DeploymentEnvironment {
  const value = env.DEPLOYMENT_ENVIRONMENT?.trim().toLowerCase();
  if (value === 'dev' || value === 'production') return value;
  if (value) {
    throw new AppConfigurationError(
      'DEPLOYMENT_ENVIRONMENT_INVALID',
      'DEPLOYMENT_ENVIRONMENT must be dev or production.',
    );
  }
  return nodeEnv === 'development' || nodeEnv === 'test' ? 'dev' : 'production';
}

function readVndAmount(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name]?.trim();
  if (!value) return null;
  if (!/^(?:0|[1-9]\d{0,15})$/.test(value)) {
    throw new AppConfigurationError('CHECKOUT_VND_AMOUNT_INVALID', `${name} must be a non-negative whole VND amount.`);
  }
  return `${value}.00`;
}

function readCommercePolicy(
  env: NodeJS.ProcessEnv,
  deploymentEnvironment: DeploymentEnvironment,
  deploymentEnvironmentExplicit: boolean,
): CommercePolicyConfig {
  const codEnabled = readBoolean(env, 'CHECKOUT_COD_ENABLED');
  const mockPaymentEnabled = readBoolean(env, 'MOCK_PAYMENT_ENABLED');
  const mockShipmentEnabled = readBoolean(env, 'MOCK_SHIPMENT_ENABLED');
  const flatShippingFeeVnd = readVndAmount(env, 'CHECKOUT_FLAT_SHIPPING_FEE_VND');
  const taxAmountVnd = readVndAmount(env, 'CHECKOUT_TAX_AMOUNT_VND');
  const cancellationEnabled = readBoolean(env, 'ORDER_CANCELLATION_ENABLED');
  if ((mockPaymentEnabled || mockShipmentEnabled) && (!deploymentEnvironmentExplicit || deploymentEnvironment !== 'dev')) {
    throw new AppConfigurationError(
      'MOCK_PROVIDER_OUTSIDE_DEV',
      'Mock payment and shipment providers require an explicit DEPLOYMENT_ENVIRONMENT=dev setting.',
    );
  }
  if ((codEnabled || mockPaymentEnabled) && (flatShippingFeeVnd === null || taxAmountVnd === null)) {
    throw new AppConfigurationError(
      'CHECKOUT_CONFIGURATION_INCOMPLETE',
      'Enabling COD or Mock Payment checkout requires explicit flat shipping and tax amounts, including an explicit 0 when that is the approved amount.',
    );
  }
  return { codEnabled, mockPaymentEnabled, mockShipmentEnabled, flatShippingFeeVnd, taxAmountVnd, cancellationEnabled };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const mediaPathConfiguration = readMediaPathConfiguration();
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') {
    throw new AppConfigurationError('NODE_ENV_INVALID', 'NODE_ENV must be development, test, or production.');
  }
  const deploymentEnvironment = readDeploymentEnvironment(env, nodeEnv);

  const customerOrigin = readOrigin(
    env.CUSTOMER_ORIGIN,
    'http://localhost:3000',
    'CUSTOMER_ORIGIN',
  );
  const adminOrigin = readOrigin(env.ADMIN_ORIGIN, 'http://localhost:3001', 'ADMIN_ORIGIN');
  const logLevel = env.LOG_LEVEL?.trim() || (nodeEnv === 'development' ? 'debug' : 'info');
  const acceptedLogLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
  if (!acceptedLogLevels.includes(logLevel)) {
    throw new AppConfigurationError('LOG_LEVEL_INVALID', 'LOG_LEVEL must be a supported Pino level.');
  }

  const databaseUrl = readDatabaseUrl(env.DATABASE_URL, 'DATABASE_URL');
  const queueDatabaseUrl = readDatabaseUrl(env.QUEUE_DATABASE_URL, 'QUEUE_DATABASE_URL');
  const authJwtSecret = env.AUTH_JWT_SECRET?.trim();
  if (authJwtSecret && Buffer.byteLength(authJwtSecret, 'utf8') < 32) {
    throw new AppConfigurationError(
      'AUTH_JWT_SECRET_TOO_SHORT',
      'AUTH_JWT_SECRET must contain at least 32 bytes.',
    );
  }
  const databaseSslCaPath = env.DATABASE_SSL_CA_PATH?.trim();
  const databaseSslCaBase64 = env.DATABASE_SSL_CA_BASE64?.trim();
  const cloudinary = readCloudinary(env);
  const productMediaNamespace = readProductMediaNamespace(env.PRODUCT_MEDIA_NAMESPACE, cloudinary !== undefined);
  const commercePolicy = readCommercePolicy(
    env,
    deploymentEnvironment,
    Boolean(env.DEPLOYMENT_ENVIRONMENT?.trim()),
  );

  return {
    nodeEnv,
    deploymentEnvironment,
    host: nodeEnv === 'production' ? '0.0.0.0' : env.HOST?.trim() || '127.0.0.1',
    port: readPort(env.PORT),
    logLevel: logLevel as AppConfig['logLevel'],
    customerOrigin,
    adminOrigin,
    allowedOrigins: [...new Set([customerOrigin, adminOrigin])],
    pgPoolMax: readPoolMax(env.PG_POOL_MAX),
    productMediaMaxPerProduct: readProductMediaLimit(env.PRODUCT_MEDIA_MAX_PER_PRODUCT),
    productMediaNamespace,
    mediaPathConfiguration,
    commercePolicy,
    ...(databaseUrl ? { databaseUrl } : {}),
    ...(queueDatabaseUrl ? { queueDatabaseUrl } : {}),
    ...(authJwtSecret ? { authJwtSecret } : {}),
    ...(databaseSslCaPath ? { databaseSslCaPath } : {}),
    ...(databaseSslCaBase64 ? { databaseSslCaBase64 } : {}),
    ...(cloudinary ? { cloudinary } : {}),
  };
}
