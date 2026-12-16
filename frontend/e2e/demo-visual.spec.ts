import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const apiBase = 'http://127.0.0.1:4000';
const screenshotDirectory = process.env.DEMO_VISUAL_SCREENSHOT_DIR ?? '/tmp/deskmat-demo-visual';
const viewports = [
  { name: '1920', width: 1920, height: 1080 },
  { name: '1440', width: 1440, height: 900 },
  { name: '768', width: 768, height: 1024 },
  { name: '390', width: 390, height: 844 },
] as const;

async function capture(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: `${screenshotDirectory}/${name}.png`, fullPage: true });
}

test('local demo catalog visual QA uses real API data at required viewports', async ({ page, request }) => {
  const productsResponse = await request.get(`${apiBase}/api/v1/products?page=1&pageSize=100&sort=name`);
  expect(productsResponse.status()).toBe(200);
  const products = await productsResponse.json() as { data: Array<{ slug: string }>; meta: { total: number; totalPages: number } };
  expect(products.meta.total).toBeGreaterThanOrEqual(16);

  const categoriesResponse = await request.get(`${apiBase}/api/v1/categories?page=1&pageSize=100`);
  expect(categoriesResponse.status()).toBe(200);
  const categories = await categoriesResponse.json() as { data: Array<{ id: string; name: string }> };
  expect(categories.data.length).toBeGreaterThanOrEqual(4);
  const productSlug = products.data[0]?.slug;
  const categoryId = categories.data[0]?.id;
  expect(productSlug).toBeTruthy();
  expect(categoryId).toBeTruthy();

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('link', { name: 'deskmat.io', exact: true })).toBeVisible();
    await capture(page, `${viewport.name}-home`);

    await page.goto('/products');
    await expect(page.getByRole('heading', { name: 'Bộ sưu tập lót chuột' })).toBeVisible();
    await expect(page.getByLabel('Danh mục')).toBeVisible();
    await expect(page.getByLabel('Sắp xếp')).toBeVisible();
    await expect(page.getByText('Trang 1 / 2')).toBeVisible();
    await capture(page, `${viewport.name}-catalog`);

    await page.goto(`/products?categoryId=${encodeURIComponent(categoryId)}&sort=price`);
    await expect(page.getByRole('heading', { name: 'Bộ sưu tập lót chuột' })).toBeVisible();
    await expect(page.getByLabel('Danh mục')).toHaveValue(categoryId);
    await capture(page, `${viewport.name}-catalog-filtered`);

    await page.goto(`/products/${productSlug}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Small' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Medium' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Large' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Phóng to ảnh sản phẩm' })).toBeVisible();
    await expect(page.getByText('Ảnh sản phẩm đang được cập nhật.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Small' }).click();
    await expect(page.getByRole('button', { name: 'Small' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Medium' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText(/189\.000/)).toBeVisible();
    await capture(page, `${viewport.name}-detail`);

    if (viewport.width <= 768) {
      await page.getByRole('button', { name: 'Mở menu' }).click();
      await expect(page.getByRole('navigation', { name: 'Điều hướng cửa hàng' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Điều hướng cửa hàng' }).getByRole('link', { name: 'Bộ sưu tập' })).toBeVisible();
    }
  }
});

test('hero copy remains above overlapping artwork at every supported viewport', async ({ page }) => {
  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1440, height: 800 },
    { width: 1280, height: 720 },
    { width: 900, height: 800 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 375, height: 812 },
  ];

  await page.goto('/');
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    const result = await page.evaluate(() => {
      const copy = document.querySelector<HTMLElement>('.home-hero-copy');
      const heading = document.querySelector<HTMLElement>('.home-hero-copy h1');
      const description = document.querySelector<HTMLElement>('.home-hero-copy p');
      const artwork = document.querySelector<HTMLElement>('.home-hero-image');
      if (!copy || !heading || !description || !artwork) return { missing: true };

      const copyRect = copy.getBoundingClientRect();
      const headingRect = heading.getBoundingClientRect();
      const descriptionRect = description.getBoundingClientRect();
      const artworkRect = artwork.getBoundingClientRect();
      const overlapTop = Math.max(copyRect.top, artworkRect.top);
      const overlapBottom = Math.min(copyRect.bottom, artworkRect.bottom);
      const samples = [];
      if (overlapBottom > overlapTop) {
        for (let y = overlapTop + 1; y < overlapBottom; y += Math.max(1, (overlapBottom - overlapTop) / 5)) {
          const stack = document.elementsFromPoint(window.innerWidth / 2, y);
          const copyIndex = stack.findIndex((element) => element === copy || element.closest('.home-hero-copy') === copy);
          const artworkIndex = stack.findIndex((element) => element === artwork || element.closest('.home-hero-image') === artwork);
          samples.push({ y, copyIndex, artworkIndex });
        }
      }

      return {
        missing: false,
        headingVisible: headingRect.top >= copyRect.top && headingRect.bottom <= copyRect.bottom,
        descriptionVisible: descriptionRect.top >= copyRect.top && descriptionRect.bottom <= copyRect.bottom,
        noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        artworkZIndex: getComputedStyle(artwork).zIndex,
        samples,
      };
    });

    expect(result.missing, `Hero elements are missing at ${viewport.width}x${viewport.height}`).toBe(false);
    expect(result.headingVisible, `Hero heading is clipped at ${viewport.width}x${viewport.height}`).toBe(true);
    expect(result.descriptionVisible, `Hero description is clipped at ${viewport.width}x${viewport.height}`).toBe(true);
    expect(result.noHorizontalOverflow, `Hero overflows horizontally at ${viewport.width}x${viewport.height}`).toBe(true);
    expect(result.artworkZIndex, `Hero artwork must establish a lower stacking context at ${viewport.width}x${viewport.height}`).toBe('1');
    for (const sample of result.samples) {
      if (sample.artworkIndex !== -1) {
        expect(sample.copyIndex, `Hero copy is behind artwork at ${viewport.width}x${viewport.height}, y=${sample.y}`).toBeGreaterThanOrEqual(0);
        expect(sample.copyIndex, `Hero artwork covers copy at ${viewport.width}x${viewport.height}, y=${sample.y}`).toBeLessThan(sample.artworkIndex);
      }
    }
  }
});
