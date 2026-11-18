export const startupStages = [
  'configuration',
  'identity_configuration',
  'media_storage',
  'database_configuration',
  'database_inspection',
  'database_services',
  'identity_service',
  'fastify_plugins',
  'listen',
  'shutdown',
] as const;

export type StartupStage = (typeof startupStages)[number];

export interface StartupDiagnostic {
  level: 'warn' | 'error';
  event: 'api_startup_warning' | 'api_startup_failed';
  stage: StartupStage;
  errorName: string;
  errorCode: string;
}

const ALLOWED_ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'URIError',
  'AggregateError',
  'AppConfigurationError',
  'DatabaseTlsConfigurationError',
  'DatabaseError',
  'FastifyError',
  'error',
]);

const ALLOWED_ERROR_CODES = new Set([
  'NODE_ENV_INVALID',
  'PORT_INVALID',
  'PG_POOL_MAX_INVALID',
  'CUSTOMER_ORIGIN_INVALID',
  'ADMIN_ORIGIN_INVALID',
  'LOG_LEVEL_INVALID',
  'DATABASE_URL_INVALID',
  'QUEUE_DATABASE_URL_INVALID',
  'DATABASE_TLS_REQUIRED',
  'QUEUE_DATABASE_TLS_REQUIRED',
  'AUTH_JWT_SECRET_TOO_SHORT',
  'AUTH_JWT_SECRET_REQUIRED',
  'CLOUDINARY_CONFIG_INCOMPLETE',
  'CLOUDINARY_CLOUD_NAME_INVALID',
  'PRODUCT_MEDIA_MAX_PER_PRODUCT_INVALID',
  'PRODUCT_MEDIA_NAMESPACE_INVALID',
  'PRODUCT_MEDIA_NAMESPACE_REQUIRED',
  'MEDIA_PATH_CONFIG_INVALID',
  'MEDIA_PATH_RESOLUTION_INVALID',
  'DATABASE_URL_ENCODING_INVALID',
  'DATABASE_CA_EMPTY',
  'DATABASE_CA_PEM_MISSING',
  'DATABASE_CA_INVALID',
  'DATABASE_CA_BASE64_INVALID',
  'DATABASE_CA_FILE_MISSING',
  'DATABASE_CA_FILE_UNREADABLE',
  'DATABASE_TLS_URL_INVALID',
  'UNLISTED_OR_UNAVAILABLE',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'EADDRINUSE',
  'EACCES',
  'ENOENT',
  'ENOTDIR',
  'EINVAL',
  'ERR_INVALID_ARG_TYPE',
  'ERR_OUT_OF_RANGE',
  'ERR_INVALID_URL',
  'ERR_MODULE_NOT_FOUND',
  'MODULE_NOT_FOUND',
  'ERR_DLOPEN_FAILED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'CERT_HAS_EXPIRED',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'ERR_SSL_UNSUPPORTED_PROTOCOL',
  'ERR_SSL_TLSV1_ALERT_UNKNOWN_CA',
  '28P01',
  '28000',
  '3D000',
  '42501',
  '42601',
  '42P01',
  '53300',
  '57P01',
  '57P02',
  '57P03',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08007',
  '08P01',
  'FST_ERR_PLUGIN_NOT_VALID',
  'FST_ERR_PLUGIN_TIMEOUT',
  'FST_ERR_PLUGIN_VERSION_MISMATCH',
  'FST_ERR_DEC_ALREADY_PRESENT',
  'FST_ERR_DEC_MISSING_DEPENDENCY',
  'FST_ERR_DEC_UNDECLARED',
  'FST_ERR_CTP_INVALID_MEDIA_TYPE',
  'FST_ERR_HOOK_TIMEOUT',
]);

const UNKNOWN_ERROR_NAME = 'UnknownError';
const UNLISTED_ERROR_CODE = 'UNLISTED_OR_UNAVAILABLE';

function readErrorField(error: unknown, field: 'name' | 'code'): string | undefined {
  if ((typeof error !== 'object' && typeof error !== 'function') || error === null) {
    return undefined;
  }

  try {
    const value = (error as { name?: unknown; code?: unknown })[field];
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function createStartupDiagnostic(
  level: StartupDiagnostic['level'],
  event: StartupDiagnostic['event'],
  stage: StartupStage,
  error: unknown,
): StartupDiagnostic {
  const name = readErrorField(error, 'name');
  const code = readErrorField(error, 'code');

  return {
    level,
    event,
    stage,
    errorName: name && ALLOWED_ERROR_NAMES.has(name) ? name : UNKNOWN_ERROR_NAME,
    errorCode: code && ALLOWED_ERROR_CODES.has(code) ? code : UNLISTED_ERROR_CODE,
  };
}
