import { expect, test, type Request } from '@playwright/test';

const fakeEmail = 'admin-login-regression@example.invalid';
const fakePassword = 'fake-only-password-123';

function expectCredentialFreeUrl(request: Request): void {
  const requestUrl = new URL(request.url());
  expect(requestUrl.search).toBe('');
  expect(request.url()).not.toContain(fakeEmail);
  expect(request.url()).not.toContain(fakePassword);
}

test('keeps controls disabled while JavaScript bundles are delayed and uses POST without URL credentials', async ({ page }) => {
  let releaseBundles = (): void => undefined;
  let signalBundleRequest = (): void => undefined;
  const bundleGate = new Promise<void>((resolve) => { releaseBundles = resolve; });
  const firstBundleRequest = new Promise<void>((resolve) => { signalBundleRequest = resolve; });

  await page.route(/\.js(?:\?.*)?$/, async (route) => {
    signalBundleRequest();
    await bundleGate;
    await route.continue();
  });
  await page.route('**/login', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    await route.continue();
  });

  try {
    await page.goto('/login', { waitUntil: 'commit' });
    await page.locator('form').waitFor();
    await firstBundleRequest;
    await expect(page.locator('form')).toHaveAttribute('method', 'post');
    await expect(page.locator('form')).toHaveAttribute('action', '/login');
    await expect(page.locator('fieldset')).toHaveAttribute('disabled', '');
    await expect(page.getByLabel('Email')).toBeDisabled();
    await expect(page.getByLabel('Mật khẩu')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeDisabled();

    await page.getByLabel('Email').evaluate((element, value) => { (element as HTMLInputElement).value = value; }, fakeEmail);
    await page.getByLabel('Mật khẩu').evaluate((element, value) => { (element as HTMLInputElement).value = value; }, fakePassword);
    const fallbackRequest = page.waitForRequest((request) => request.url().includes('/login') && request.method() === 'POST');
    await page.locator('form').evaluate((element) => (element as HTMLFormElement).requestSubmit());
    const request = await fallbackRequest;

    expect(new URL(request.url()).pathname).toBe('/login');
    expectCredentialFreeUrl(request);
    expect(request.postData() ?? '').not.toContain(fakeEmail);
    expect(request.postData() ?? '').not.toContain(fakePassword);
  } finally {
    releaseBundles();
  }
});

test('keeps the server-rendered form disabled when JavaScript is disabled', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.route('**/login', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    await route.continue();
  });

  try {
    await page.goto('/login');
    await expect(page.locator('form')).toHaveAttribute('method', 'post');
    await expect(page.locator('form')).toHaveAttribute('action', '/login');
    await expect(page.locator('fieldset')).toHaveAttribute('disabled', '');
    await expect(page.getByLabel('Email')).toBeDisabled();
    await expect(page.getByLabel('Mật khẩu')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeDisabled();

    await page.getByLabel('Email').evaluate((element, value) => { (element as HTMLInputElement).value = value; }, fakeEmail);
    await page.getByLabel('Mật khẩu').evaluate((element, value) => { (element as HTMLInputElement).value = value; }, fakePassword);
    const fallbackRequest = page.waitForRequest((request) => request.url().includes('/login') && request.method() === 'POST');
    await page.locator('form').evaluate((element) => (element as HTMLFormElement).requestSubmit());
    const request = await fallbackRequest;

    expect(new URL(request.url()).pathname).toBe('/login');
    expectCredentialFreeUrl(request);
    expect(request.postData() ?? '').not.toContain(fakeEmail);
    expect(request.postData() ?? '').not.toContain(fakePassword);
  } finally {
    await context.close();
  }
});

test('submits the existing BFF login flow by pressing Enter after hydration', async ({ page }) => {
  await page.route('**/api/v1/admin/auth/login', async (route) => {
    await route.fulfill({
      status: 401,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        detail: 'Invalid test credentials.',
        code: 'UNAUTHORIZED',
        requestId: 'login-security-regression',
      }),
    });
  });

  await page.goto('/login');
  await expect(page.locator('fieldset')).not.toHaveAttribute('disabled', '');
  await page.getByLabel('Email').fill(fakeEmail);
  await page.getByLabel('Mật khẩu').fill(fakePassword);

  const bffRequest = page.waitForRequest((request) => request.url().includes('/api/v1/admin/auth/login') && request.method() === 'POST');
  await page.getByLabel('Mật khẩu').press('Enter');
  const request = await bffRequest;

  expectCredentialFreeUrl(request);
  expect(request.postDataJSON()).toEqual({ email: fakeEmail, password: fakePassword });
  await expect(page.locator('form p[role="alert"]')).toBeVisible();
});
