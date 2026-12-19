import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_SITE_ORIGIN = 'https://web-lot-chuot-customer-dev.lengochao123-27102004.workers.dev';
const DEFAULT_API_ORIGIN = 'https://web-lot-chuot-api-dev.onrender.com';
const REQUEST_TIMEOUT_MS = 40_000;

export class CustomerSmokeError extends Error {
  constructor(stage, message) {
    super(message);
    this.name = 'CustomerSmokeError';
    this.stage = stage;
  }
}

const CHECKOUT_PREVIEW_NOTICE = 'Preview checkout · API hiện hỗ trợ guest cart và COD khi cấu hình thương mại sẵn sàng.';

function stripHtml(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function assertCheckoutProtection(html) {
  const notices = [...html.matchAll(/<div\b(?=[^>]*\bclass=["'][^"']*\bcommerce-notice\b[^"']*["'])(?=[^>]*\brole=["']status["'])[^>]*>([\s\S]*?)<\/div>/gi)];
  const hasInitialPreviewNotice = notices.some((match) => stripHtml(match[1]).includes(CHECKOUT_PREVIEW_NOTICE));
  if (!hasInitialPreviewNotice) {
    throw new CustomerSmokeError('checkout', 'Customer checkout did not render its initial preview-only notice.');
  }

  const hasDisabledConfirmation = /<button\b(?=[^>]*\bdisabled(?:\s|=|>))[^>]*>[\s\S]*?Xác nhận đơn preview[\s\S]*?<\/button>/i.test(html);
  if (!hasDisabledConfirmation) {
    throw new CustomerSmokeError('checkout', 'Customer checkout did not render its disabled preview confirmation control.');
  }
}

function validateOrigin(raw, expected, label) {
  let parsed;
  try { parsed = new URL(raw); } catch { throw new CustomerSmokeError('configuration', `${label} is missing or invalid.`); }
  if (parsed.origin !== expected || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new CustomerSmokeError('configuration', `${label} does not match the approved Dev origin.`);
  }
  return parsed.origin;
}

async function request(fetcher, url, method = 'GET') {
  try {
    return await fetcher(url, { method, redirect: 'follow', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new CustomerSmokeError('request', `HTTP request failed for ${new URL(url).pathname} or timed out.`);
  }
}

async function checkBackend({ fetcher, apiOrigin }) {
  for (const [path, expected] of [['/api/v1/health', 'ok'], ['/api/v1/health/ready', 'ready']]) {
    const response = await request(fetcher, `${apiOrigin}${path}`);
    if (response.status !== 200) throw new CustomerSmokeError('backend-readiness', `Render ${path} returned HTTP ${response.status}.`);
    let payload;
    try { payload = await response.json(); } catch { throw new CustomerSmokeError('backend-readiness', `Render ${path} returned invalid JSON.`); }
    if (payload?.data?.status !== expected) throw new CustomerSmokeError('backend-readiness', `Render ${path} returned an unexpected status.`);
  }
}

function readProductSlug(html) {
  const match = html.match(/href=["']\/products\/([^"'/?#]+)["']/i);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

export async function smokeCloudflareCustomer({
  siteOrigin = DEFAULT_SITE_ORIGIN,
  apiOrigin = DEFAULT_API_ORIGIN,
  fetcher = fetch,
  logger = console,
}) {
  const site = validateOrigin(siteOrigin, DEFAULT_SITE_ORIGIN, 'CUSTOMER_ORIGIN');
  const api = validateOrigin(apiOrigin, DEFAULT_API_ORIGIN, 'RENDER_API_BASE_URL');
  await checkBackend({ fetcher, apiOrigin: api });
  logger.log('Render health and readiness passed.');

  const routePaths = [
    '/', '/products', '/customize', '/customize/desk-mat', '/dev/customizer/desk-mat',
    '/checkout/success', '/checkout', '/cart', '/orders', '/orders/mock-order-2401',
    '/login', '/register', '/account', '/account/addresses',
  ];
  const responses = new Map();
  for (const path of routePaths) {
    const response = await request(fetcher, `${site}${path}`);
    if (response.status !== 200) throw new CustomerSmokeError('customer-routes', `Customer ${path} returned HTTP ${response.status}.`);
    responses.set(path, response);
    logger.log(`Customer route ${path} returned HTTP 200.`);
  }

  const productsHtml = await responses.get('/products').text();
  const slug = readProductSlug(productsHtml);
  if (slug) {
    const detail = await request(fetcher, `${site}/products/${encodeURIComponent(slug)}`);
    if (detail.status !== 200) throw new CustomerSmokeError('product-detail', `Customer product detail returned HTTP ${detail.status}.`);
    logger.log('Customer product detail returned HTTP 200.');
  } else {
    logger.log('Customer product detail was not available because the public catalog has no linked product fixture.');
  }

  const checkoutHtml = await responses.get('/checkout').text();
  assertCheckoutProtection(checkoutHtml);

  const imageResponse = await request(fetcher, `${site}/storefront-assets/hero-desk-setup.png`, 'HEAD');
  if (imageResponse.status !== 200 || !imageResponse.headers.get('content-type')?.startsWith('image/')) {
    throw new CustomerSmokeError('image', `Customer hero image check returned HTTP ${imageResponse.status} or an unexpected content type.`);
  }

  logger.log('Customer checkout remains preview-only and its order confirmation is disabled.');
  logger.log('Customer home, catalog, customizer, cart, account, and order routes passed.');
  logger.log('Customer hero image returned an image content type.');
  return { routes: routePaths.length, productDetail: slug ? 'passed' : 'unavailable-empty-catalog', checkout: 'fail-closed', image: 'passed' };
}

async function runFromGitHubActions() {
  try {
    await smokeCloudflareCustomer({
      siteOrigin: process.env.CUSTOMER_ORIGIN ?? DEFAULT_SITE_ORIGIN,
      apiOrigin: process.env.RENDER_API_BASE_URL ?? DEFAULT_API_ORIGIN,
    });
  } catch (error) {
    const stage = error instanceof CustomerSmokeError ? error.stage : 'unknown';
    const message = error instanceof CustomerSmokeError ? error.message : 'Customer smoke test failed; response details were suppressed.';
    console.error(`Customer smoke test failed at stage=${stage}: ${message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) void runFromGitHubActions();
