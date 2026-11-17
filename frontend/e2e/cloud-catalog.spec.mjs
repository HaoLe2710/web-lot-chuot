import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import process from 'node:process';
import { URL } from 'node:url';
import { chromium, expect, request as playwrightRequest, test } from '@playwright/test';
import {
  missingAdminCredentialVariables,
  resolveCloudTargets,
  safeUrl,
  sanitizeDiagnosticText,
  verifyConfiguredAppApiUrls,
} from './cloud-targets.mjs';

const COOKIE_NAMES = ['pod_admin_access', 'pod_admin_refresh'];
const PREFLIGHT_CASES = [
  'deployed-api-base-urls',
  'api-readiness',
  'public-product-listing',
  'customer-products-page',
  'admin-login-page',
  'admin-route-protection',
  'admin-bff-availability',
  'customer-browser-cors',
  'hostless-dev-api-target',
];

function problemCode(payload) {
  const code = payload && typeof payload === 'object' ? payload.code : undefined;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : undefined;
}

async function responsePayload(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function addCase(diagnostics, id, status, expected, actual, details = {}) {
  const item = { id, status, expected, actual, ...details };
  diagnostics.cases.push(item);
  return item;
}

function attachPageDiagnostics(page, label, diagnostics, sensitiveValues) {
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    diagnostics.consoleErrors.push({
      page: label,
      message: sanitizeDiagnosticText(message.text(), sensitiveValues),
    });
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? '';
    const knownFailure = /net::ERR_[A-Z_]+|timed?\s*out|aborted|cancelled/i.exec(failure)?.[0] ?? 'request failed';
    diagnostics.failedRequests.push({
      page: label,
      method: request.method(),
      url: safeUrl(request.url()),
      failure: knownFailure,
    });
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    diagnostics.httpErrors.push({
      page: label,
      status: response.status(),
      url: safeUrl(response.url()),
    });
  });
}

async function attachDiagnostics(testInfo, diagnostics) {
  const path = testInfo.outputPath('cloud-e2e-diagnostics.json');
  await writeFile(path, JSON.stringify(diagnostics, null, 2), { encoding: 'utf8' });
  await testInfo.attach('cloud-e2e-diagnostics.json', {
    path,
    contentType: 'application/json',
  });
}

async function getJson(request, url) {
  const response = await request.get(url, { timeout: 20_000, failOnStatusCode: false });
  return { response, payload: await responsePayload(response) };
}

function apiEndpoint(apiBaseUrl, path) {
  return `${apiBaseUrl}/${path.replace(/^\/+/, '')}`;
}

function cookiePolicy(cookies) {
  const byName = new Map(cookies.map((cookie) => [cookie.name, cookie]));
  const requiredCookiesPresent = COOKIE_NAMES.every((name) => byName.has(name));
  const attributesValid = COOKIE_NAMES.every((name) => {
    const cookie = byName.get(name);
    return cookie?.httpOnly === true
      && cookie.secure === true
      && cookie.sameSite === 'Lax'
      && cookie.path === '/api/v1/admin';
  });
  return {
    requiredCookiesPresent,
    attributesValid,
    metadata: COOKIE_NAMES.map((name) => {
      const cookie = byName.get(name);
      return cookie ? {
        name,
        httpOnly: cookie.httpOnly,
        secure: cookie.secure,
        sameSite: cookie.sameSite,
        path: cookie.path,
        present: true,
      } : { name, present: false };
    }),
  };
}

function hasTokenFields(payload) {
  const data = payload && typeof payload === 'object' ? payload.data : undefined;
  return Boolean(data && typeof data === 'object' && (
    Object.hasOwn(data, 'accessToken')
    || Object.hasOwn(data, 'refreshToken')
    || Object.hasOwn(data, 'token')
  ));
}

test('Cloud Development preflight, Admin authentication, and Product Catalog lifecycle', async ({ browserName }, testInfo) => {
  void browserName;
  const sensitiveValues = [process.env.E2E_CLOUD_ADMIN_EMAIL, process.env.E2E_CLOUD_ADMIN_PASSWORD];
  const diagnostics = {
    startedAt: new Date().toISOString(),
    targets: null,
    cases: [],
    consoleErrors: [],
    failedRequests: [],
    httpErrors: [],
    createdResources: [],
    cleanup: 'No delete API is used; created test resources are retained and recorded.',
  };

  const targetResolution = resolveCloudTargets(process.env);
  if (targetResolution.targets) {
    diagnostics.targets = {
      api: targetResolution.targets.apiBaseUrl,
      customer: targetResolution.targets.customerOrigin,
      admin: targetResolution.targets.adminOrigin,
    };
    addCase(diagnostics, 'explicit-cloud-targets', 'PASS', 'Explicit HTTPS Hostless and Netlify dev URLs', 'URL variables are valid and identify the configured Dev environments.');
  } else {
    const reason = targetResolution.blockers.join(' ');
    const missingCredentials = missingAdminCredentialVariables(process.env);
    const authBlockers = [
      ...(targetResolution.missing.length ? [`Missing ${targetResolution.missing.join(', ')}.`] : []),
      ...(['E2E_CLOUD_CUSTOMER_API_URL', 'E2E_CLOUD_ADMIN_API_URL'].filter((name) => !process.env[name]?.trim()).length
        ? [`Missing ${['E2E_CLOUD_CUSTOMER_API_URL', 'E2E_CLOUD_ADMIN_API_URL'].filter((name) => !process.env[name]?.trim()).join(' and ')}.`]
        : []),
      ...(missingCredentials.length ? [`Missing ${missingCredentials.join(' and ')}.`] : []),
    ];
    addCase(diagnostics, 'explicit-cloud-targets', 'BLOCKED', 'Explicit HTTPS Hostless and Netlify dev URLs', reason, { missingVariables: targetResolution.missing });
    for (const id of PREFLIGHT_CASES) {
      addCase(diagnostics, id, 'BLOCKED', 'Run against the explicit Cloud Development target', `Blocked before navigation/request: ${reason}`);
    }
    addCase(diagnostics, 'admin-authentication', 'BLOCKED', 'Admin test account supplied through environment or secret store', `No login request was sent. ${authBlockers.join(' ')}`, { missingVariables: [...targetResolution.missing, ...missingCredentials] });
    addCase(diagnostics, 'catalog-lifecycle', 'BLOCKED', 'Authenticated Admin session before any catalog write', 'Cloud preflight could not run; no catalog write was sent.');
    await attachDiagnostics(testInfo, diagnostics);
    test.skip(true, `BLOCKED: ${reason}`);
    return;
  }

  const { targets } = targetResolution;
  const appApiConfiguration = verifyConfiguredAppApiUrls(process.env, targets.apiOrigin);
  addCase(diagnostics, 'deployed-api-base-urls', appApiConfiguration.matches ? 'PASS' : 'BLOCKED', 'Netlify Customer NEXT_PUBLIC_API_BASE_URL and Admin API_BASE_URL match the explicit Hostless Dev API', appApiConfiguration.matches ? 'Both site API base URL confirmations match the explicit Hostless Dev origin.' : appApiConfiguration.blockers.join(' '), {
    expectedApiOrigin: targets.apiOrigin,
    missingVariables: appApiConfiguration.missing,
  });
  const browser = await chromium.launch({ headless: true }).catch(async () => null);
  if (!browser) {
    const reason = 'Chromium could not start in this workspace; install the Playwright Chromium browser before running the Cloud suite.';
    for (const id of PREFLIGHT_CASES.filter((caseId) => caseId !== 'deployed-api-base-urls')) {
      addCase(diagnostics, id, 'BLOCKED', 'Playwright browser-based Cloud preflight', reason);
    }
    addCase(diagnostics, 'admin-authentication', 'BLOCKED', 'Admin login, refresh, reload, and logout through the browser', reason);
    addCase(diagnostics, 'catalog-lifecycle', 'BLOCKED', 'Catalog lifecycle after browser preflight and authentication', reason);
    await attachDiagnostics(testInfo, diagnostics);
    test.skip(true, `BLOCKED: ${reason}`);
    return;
  }

  const context = await browser.newContext();
  const customerPage = await context.newPage();
  const adminPage = await context.newPage();
  attachPageDiagnostics(customerPage, 'customer', diagnostics, sensitiveValues);
  attachPageDiagnostics(adminPage, 'admin', diagnostics, sensitiveValues);

  const apiRequest = await playwrightRequest.newContext();
  let authenticated = false;
  let bffTargetVerified = false;
  let catalogReady;
  let logoutAttempted = false;
  let stopReason = '';

  async function verifyLogoutAndRouteProtection() {
    logoutAttempted = true;
    const cookiesBeforeLogout = await context.cookies(`${targets.adminOrigin}/api/v1/admin`);
    const hadSessionCookies = cookiesBeforeLogout.some((cookie) => COOKIE_NAMES.includes(cookie.name));

    if (!hadSessionCookies) {
      addCase(diagnostics, 'admin-logout', 'BLOCKED', 'Revoke an authenticated Admin refresh-token family through the BFF', 'No Admin auth cookies were present, so authenticated logout could not be exercised.');
    } else {
      await adminPage.goto(targets.adminOrigin, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => undefined);
      const logoutResponse = await adminPage.evaluate(async () => {
        const response = await globalThis.fetch('/api/v1/admin/auth/logout', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        let payload = null;
        try { payload = await response.json(); } catch { /* status remains useful */ }
        return { status: response.status, payload };
      }).catch(() => ({ status: null, payload: null }));
      const cookiesAfterLogout = await context.cookies(`${targets.adminOrigin}/api/v1/admin`);
      const remainingAuthCookies = cookiesAfterLogout.filter((cookie) => COOKIE_NAMES.includes(cookie.name)).length;
      const logoutPassed = logoutResponse.status === 200 && remainingAuthCookies === 0;
      addCase(diagnostics, 'admin-logout', logoutPassed ? 'PASS' : 'FAIL', 'BFF logout returns 200 and clears both auth cookies', `HTTP ${logoutResponse.status ?? 'no response'}; auth cookies remaining=${remainingAuthCookies}`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/logout`, httpStatus: logoutResponse.status ?? undefined, code: problemCode(logoutResponse.payload),
      });
    }

    let protectedAfterLogout = false;
    try {
      await adminPage.goto(`${targets.adminOrigin}/products`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await adminPage.waitForURL((url) => url.origin === targets.adminOrigin && url.pathname === '/login', { timeout: 12_000 }).catch(() => undefined);
      const finalUrl = new URL(adminPage.url());
      protectedAfterLogout = finalUrl.origin === targets.adminOrigin && finalUrl.pathname === '/login';
    } catch { /* represented in the case status */ }
    addCase(diagnostics, 'admin-route-protection-after-logout', protectedAfterLogout ? 'PASS' : 'FAIL', 'After logout, Admin /products redirects to /login', `Protected route rejected after logout=${protectedAfterLogout}`, { url: `${targets.adminOrigin}/products` });
  }

  try {
    const readinessUrl = apiEndpoint(targets.apiBaseUrl, 'health/ready');
    try {
      const { response, payload } = await getJson(apiRequest, readinessUrl);
      const readiness = payload?.data ?? payload;
      const databaseAvailable = readiness?.dependencies?.postgresql === 'available';
      const ready = response.ok() && readiness?.status === 'ready' && databaseAvailable;
      addCase(diagnostics, 'api-readiness', ready ? 'PASS' : 'FAIL', 'HTTP 200, ready status, and PostgreSQL available', `HTTP ${response.status()}; status=${readiness?.status ?? 'unknown'}; PostgreSQL=${databaseAvailable ? 'available' : 'not confirmed'}`, {
        url: safeUrl(readinessUrl), httpStatus: response.status(), code: problemCode(payload),
      });
    } catch {
      addCase(diagnostics, 'api-readiness', 'FAIL', 'HTTP 200, ready status, and PostgreSQL available', 'Request failed before a valid response was received.', { url: safeUrl(readinessUrl) });
    }

    const listingUrl = apiEndpoint(targets.apiBaseUrl, 'products?page=1&pageSize=1');
    try {
      const { response, payload } = await getJson(apiRequest, listingUrl);
      const total = payload?.meta?.total;
      const validListing = response.status() === 200 && Array.isArray(payload?.data) && Number.isInteger(total);
      addCase(diagnostics, 'public-product-listing', validListing ? 'PASS' : 'FAIL', 'HTTP 200 with the public listing envelope', `HTTP ${response.status()}; total=${Number.isInteger(total) ? total : 'unknown'}`, {
        url: safeUrl(listingUrl), httpStatus: response.status(), code: problemCode(payload),
      });
    } catch {
      addCase(diagnostics, 'public-product-listing', 'FAIL', 'HTTP 200 with the public listing envelope', 'Request failed before a valid response was received.', { url: safeUrl(listingUrl) });
    }

    let customerNavigation;
    try {
      const customerUrl = `${targets.customerOrigin}/products`;
      const response = await customerPage.goto(customerUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      const finalOrigin = new URL(customerPage.url()).origin;
      const headingVisible = await customerPage.getByRole('heading', { name: 'Tìm món đồ hợp gu.' }).count().then((count) => count > 0).catch(() => false);
      customerNavigation = { response, finalOrigin, headingVisible };
      const passed = response?.status() === 200 && finalOrigin === targets.customerOrigin && headingVisible;
      addCase(diagnostics, 'customer-products-page', passed ? 'PASS' : 'FAIL', 'Customer dev /products returns 200 on its configured origin and renders the catalog heading', `HTTP ${response?.status() ?? 'no response'}; final origin matches=${finalOrigin === targets.customerOrigin}; catalog heading=${headingVisible}`, {
        url: safeUrl(customerUrl), httpStatus: response?.status(),
      });
    } catch {
      addCase(diagnostics, 'customer-products-page', 'FAIL', 'Customer dev /products returns 200 on its configured origin', 'Navigation failed or redirected away from the configured Customer origin.', { url: `${targets.customerOrigin}/products` });
    }

    const browserApiUrl = apiEndpoint(targets.apiBaseUrl, 'products?page=1&pageSize=1');
    if (customerNavigation?.response?.status() === 200 && customerNavigation.finalOrigin === targets.customerOrigin) {
      const browserResult = await customerPage.evaluate(async (url) => {
        try {
          const response = await globalThis.fetch(url, { method: 'GET', credentials: 'omit', cache: 'no-store' });
          let payload = null;
          try { payload = await response.json(); } catch { /* status and origin remain useful diagnostics */ }
          return {
            status: response.status,
            origin: new URL(response.url).origin,
            total: Number.isInteger(payload?.meta?.total) ? payload.meta.total : null,
            code: typeof payload?.code === 'string' ? payload.code : null,
          };
        } catch (error) {
          return { status: null, origin: null, errorType: error instanceof Error ? error.name : 'Error' };
        }
      }, browserApiUrl).catch(() => ({ status: null, origin: null, errorType: 'BrowserEvaluationFailed' }));
      const passed = browserResult.status === 200 && browserResult.origin === targets.apiOrigin;
      addCase(diagnostics, 'customer-browser-cors', passed ? 'PASS' : 'FAIL', 'Browser GET to the configured Hostless Dev API succeeds without CORS errors', `HTTP ${browserResult.status ?? 'no response'}; API origin matches=${browserResult.origin === targets.apiOrigin}; error=${browserResult.errorType ?? 'none'}`, {
        url: safeUrl(browserApiUrl), httpStatus: browserResult.status ?? undefined, code: browserResult.code,
      });
      addCase(diagnostics, 'hostless-dev-api-target', passed ? 'PASS' : 'FAIL', `Browser API request origin equals configured Hostless Dev origin ${targets.apiOrigin}`, `Observed API origin=${browserResult.origin ?? 'no response'}`, {
        url: safeUrl(browserApiUrl), httpStatus: browserResult.status ?? undefined, code: browserResult.code,
      });
    } else {
      addCase(diagnostics, 'customer-browser-cors', 'BLOCKED', 'Browser GET to the configured Hostless Dev API succeeds without CORS errors', 'Customer /products did not load on the configured dev origin; browser CORS check was not sent.', { url: safeUrl(browserApiUrl) });
      addCase(diagnostics, 'hostless-dev-api-target', 'BLOCKED', 'Browser API request origin equals the configured Hostless Dev origin', 'Customer navigation did not pass its origin check; request target was not verified.', { url: safeUrl(browserApiUrl) });
    }

    const adminLoginUrl = `${targets.adminOrigin}/login`;
    try {
      const response = await adminPage.goto(adminLoginUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      const finalOrigin = new URL(adminPage.url()).origin;
      const headingVisible = await adminPage.getByRole('heading', { name: 'Chào bạn.' }).count().then((count) => count > 0).catch(() => false);
      const passed = response?.status() === 200 && finalOrigin === targets.adminOrigin && headingVisible;
      addCase(diagnostics, 'admin-login-page', passed ? 'PASS' : 'FAIL', 'Admin dev /login returns 200 on its configured origin and renders the login form', `HTTP ${response?.status() ?? 'no response'}; final origin matches=${finalOrigin === targets.adminOrigin}; login heading=${headingVisible}`, {
        url: safeUrl(adminLoginUrl), httpStatus: response?.status(),
      });
    } catch {
      addCase(diagnostics, 'admin-login-page', 'FAIL', 'Admin dev /login returns 200 on its configured origin', 'Navigation failed or redirected away from the configured Admin origin.', { url: adminLoginUrl });
    }

    const bffMeUrl = `${targets.adminOrigin}/api/v1/admin/auth/me`;
    try {
      const { response, payload } = await getJson(apiRequest, bffMeUrl);
      const passed = response.status() === 401 && problemCode(payload) === 'UNAUTHORIZED';
      addCase(diagnostics, 'admin-bff-availability', passed ? 'PASS' : 'FAIL', 'Unauthenticated same-origin BFF /me responds 401 UNAUTHORIZED', `HTTP ${response.status()}; code=${problemCode(payload) ?? 'none'}`, {
        url: safeUrl(bffMeUrl), httpStatus: response.status(), code: problemCode(payload),
      });
    } catch {
      addCase(diagnostics, 'admin-bff-availability', 'FAIL', 'Unauthenticated same-origin BFF /me responds 401 UNAUTHORIZED', 'BFF request failed before a valid response was received.', { url: safeUrl(bffMeUrl) });
    }

    const anonymousContext = await browser.newContext();
    const anonymousPage = await anonymousContext.newPage();
    attachPageDiagnostics(anonymousPage, 'admin-anonymous-route', diagnostics, sensitiveValues);
    const protectedUrl = `${targets.adminOrigin}/products`;
    try {
      const response = await anonymousPage.goto(protectedUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await anonymousPage.waitForURL((url) => url.origin === targets.adminOrigin && url.pathname === '/login', { timeout: 12_000 }).catch(() => undefined);
      const finalUrl = new URL(anonymousPage.url());
      const passed = finalUrl.origin === targets.adminOrigin && finalUrl.pathname === '/login';
      addCase(diagnostics, 'admin-route-protection', passed ? 'PASS' : 'FAIL', 'Anonymous visit to Admin /products redirects to same-origin /login', `HTTP ${response?.status() ?? 'no response'}; final path=${finalUrl.pathname}; final origin matches=${finalUrl.origin === targets.adminOrigin}`, {
        url: safeUrl(protectedUrl), httpStatus: response?.status(),
      });
    } catch {
      addCase(diagnostics, 'admin-route-protection', 'FAIL', 'Anonymous visit to Admin /products redirects to same-origin /login', 'Protected-route navigation failed or left the configured Admin origin.', { url: safeUrl(protectedUrl) });
    }
    await anonymousContext.close();

    const preflightRecords = diagnostics.cases.filter((item) => PREFLIGHT_CASES.includes(item.id));
    const preflightPassed = preflightRecords.length === PREFLIGHT_CASES.length && preflightRecords.every((item) => item.status === 'PASS');
    if (!preflightPassed) {
      const preflightFailed = preflightRecords.some((item) => item.status === 'FAIL');
      const missingCredentials = missingAdminCredentialVariables(process.env);
      stopReason = preflightFailed
        ? 'One or more Cloud Development preflight checks failed; authentication and catalog writes were not attempted.'
        : 'Cloud Development preflight is blocked by missing or unverified deployment configuration; authentication and catalog writes were not attempted.';
      addCase(diagnostics, 'admin-authentication', 'BLOCKED', 'Admin auth only after all preflight cases pass', `${stopReason}${missingCredentials.length ? ` Missing ${missingCredentials.join(' and ')}.` : ''}`, {
        missingVariables: missingCredentials,
      });
      addCase(diagnostics, 'catalog-lifecycle', 'BLOCKED', 'Authenticated Admin session and complete preflight before any catalog write', stopReason);
      await attachDiagnostics(testInfo, diagnostics);
      if (!preflightFailed) {
        test.skip(true, `BLOCKED: ${stopReason}`);
        return;
      }
      throw new Error('Cloud Development preflight failed; see the sanitized cloud-e2e-diagnostics.json attachment.');
    }

    const missingCredentials = missingAdminCredentialVariables(process.env);
    if (missingCredentials.length > 0) {
      const reason = `Missing ${missingCredentials.join(' and ')}; provide the test Admin account through environment variables or secret store.`;
      addCase(diagnostics, 'admin-authentication', 'BLOCKED', 'Admin account supplied through environment or secret store', reason, { missingVariables: missingCredentials });
      addCase(diagnostics, 'catalog-lifecycle', 'BLOCKED', 'Authenticated Admin session before any catalog write', 'Admin credentials are not available; no catalog write was sent.');
      await attachDiagnostics(testInfo, diagnostics);
      test.skip(true, `BLOCKED: ${reason}`);
      return;
    }

    const authEmail = process.env.E2E_CLOUD_ADMIN_EMAIL;
    const authPassword = process.env.E2E_CLOUD_ADMIN_PASSWORD;
    let loginStatus;
    let loginCode;
    let loginResponseHasNoTokens = false;
    try {
      await adminPage.getByLabel('Email').fill(authEmail);
      await adminPage.getByLabel('Mật khẩu').fill(authPassword);
      const loginResponsePromise = adminPage.waitForResponse((response) => response.url() === `${targets.adminOrigin}/api/v1/admin/auth/login`);
      await adminPage.getByRole('button', { name: 'Đăng nhập' }).click();
      const loginResponse = await loginResponsePromise;
      loginStatus = loginResponse.status();
      const payload = await responsePayload(loginResponse);
      loginCode = problemCode(payload);
      loginResponseHasNoTokens = !hasTokenFields(payload);
      const loggedInUrl = await adminPage.waitForURL((url) => url.origin === targets.adminOrigin && url.pathname !== '/login', { timeout: 20_000 }).then(() => true).catch(() => false);
      authenticated = loginStatus === 200 && loggedInUrl && Boolean(payload?.data?.user) && loginResponseHasNoTokens;
      addCase(diagnostics, 'admin-login', authenticated ? 'PASS' : 'FAIL', 'Admin UI login returns 200, establishes session cookies, and returns no token fields to JavaScript', `HTTP ${loginStatus}; UI navigated=${loggedInUrl}; token fields returned=${!loginResponseHasNoTokens}`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/login`, httpStatus: loginStatus, code: loginCode,
      });
    } catch {
      addCase(diagnostics, 'admin-login', 'FAIL', 'Admin UI login returns 200 and establishes an authenticated session', `Login did not complete; HTTP ${loginStatus ?? 'no response'}; code=${loginCode ?? 'none'}`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/login`, httpStatus: loginStatus, code: loginCode,
      });
    }

    if (!authenticated) {
      addCase(diagnostics, 'admin-cookie-policy', 'BLOCKED', 'Inspect cookies after a successful login', 'Admin login did not establish an authenticated session.');
      addCase(diagnostics, 'admin-refresh-rotation', 'BLOCKED', 'Rotate the refresh cookie through the same-origin BFF', 'Admin login did not establish an authenticated session.');
      addCase(diagnostics, 'admin-reload-session', 'BLOCKED', 'Reload Admin and retain the authenticated session', 'Admin login did not establish an authenticated session.');
      addCase(diagnostics, 'catalog-lifecycle', 'BLOCKED', 'Authenticated Admin session before any catalog write', 'Admin login failed; no catalog write was sent.');
      await verifyLogoutAndRouteProtection();
      await attachDiagnostics(testInfo, diagnostics);
      throw new Error('Admin authentication failed; catalog writes were not attempted. See sanitized diagnostics.');
    }

    let directAuthStatus;
    let directAuthCode;
    let bffMeStatus;
    let bffMeCode;
    try {
      // Compare the Admin BFF identity with a read-only session against the explicitly validated Hostless Dev API.
      // The access/refresh values are held only in this function's memory and never added to diagnostics.
      const directLogin = await apiRequest.post(apiEndpoint(targets.apiBaseUrl, 'admin/auth/login'), {
        data: { email: authEmail, password: authPassword },
        timeout: 20_000,
        failOnStatusCode: false,
      });
      directAuthStatus = directLogin.status();
      const directLoginPayload = await responsePayload(directLogin);
      directAuthCode = problemCode(directLoginPayload);
      const directAccessToken = directLoginPayload?.data?.accessToken;
      const directIdentityResponse = typeof directAccessToken === 'string'
        ? await apiRequest.get(apiEndpoint(targets.apiBaseUrl, 'admin/auth/me'), {
          headers: { authorization: `Bearer ${directAccessToken}` },
          timeout: 20_000,
          failOnStatusCode: false,
        })
        : null;
      const directIdentity = directIdentityResponse ? await responsePayload(directIdentityResponse) : null;
      const bffIdentityResponse = await adminPage.evaluate(async () => {
        const response = await globalThis.fetch('/api/v1/admin/auth/me', { credentials: 'same-origin', cache: 'no-store' });
        let payload = null;
        try { payload = await response.json(); } catch { /* status remains useful */ }
        return { status: response.status, payload };
      });
      bffMeStatus = bffIdentityResponse.status;
      bffMeCode = problemCode(bffIdentityResponse.payload);
      const directUser = directIdentity?.data?.user;
      const bffUser = bffIdentityResponse.payload?.data?.user;
      const directPermissions = directIdentity?.data?.permissions;
      const bffPermissions = bffIdentityResponse.payload?.data?.permissions;
      const permissionsMatch = Array.isArray(directPermissions)
        && Array.isArray(bffPermissions)
        && JSON.stringify([...directPermissions].sort()) === JSON.stringify([...bffPermissions].sort());
      bffTargetVerified = directAuthStatus === 200
        && directIdentityResponse?.status() === 200
        && bffMeStatus === 200
        && typeof directUser?.id === 'string'
        && directUser.id === bffUser?.id
        && permissionsMatch;
      addCase(diagnostics, 'admin-bff-hostless-target-consistency', bffTargetVerified ? 'PASS' : 'FAIL', 'Authenticated Admin BFF identity and permissions match a read-only session against the explicit Hostless Dev API', `Direct Hostless login HTTP ${directAuthStatus ?? 'no response'}; direct /me HTTP ${directIdentityResponse?.status() ?? 'not called'}; BFF /me HTTP ${bffMeStatus ?? 'no response'}; user and permissions match=${bffTargetVerified}`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/me`, httpStatus: bffMeStatus, code: bffMeCode ?? directAuthCode,
        apiUrl: safeUrl(apiEndpoint(targets.apiBaseUrl, 'admin/auth/me')),
      });
    } catch {
      addCase(diagnostics, 'admin-bff-hostless-target-consistency', 'FAIL', 'Authenticated Admin BFF identity matches the explicit Hostless Dev API', `Direct Hostless login HTTP ${directAuthStatus ?? 'no response'}; BFF /me HTTP ${bffMeStatus ?? 'no response'}; identity comparison failed.`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/me`, httpStatus: bffMeStatus, code: bffMeCode ?? directAuthCode,
        apiUrl: safeUrl(apiEndpoint(targets.apiBaseUrl, 'admin/auth/me')),
      });
    }

    const initialCookies = await context.cookies(`${targets.adminOrigin}/api/v1/admin`);
    const initialPolicy = cookiePolicy(initialCookies);
    addCase(diagnostics, 'admin-cookie-policy', initialPolicy.requiredCookiesPresent && initialPolicy.attributesValid ? 'PASS' : 'FAIL', 'Both Admin cookies are HttpOnly, Secure, SameSite=Lax, path=/api/v1/admin', JSON.stringify(initialPolicy.metadata));

    let refreshPassed = false;
    const oldRefreshValue = initialCookies.find((cookie) => cookie.name === 'pod_admin_refresh')?.value;
    let refreshStatus;
    let refreshCode;
    try {
      const refreshResult = await adminPage.evaluate(async () => {
        const response = await globalThis.fetch('/api/v1/admin/auth/refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        let payload = null;
        try { payload = await response.json(); } catch { /* status remains useful */ }
        return { status: response.status, payload };
      });
      refreshStatus = refreshResult.status;
      refreshCode = problemCode(refreshResult.payload);
      const refreshedCookies = await context.cookies(`${targets.adminOrigin}/api/v1/admin`);
      const newRefreshValue = refreshedCookies.find((cookie) => cookie.name === 'pod_admin_refresh')?.value;
      refreshPassed = refreshStatus === 200 && Boolean(newRefreshValue) && newRefreshValue !== oldRefreshValue && !hasTokenFields(refreshResult.payload);
      addCase(diagnostics, 'admin-refresh-rotation', refreshPassed ? 'PASS' : 'FAIL', 'BFF refresh returns 200 and rotates the HttpOnly refresh cookie without exposing token fields', `HTTP ${refreshStatus}; cookie rotated=${Boolean(newRefreshValue && newRefreshValue !== oldRefreshValue)}; token fields returned=${hasTokenFields(refreshResult.payload)}`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/refresh`, httpStatus: refreshStatus, code: refreshCode,
      });
    } catch {
      addCase(diagnostics, 'admin-refresh-rotation', 'FAIL', 'BFF refresh returns 200 and rotates the HttpOnly refresh cookie', `Refresh did not complete; HTTP ${refreshStatus ?? 'no response'}; code=${refreshCode ?? 'none'}`, {
        url: `${targets.adminOrigin}/api/v1/admin/auth/refresh`, httpStatus: refreshStatus, code: refreshCode,
      });
    }

    let reloadPassed = false;
    try {
      await adminPage.goto(targets.adminOrigin, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await adminPage.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
      const stillOnAdminOrigin = new URL(adminPage.url()).origin === targets.adminOrigin;
      const protectedNavVisible = await adminPage.getByRole('link', { name: 'Loại sản phẩm' }).count().then((count) => count > 0).catch(() => false);
      reloadPassed = stillOnAdminOrigin && protectedNavVisible;
      addCase(diagnostics, 'admin-reload-session', reloadPassed ? 'PASS' : 'FAIL', 'Reload retains the authenticated Admin shell on the configured origin', `Origin matches=${stillOnAdminOrigin}; protected navigation visible=${protectedNavVisible}`, {
        url: `${targets.adminOrigin}/`,
      });
    } catch {
      addCase(diagnostics, 'admin-reload-session', 'FAIL', 'Reload retains the authenticated Admin shell on the configured origin', 'Admin reload failed or the session redirected to login.', { url: `${targets.adminOrigin}/` });
    }

    catalogReady = authenticated
      && bffTargetVerified
      && initialPolicy.requiredCookiesPresent
      && initialPolicy.attributesValid
      && refreshPassed
      && reloadPassed;
    if (!catalogReady) {
      addCase(diagnostics, 'catalog-lifecycle', 'BLOCKED', 'Catalog writes only after login, Hostless BFF target parity, cookie policy, refresh, and reload all pass', 'An Admin authentication or BFF target gate failed; no catalog write was sent.');
      await verifyLogoutAndRouteProtection();
      await attachDiagnostics(testInfo, diagnostics);
      throw new Error('Admin session security checks did not all pass; catalog writes were not attempted.');
    }

    const runId = `${Date.now().toString(36)}${randomBytes(5).toString('hex')}`.toLowerCase();
    const metadataCode = `e2e_dev_${runId}`;
    const productTypeCode = `e2e_dev_${runId}`;
    const categorySlug = `e2e-dev-${runId}-category`;
    const productSlug = `e2e-dev-${runId}-product`;
    const metadataName = `E2E_DEV_${runId}_metadata`;
    const productTypeName = `E2E_DEV_${runId}_type`;
    const categoryName = `E2E_DEV_${runId}_category`;
    const productName = `E2E_DEV_${runId}_product`;
    let productId;
    let productStatus = 'not-created';
    let metadataId;
    let productTypeId;
    let categoryId;
    let variantIds = [];

    async function adminApi(method, path, body) {
      return adminPage.evaluate(async ({ requestMethod, requestPath, requestBody }) => {
        const response = await globalThis.fetch(`/api/v1/admin/${requestPath}`, {
          method: requestMethod,
          headers: requestBody === undefined ? {} : { 'content-type': 'application/json' },
          ...(requestBody === undefined ? {} : { body: JSON.stringify(requestBody) }),
          credentials: 'same-origin',
          cache: 'no-store',
        });
        let payload = null;
        try { payload = await response.json(); } catch { /* retain status when body is not JSON */ }
        return { status: response.status, payload };
      }, { requestMethod: method, requestPath: path, requestBody: body });
    }

    async function publicApi(path) {
      return getJson(apiRequest, apiEndpoint(targets.apiBaseUrl, path));
    }

    async function executeCatalogStep(id, expected, method, path, body, validate) {
      const targetUrl = `${targets.adminOrigin}/api/v1/admin/${path}`;
      try {
        const result = await adminApi(method, path, body);
        const createsResource = method === 'POST' && [
          'catalog/metadata',
          'catalog/product-types',
          'catalog/categories',
          'catalog/products',
        ].includes(path);
        const expectedStatus = createsResource ? 201 : 200;
        const passed = result.status === expectedStatus
          && validate(result.payload);
        addCase(diagnostics, id, passed ? 'PASS' : 'FAIL', expected, `HTTP ${result.status}; code=${problemCode(result.payload) ?? 'none'}`, {
          url: safeUrl(targetUrl), httpStatus: result.status, code: problemCode(result.payload),
        });
        return passed ? result.payload?.data : null;
      } catch {
        addCase(diagnostics, id, 'FAIL', expected, 'BFF request failed before a valid response was received.', { url: safeUrl(targetUrl) });
        return null;
      }
    }

    const metadata = await executeCatalogStep(
      'catalog-create-metadata',
      'Create an E2E_DEV_ metadata definition through authenticated Admin BFF',
      'POST',
      'catalog/metadata',
      { code: metadataCode, name: metadataName, dataType: 'text', config: { schemaVersion: 1, required: true, minLength: 3, maxLength: 120 } },
      (payload) => typeof payload?.id === 'string' && payload?.code === metadataCode,
    );
    metadataId = metadata?.id;
    if (metadataId) diagnostics.createdResources.push({ type: 'metadata', id: metadataId, status: 'active', name: metadataName });

    if (metadataId) {
      const productType = await executeCatalogStep(
        'catalog-create-product-type',
        'Create Product Type referencing the test metadata',
        'POST',
        'catalog/product-types',
        { code: productTypeCode, name: productTypeName, defaultMetadata: { schemaVersion: 1, fields: [metadataCode] } },
        (payload) => typeof payload?.id === 'string' && payload?.defaultMetadata?.fields?.includes(metadataCode),
      );
      productTypeId = productType?.id;
      if (productTypeId) diagnostics.createdResources.push({ type: 'product-type', id: productTypeId, status: 'active', name: productTypeName });
    } else {
      addCase(diagnostics, 'catalog-create-product-type', 'BLOCKED', 'Create Product Type after metadata succeeds', 'Metadata creation failed; dependent write was not sent.');
    }

    if (productTypeId) {
      const category = await executeCatalogStep(
        'catalog-create-category',
        'Create an active E2E_DEV_ category',
        'POST',
        'catalog/categories',
        { name: categoryName, slug: categorySlug, status: 'ACTIVE' },
        (payload) => typeof payload?.id === 'string' && payload?.slug === categorySlug && payload?.status === 'ACTIVE',
      );
      categoryId = category?.id;
      if (categoryId) diagnostics.createdResources.push({ type: 'category', id: categoryId, status: 'ACTIVE', name: categoryName, slug: categorySlug });
    } else {
      addCase(diagnostics, 'catalog-create-category', 'BLOCKED', 'Create category after Product Type succeeds', 'Product Type creation failed; dependent write was not sent.');
    }

    if (productTypeId && categoryId) {
      const product = await executeCatalogStep(
        'catalog-create-draft-product-and-variants',
        'Create a DRAFT product with two variants and distinct prices',
        'POST',
        'catalog/products',
        {
          productTypeId,
          name: productName,
          slug: productSlug,
          description: `Automated Cloud Development catalog test ${runId}`,
          metadata: { [metadataCode]: 'E2E_DEV cotton canvas' },
          optionConfig: { schemaVersion: 1, options: [{ code: 'size', label: 'Size', values: ['Small', 'Large'], required: true }] },
          categories: [{ categoryId, isPrimary: true }],
          variants: [
            { sku: `E2E_DEV-${runId}-S`, optionValues: { size: 'Small' }, price: '129000', currency: 'VND', isDefault: true },
            { sku: `E2E_DEV-${runId}-L`, optionValues: { size: 'Large' }, price: '249000', currency: 'VND', isDefault: false },
          ],
        },
        (payload) => payload?.product?.status === 'DRAFT' && Array.isArray(payload?.variants) && payload.variants.length === 2,
      );
      productId = product?.product?.id;
      productStatus = product?.product?.status ?? 'unknown';
      variantIds = Array.isArray(product?.variants) ? product.variants.map((variant) => variant.id).filter((id) => typeof id === 'string') : [];
      if (productId) diagnostics.createdResources.push({ type: 'product', id: productId, status: productStatus, name: productName, slug: productSlug });
      for (const variant of product?.variants ?? []) {
        diagnostics.createdResources.push({ type: 'variant', id: variant.id, status: variant.status, sku: variant.sku, price: variant.price });
      }
    } else {
      addCase(diagnostics, 'catalog-create-draft-product-and-variants', 'BLOCKED', 'Create draft product after Product Type and Category succeed', 'A prerequisite taxonomy creation failed; product write was not sent.');
    }

    if (productId && productStatus === 'DRAFT' && variantIds.length === 2) {
      const draftListing = await publicApi(`products?page=1&pageSize=100&search=${encodeURIComponent(productName)}`).catch(() => null);
      const listingHidden = draftListing?.response.status() === 200 && draftListing.payload?.meta?.total === 0;
      const draftDetail = await publicApi(`products/${encodeURIComponent(productSlug)}`).catch(() => null);
      const detailHidden = draftDetail?.response.status() === 404;
      let customerDraftHidden = false;
      try {
        await customerPage.goto(`${targets.customerOrigin}/products`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        customerDraftHidden = await customerPage.getByText(productName, { exact: false }).count() === 0;
      } catch { /* captured as a failed assertion below */ }
      const passed = listingHidden && detailHidden && customerDraftHidden;
      addCase(diagnostics, 'catalog-draft-not-public', passed ? 'PASS' : 'FAIL', 'Draft product is absent from public API listing/detail and Customer /products', `Listing HTTP ${draftListing?.response.status() ?? 'no response'} total=${draftListing?.payload?.meta?.total ?? 'unknown'}; detail HTTP ${draftDetail?.response.status() ?? 'no response'}; Customer hidden=${customerDraftHidden}`, {
        url: `${targets.customerOrigin}/products`, httpStatus: draftListing?.response.status(), code: problemCode(draftDetail?.payload),
      });
    } else {
      addCase(diagnostics, 'catalog-draft-not-public', 'BLOCKED', 'Verify DRAFT product is hidden before publish', 'Product was not created in DRAFT with two variants.');
    }

    if (productId && productStatus === 'DRAFT' && variantIds.length === 2) {
      const checklist = await executeCatalogStep(
        'catalog-publish-checklist',
        'Publish checklist reports publishable=true',
        'GET',
        `catalog/products/${productId}/publish-checklist`,
        undefined,
        (payload) => payload?.publishable === true,
      );
      if (checklist?.publishable === true) {
        const published = await executeCatalogStep(
          'catalog-publish-product',
          'Publish test product and transition status to ACTIVE',
          'POST',
          `catalog/products/${productId}/publish`,
          undefined,
          (payload) => payload?.product?.status === 'ACTIVE',
        );
        if (published?.product?.status === 'ACTIVE') {
          productStatus = 'ACTIVE';
          diagnostics.createdResources.find((item) => item.type === 'product').status = 'ACTIVE';
        }
      } else {
        addCase(diagnostics, 'catalog-publish-product', 'BLOCKED', 'Publish after checklist reports publishable=true', 'Publish checklist failed or marked the product unpublishable; publish request was not sent.');
      }
    } else {
      addCase(diagnostics, 'catalog-publish-checklist', 'BLOCKED', 'Get the publish checklist for a valid draft product', 'Product draft prerequisite did not pass.');
      addCase(diagnostics, 'catalog-publish-product', 'BLOCKED', 'Publish only after a passing checklist', 'Product draft prerequisite did not pass.');
    }

    if (productId && productStatus === 'ACTIVE') {
      const listing = await publicApi(`products?page=1&pageSize=100&search=${encodeURIComponent(productName)}`).catch(() => null);
      const publicItem = listing?.payload?.data?.find((item) => item.slug === productSlug);
      const detail = await publicApi(`products/${encodeURIComponent(productSlug)}`).catch(() => null);
      const product = detail?.payload?.data;
      const prices = new Set(product?.variants?.map((variant) => variant.price) ?? []);
      const apiPassed = listing?.response.status() === 200
        && publicItem?.slug === productSlug
        && detail?.response.status() === 200
        && product?.status === 'ACTIVE'
        && product?.variants?.length === 2
        && prices.has('129000.00')
        && prices.has('249000.00');
      addCase(diagnostics, 'catalog-published-api', apiPassed ? 'PASS' : 'FAIL', 'Published product appears in public listing/detail with two distinct variant prices', `Listing HTTP ${listing?.response.status() ?? 'no response'}; detail HTTP ${detail?.response.status() ?? 'no response'}; product found=${Boolean(publicItem)}; variants=${product?.variants?.length ?? 0}; prices verified=${prices.has('129000.00') && prices.has('249000.00')}`, {
        url: safeUrl(apiEndpoint(targets.apiBaseUrl, `products/${productSlug}`)), httpStatus: detail?.response.status(), code: problemCode(detail?.payload),
      });

      let customerDetailPassed = false;
      let customerRuntimeTargetConfirmed = false;
      let customerListingStatus;
      let customerDetailStatus;
      try {
        const customerListResponse = await customerPage.goto(`${targets.customerOrigin}/products`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        customerListingStatus = customerListResponse?.status();
        const listResponseOk = customerListResponse?.status() === 200 && new URL(customerPage.url()).origin === targets.customerOrigin;
        const cardVisible = await customerPage.getByRole('link', { name: new RegExp(productName) }).count() > 0;
        const customerDetailResponse = await customerPage.goto(`${targets.customerOrigin}/products/${productSlug}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        customerDetailStatus = customerDetailResponse?.status();
        const detailOriginMatches = customerDetailResponse?.status() === 200 && new URL(customerPage.url()).origin === targets.customerOrigin;
        const titleVisible = await customerPage.getByRole('heading', { name: productName }).count() > 0;
        const smallButton = customerPage.getByRole('button', { name: /Small/ });
        const largeButton = customerPage.getByRole('button', { name: /Large/ });
        const variantControlsVisible = await smallButton.count() > 0 && await largeButton.count() > 0;
        const price = customerPage.locator('p[aria-live="polite"]');
        if (variantControlsVisible) {
          await smallButton.click();
          const smallPrice = await price.textContent();
          const smallSkuVisible = await customerPage.getByText(`SKU: E2E_DEV-${runId}-S`, { exact: false }).count() > 0;
          await largeButton.click();
          const largePrice = await price.textContent();
          const largeSkuVisible = await customerPage.getByText(`SKU: E2E_DEV-${runId}-L`, { exact: false }).count() > 0;
          customerDetailPassed = listResponseOk && cardVisible && detailOriginMatches && titleVisible
            && /129[.,\s]?000/.test(smallPrice ?? '') && smallSkuVisible
            && /249[.,\s]?000/.test(largePrice ?? '') && largeSkuVisible;
        }
        customerRuntimeTargetConfirmed = listResponseOk && cardVisible && detailOriginMatches && titleVisible;
        addCase(diagnostics, 'catalog-customer-ui-variants', customerDetailPassed ? 'PASS' : 'FAIL', 'Customer Dev listing/detail shows the product and switching variants updates SKU and price', `Card=${cardVisible}; detail title=${titleVisible}; Small/Large controls=${variantControlsVisible}; selection values verified=${customerDetailPassed}`, {
          url: `${targets.customerOrigin}/products/${productSlug}`,
        });
      } catch {
        addCase(diagnostics, 'catalog-customer-ui-variants', 'FAIL', 'Customer Dev listing/detail shows the product and variant selection works', 'Customer navigation or variant interaction failed; see sanitized browser diagnostics.', {
          url: `${targets.customerOrigin}/products/${productSlug}`,
        });
      }
      addCase(diagnostics, 'customer-runtime-api-target', customerRuntimeTargetConfirmed ? 'PASS' : 'FAIL', 'Unique product created through the authenticated Hostless Dev/Admin path is returned by the Customer Dev deployment', `Customer listing HTTP ${customerListingStatus ?? 'no response'}; detail HTTP ${customerDetailStatus ?? 'no response'}; cross-environment product match=${customerRuntimeTargetConfirmed}`, {
        url: `${targets.customerOrigin}/products/${productSlug}`,
        httpStatus: customerDetailStatus,
      });

      const unpublished = await executeCatalogStep(
        'catalog-unpublish-product',
        'Unpublish test product and transition status back to DRAFT',
        'POST',
        `catalog/products/${productId}/unpublish`,
        undefined,
        (payload) => payload?.product?.status === 'DRAFT',
      );
      if (unpublished?.product?.status === 'DRAFT') {
        productStatus = 'DRAFT';
        diagnostics.createdResources.find((item) => item.type === 'product').status = 'DRAFT';
      }

      const hiddenAfterUnpublish = await publicApi(`products/${encodeURIComponent(productSlug)}`).catch(() => null);
      let customerHidden = false;
      try {
        await customerPage.goto(`${targets.customerOrigin}/products`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        customerHidden = await customerPage.getByText(productName, { exact: false }).count() === 0;
      } catch { /* captured as a failed assertion below */ }
      const unpublishVerified = productStatus === 'DRAFT' && hiddenAfterUnpublish?.response.status() === 404 && customerHidden;
      addCase(diagnostics, 'catalog-unpublish-not-public', unpublishVerified ? 'PASS' : 'FAIL', 'Unpublished product is DRAFT and absent from public detail and Customer listing', `Status=${productStatus}; public detail HTTP ${hiddenAfterUnpublish?.response.status() ?? 'no response'}; Customer hidden=${customerHidden}`, {
        url: `${targets.customerOrigin}/products`, httpStatus: hiddenAfterUnpublish?.response.status(), code: problemCode(hiddenAfterUnpublish?.payload),
      });
    } else {
      addCase(diagnostics, 'catalog-published-api', 'BLOCKED', 'Verify published product through public APIs', 'Product did not reach ACTIVE; public publish checks were not sent.');
      addCase(diagnostics, 'catalog-customer-ui-variants', 'BLOCKED', 'Verify Customer listing/detail and variant switching', 'Product did not reach ACTIVE; Customer detail checks were not sent.');
      addCase(diagnostics, 'customer-runtime-api-target', 'BLOCKED', 'Confirm the Customer Dev deployment reads the Hostless Dev catalog', 'Product did not reach ACTIVE; cross-environment data parity was not checked.');
      addCase(diagnostics, 'catalog-unpublish-product', 'BLOCKED', 'Unpublish the published test product', 'Product did not reach ACTIVE; unpublish request was not sent.');
      addCase(diagnostics, 'catalog-unpublish-not-public', 'BLOCKED', 'Verify unpublishing hides the product', 'Product did not reach ACTIVE; public visibility recheck was not sent.');
    }

    addCase(diagnostics, 'catalog-lifecycle', diagnostics.cases.filter((item) => (item.id.startsWith('catalog-') || item.id === 'customer-runtime-api-target') && item.id !== 'catalog-lifecycle').every((item) => item.status === 'PASS') ? 'PASS' : 'FAIL', 'Complete Product Type → Metadata → Category → draft product/two variants → publish → Customer variant selection → unpublish', `Final product status=${productStatus}; created resources=${diagnostics.createdResources.length}; variant IDs recorded=${variantIds.length}`, {
      productId,
      metadataId,
      productTypeId,
      categoryId,
      variantIds,
    });

    // Always revoke the test session after the catalog flow, even when catalog checks fail.
    await verifyLogoutAndRouteProtection();

    if (diagnostics.cases.some((item) => item.status === 'FAIL')) {
      await attachDiagnostics(testInfo, diagnostics);
      throw new Error('Cloud Development E2E reported one or more failed cases; see sanitized diagnostics attachment.');
    }
    await attachDiagnostics(testInfo, diagnostics);
    expect(diagnostics.cases.every((item) => item.status === 'PASS')).toBe(true);
  } finally {
    if (stopReason) diagnostics.stopReason = stopReason;
    if (authenticated && !logoutAttempted) {
      await adminPage.goto(targets.adminOrigin, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => undefined);
      await adminPage.evaluate(async () => {
        await globalThis.fetch('/api/v1/admin/auth/logout', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
          credentials: 'same-origin',
          cache: 'no-store',
        });
      }).catch(() => undefined);
    }
    await apiRequest.dispose();
    await context.close();
    await browser.close();
  }
});
