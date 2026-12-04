import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

interface Fixture {
  suffix: string;
  email: string;
  password: string;
  productTypeCode: string;
  productTypeName: string;
  metadataCode: string;
  metadataName: string;
  categoryName: string;
  categorySlug: string;
  productSlug: string;
}

function readFixture(): Fixture {
  const path = process.env.CATALOG_E2E_FIXTURE_PATH;
  if (!path) throw new Error('Playwright catalog fixture path is missing.');
  return JSON.parse(readFileSync(path, 'utf8')) as Fixture;
}

async function expectResponsiveWithoutPageOverflow(page: Page): Promise<void> {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
}

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.CATALOG_E2E_SCREENSHOT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: `${directory}/${name}.png`, fullPage: true });
}

test('admin creates and publishes a product; storefront displays variant pricing and hides it after unpublishing', async ({ page }) => {
  const fixture = readFixture();
  const productName = `E2E canvas print ${fixture.productSlug.slice(-10)}`;

  const crossSiteLogin = await page.request.post('http://127.0.0.1:3001/api/v1/admin/auth/login', {
    data: { email: fixture.email, password: fixture.password },
    headers: { origin: 'http://attacker.invalid' },
  });
  expect(crossSiteLogin.status()).toBe(403);

  await page.goto('http://127.0.0.1:3001/products');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(fixture.email);
  await page.getByLabel('Mật khẩu').fill(fixture.password);
  const loginResponsePromise = page.waitForResponse((response) => response.url().includes('/api/v1/admin/auth/login'));
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  const loginResponse = await loginResponsePromise;
  if (!loginResponse.ok()) {
    const body = await loginResponse.json().catch(() => ({})) as { code?: string };
    const requestHeaders = loginResponse.request().headers();
    const requestOrigin = requestHeaders.origin ?? '(missing)';
    const fetchSite = requestHeaders['sec-fetch-site'] ?? '(missing)';
    const refererOrigin = requestHeaders.referer ? new URL(requestHeaders.referer).origin : '(missing)';
    const requestTarget = new URL(loginResponse.url()).origin;
    throw new Error(`Admin BFF login returned HTTP ${loginResponse.status()}${body.code ? ` (${body.code})` : ''}; origin=${requestOrigin}; fetch-site=${fetchSite}; referer=${refererOrigin}; target=${requestTarget}.`);
  }
  await expect(page).toHaveURL('http://127.0.0.1:3001/');

  await page.goto('http://127.0.0.1:3001/metadata');
  await expect(page.getByRole('heading', { name: 'Thuộc tính', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Thêm thuộc tính' }).click();
  await expect(page.getByRole('heading', { name: 'Thêm thuộc tính', level: 1 })).toBeVisible();
  await page.getByLabel('Mã thuộc tính').fill(fixture.metadataCode);
  await page.getByLabel('Tên thuộc tính').fill(fixture.metadataName);
  await page.getByLabel('Bắt buộc mặc định').check();
  await page.getByLabel('Độ dài tối thiểu').fill('3');
  await page.getByLabel('Độ dài tối đa').fill('120');
  await page.getByRole('button', { name: 'Tạo thuộc tính' }).click();
  await expect(page.getByRole('rowheader', { name: new RegExp(fixture.metadataName) })).toBeVisible();

  await page.goto('http://127.0.0.1:3001/product-types');
  await expect(page.getByRole('heading', { name: 'Loại sản phẩm', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Tạo loại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tạo loại sản phẩm', level: 1 })).toBeVisible();
  await page.getByLabel('Mã loại').fill(fixture.productTypeCode);
  await page.getByLabel('Tên loại').fill(fixture.productTypeName);
  await page.getByRole('checkbox', { name: new RegExp(`${fixture.metadataName} · thông số phôi`) }).check();
  await page.getByRole('checkbox', { name: new RegExp(`${fixture.metadataName} · khách chọn`) }).check();
  await page.getByRole('button', { name: 'Tạo loại sản phẩm' }).click();
  await expect(page.getByRole('rowheader', { name: new RegExp(fixture.productTypeName) })).toBeVisible();

  const adminApiHeaders = { origin: 'http://127.0.0.1:3001', referer: 'http://127.0.0.1:3001/' };
  const typesResponse = await page.request.get('http://127.0.0.1:3001/api/v1/admin/catalog/product-types?page=1&pageSize=100', { headers: adminApiHeaders });
  expect(typesResponse.status()).toBe(200);
  const typesPayload = await typesResponse.json() as { data: Array<{ id: string; code: string }> };
  const productTypeId = typesPayload.data.find((item) => item.code === fixture.productTypeCode)?.id;
  expect(productTypeId).toBeTruthy();
  for (const size of ['Small', 'Large']) {
    const code = `E2E-${fixture.productSlug}-${size}`.toUpperCase();
    const inventoryResponse = await page.request.post('http://127.0.0.1:3001/api/v1/admin/inventory/items', {
      headers: { ...adminApiHeaders, 'content-type': 'application/json' },
      data: { code, name: `E2E canvas blank ${size}`, productTypeId, specifications: { [fixture.metadataCode]: size }, unit: 'piece' },
    });
    expect(inventoryResponse.status()).toBe(201);
    const inventoryPayload = await inventoryResponse.json() as { data: { id: string } };
    const receiptResponse = await page.request.post(`http://127.0.0.1:3001/api/v1/admin/inventory/items/${inventoryPayload.data.id}/receipts`, {
      headers: { ...adminApiHeaders, 'content-type': 'application/json', 'idempotency-key': `catalog-e2e-${fixture.suffix}-${size.toLowerCase()}` },
      data: { quantity: 10, note: 'Catalog E2E local fixture' },
    });
    expect(receiptResponse.status()).toBe(201);
  }

  await page.goto('http://127.0.0.1:3001/categories');
  await expect(page.getByRole('heading', { name: 'Danh mục', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Tạo danh mục', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tạo danh mục', level: 1 })).toBeVisible();
  await page.getByLabel('Tên danh mục').fill(fixture.categoryName);
  await page.getByLabel('Slug').fill(fixture.categorySlug);
  await page.getByRole('button', { name: 'Tạo danh mục' }).click();
  await expect(page.getByRole('button', { name: fixture.categoryName })).toBeVisible();

  await page.goto('http://127.0.0.1:3001/products/new');
  await expect(page.getByRole('heading', { name: 'Tạo sản phẩm' })).toBeVisible();
  await expectResponsiveWithoutPageOverflow(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel('Tên sản phẩm').fill(productName);
  await page.getByLabel('Slug').fill(fixture.productSlug);
  await page.getByLabel('Loại sản phẩm').selectOption({ label: fixture.productTypeName });
  await page.getByRole('checkbox', { name: new RegExp(fixture.categoryName) }).check();
  await page.getByRole('button', { name: 'Biến thể và giá' }).click();
  await page.getByRole('button', { name: '+ Thêm biến thể' }).click();
  const picker = page.getByRole('dialog', { name: 'Chọn phôi' });
  await expect(picker).toBeVisible();
  await picker.getByRole('checkbox', { name: `Chọn E2E-${fixture.productSlug}-SMALL` }).check();
  await picker.getByRole('checkbox', { name: `Chọn E2E-${fixture.productSlug}-LARGE` }).check();
  await picker.getByRole('button', { name: 'Xác nhận 2 phôi' }).click();
  await page.locator('#variant-sku-0').fill(`E2E-${fixture.productSlug}-S`);
  await page.locator('#variant-price-0').fill('129000');
  await page.locator('#variant-sku-1').fill(`E2E-${fixture.productSlug}-L`);
  await page.locator('#variant-price-1').fill('249000');

  const editorA11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(editorA11y.violations, JSON.stringify(editorA11y.violations.map(({ id, description, nodes }) => ({ id, description, count: nodes.length })), null, 2)).toEqual([]);

  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  await expect(page).toHaveURL(/\/products\/prd_[^/]+\/edit(?:\?.*)?$/);
  await page.getByRole('button', { name: 'Thông tin' }).click();
  await expect(page.getByText('Sản phẩm đáp ứng điều kiện xuất bản.')).toBeVisible();
  await page.getByRole('button', { name: 'Xuất bản' }).click();
  const publishDialog = page.getByRole('alertdialog');
  await expect(publishDialog.getByRole('heading', { name: 'Xuất bản sản phẩm?' })).toBeVisible();
  await publishDialog.getByRole('button', { name: 'Xuất bản' }).click();
  await expect(page.getByText('Đang bán')).toBeVisible();

  await page.goto(`http://127.0.0.1:3000/products/${fixture.productSlug}`);
  await expect(page.getByRole('heading', { name: productName })).toBeVisible();
  await expectResponsiveWithoutPageOverflow(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('button', { name: 'Small' })).toBeVisible();
  await expect(page.getByText(/129\.000/)).toBeVisible();
  await expect(page.getByText(/249\.000/)).toHaveCount(0);
  await capture(page, 'customer-detail-1440-small');
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, 'customer-detail-390-small');
  await page.setViewportSize({ width: 1440, height: 900 });
  const storefrontA11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(storefrontA11y.violations, JSON.stringify(storefrontA11y.violations.map(({ id, description, nodes }) => ({ id, description, count: nodes.length })), null, 2)).toEqual([]);

  await page.getByRole('button', { name: 'Large' }).click();
  await expect(page.getByText(/249\.000/)).toBeVisible();
  await expect(page.getByText('Mã sản phẩm: E2E-' + fixture.productSlug + '-L')).toBeVisible();

  await page.goto('http://127.0.0.1:3000/products');
  await expect(page.getByRole('link', { name: new RegExp(productName) })).toBeVisible();
  await capture(page, 'customer-catalog-1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, 'customer-catalog-390');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:3000/');
  await capture(page, 'customer-home-1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, 'customer-home-390');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:3001/products');
  await expect(page.getByRole('link', { name: productName, exact: true })).toBeVisible();
  await capture(page, 'admin-products-1440');
  await page.getByRole('link', { name: new RegExp(`Sửa ${productName}`) }).click();
  await expect(page.getByRole('heading', { name: productName })).toBeVisible();
  await page.getByRole('button', { name: 'Gỡ bán' }).click();
  const unpublishDialog = page.getByRole('alertdialog');
  await expect(unpublishDialog.getByRole('heading', { name: 'Gỡ sản phẩm khỏi cửa hàng?' })).toBeVisible();
  await unpublishDialog.getByRole('button', { name: 'Gỡ bán' }).click();
  await expect(page.getByText('Bản nháp', { exact: true })).toBeVisible();

  await page.goto('http://127.0.0.1:3000/products');
  await expect(page.getByRole('link', { name: new RegExp(productName) })).toHaveCount(0);
});
