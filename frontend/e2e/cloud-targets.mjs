import process from 'node:process';
import { URL } from 'node:url';

const API_APP_ID = 'web-lot-chuot-api-dev';
const CLOUD_URL_VARIABLES = [
  'E2E_CLOUD_API_URL',
  'E2E_CLOUD_CUSTOMER_URL',
  'E2E_CLOUD_ADMIN_URL',
];

function identifiesHostlessDevApp(url) {
  return url.hostname.toLowerCase().split('.').includes(API_APP_ID);
}

function parseExplicitUrl(value, variableName, blockers) {
  if (!value?.trim()) {
    blockers.push(`${variableName} is missing or empty.`);
    return null;
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    blockers.push(`${variableName} is not a valid absolute URL.`);
    return null;
  }

  if (url.protocol !== 'https:') {
    blockers.push(`${variableName} must use HTTPS for Cloud Development.`);
  }
  if (url.username || url.password || url.search || url.hash) {
    blockers.push(`${variableName} must not contain credentials, query parameters, or a fragment.`);
  }
  return url;
}

function normalizeApiUrl(value, blockers) {
  const url = parseExplicitUrl(value, 'E2E_CLOUD_API_URL', blockers);
  if (!url) return null;

  if (!identifiesHostlessDevApp(url)) {
    blockers.push(`E2E_CLOUD_API_URL must identify the Hostless Dev app ${API_APP_ID}.`);
  }

  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '' && path !== '/api/v1') {
    blockers.push('E2E_CLOUD_API_URL must be the API origin or its /api/v1 base URL.');
  }

  return `${url.origin}/api/v1`;
}

function isDevBranchDeploy(url) {
  const hostname = url.hostname.toLowerCase();
  if (hostname.endsWith('.netlify.app')) {
    const deployLabel = hostname.slice(0, -'.netlify.app'.length).split('.').at(-1);
    return deployLabel?.startsWith('dev--') === true;
  }

  // Netlify can use a custom branch subdomain when that is what the deployment UI opens.
  const labels = hostname.split('.');
  return labels.length >= 3 && labels[0] === 'dev';
}

function normalizeNetlifyDevUrl(value, variableName, blockers) {
  const url = parseExplicitUrl(value, variableName, blockers);
  if (!url) return null;
  if (!isDevBranchDeploy(url)) {
    blockers.push(`${variableName} does not identify a Netlify dev branch deploy; use the URL opened by that site's “Open branch deploy” control.`);
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    blockers.push(`${variableName} must be the site origin without a path.`);
  }
  return url.origin;
}

export function resolveCloudTargets(env = process.env) {
  const blockers = [];
  const apiBaseUrl = normalizeApiUrl(env.E2E_CLOUD_API_URL, blockers);
  const customerOrigin = normalizeNetlifyDevUrl(env.E2E_CLOUD_CUSTOMER_URL, 'E2E_CLOUD_CUSTOMER_URL', blockers);
  const adminOrigin = normalizeNetlifyDevUrl(env.E2E_CLOUD_ADMIN_URL, 'E2E_CLOUD_ADMIN_URL', blockers);

  if (customerOrigin && adminOrigin && customerOrigin === adminOrigin) {
    blockers.push('E2E_CLOUD_CUSTOMER_URL and E2E_CLOUD_ADMIN_URL must identify separate Netlify sites.');
  }

  const missing = CLOUD_URL_VARIABLES.filter((name) => !env[name]?.trim());
  return {
    targets: blockers.length === 0 ? {
      apiBaseUrl,
      apiOrigin: new URL(apiBaseUrl).origin,
      customerOrigin,
      adminOrigin,
    } : null,
    blockers,
    missing,
  };
}

export function missingAdminCredentialVariables(env = process.env) {
  return ['E2E_CLOUD_ADMIN_EMAIL', 'E2E_CLOUD_ADMIN_PASSWORD']
    .filter((name) => !env[name]?.trim());
}

export function verifyConfiguredAppApiUrls(env, expectedApiOrigin) {
  const blockers = [];
  const missing = [];
  for (const variableName of ['E2E_CLOUD_CUSTOMER_API_URL', 'E2E_CLOUD_ADMIN_API_URL']) {
    if (!env[variableName]?.trim()) missing.push(variableName);
    const url = parseExplicitUrl(env[variableName], variableName, blockers);
    if (!url) continue;

    if (!identifiesHostlessDevApp(url)) {
      blockers.push(`${variableName} must identify the Hostless Dev app ${API_APP_ID}.`);
    }
    const path = url.pathname.replace(/\/+$/, '');
    if (path !== '' && path !== '/api/v1') {
      blockers.push(`${variableName} must be an API origin or its /api/v1 base URL.`);
    }
    if (url.origin !== expectedApiOrigin) {
      blockers.push(`${variableName} does not match the explicit Hostless Dev API origin.`);
    }
  }
  return { matches: blockers.length === 0, blockers, missing };
}

export function safeUrl(value) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '[invalid URL]';
  }
}

export function sanitizeDiagnosticText(value, sensitiveValues = []) {
  let text = String(value ?? '');
  for (const secret of sensitiveValues) {
    if (secret) text = text.replaceAll(secret, '[REDACTED]');
  }

  return text
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(authorization|password|refresh.?token|access.?token|cookie|secret|database.?url)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[JWT REDACTED]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, (candidate) => safeUrl(candidate))
    .slice(0, 500);
}
