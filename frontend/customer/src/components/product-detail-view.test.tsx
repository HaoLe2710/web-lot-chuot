import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PublicProduct } from '@pod/global';
import { ProductDetailView } from './product-detail-view.js';

const image = (id: string, variantId: string | null, sortOrder = 0) => ({
  id,
  variantId,
  mimeType: 'image/jpeg',
  widthPx: 800,
  heightPx: 800,
  sortOrder,
  isPrimary: sortOrder === 0,
  url: `https://res.cloudinary.com/test/image/upload/${id}.jpg`,
  thumbnailUrl: `https://res.cloudinary.com/test/image/upload/${id}-thumb.jpg`,
});

const product = {
  id: 'prd_gallery_test',
  name: 'Desk mat',
  slug: 'desk-mat',
  description: null,
  status: 'ACTIVE',
  productType: { id: 'pty_mat', code: 'mat', name: 'Desk mat' },
  categories: [],
  metadata: [],
  optionConfig: { schemaVersion: 1, options: [{ code: 'size', label: 'Size', values: ['Small', 'Large'] }] },
  media: [image('base-image', null)],
  variants: [
    { id: 'var_small', sku: 'MAT-SMALL', optionValues: { size: 'Small' }, price: '129000.00', currency: 'VND', isDefault: true, status: 'ACTIVE', availability: 'AVAILABLE', media: [image('small-image', 'var_small')] },
    { id: 'var_large', sku: 'MAT-LARGE', optionValues: { size: 'Large' }, price: '249000.00', currency: 'VND', isDefault: false, status: 'ACTIVE', availability: 'AVAILABLE', media: [image('large-image', 'var_large'), image('large-alt', 'var_large', 1)] },
  ],
} as unknown as PublicProduct;

describe('ProductDetailView media behavior', () => {
  afterEach(() => cleanup());
  it('switches variant artwork with the selected SKU and keeps thumbnail changes within that variant', () => {
    render(<ProductDetailView product={product} />);

    const mainImage = () => screen.getByRole('img', { name: product.name });
    expect(mainImage().getAttribute('src')).toContain(encodeURIComponent('small-image.jpg'));
    const largeOption = screen.getAllByRole('button', { name: 'Large' }).find((button) => button.getAttribute('aria-pressed') === 'false');
    expect(largeOption).toBeTruthy();
    fireEvent.click(largeOption!);
    expect(screen.getByText('MAT-LARGE')).toBeTruthy();
    expect(mainImage().getAttribute('src')).toContain(encodeURIComponent('large-image.jpg'));

    fireEvent.click(screen.getByRole('button', { name: 'Chọn ảnh 2' }));
    expect(mainImage().getAttribute('src')).toContain(encodeURIComponent('large-alt.jpg'));
    expect(screen.getByText('MAT-LARGE')).toBeTruthy();
    expect(screen.queryByText('MAT-SMALL')).toBeNull();
  });

  it('falls back to the product gallery when a selected variant has no images', () => {
    const noVariantMedia = { ...product, variants: product.variants.map((variant) => ({ ...variant, media: [] })) } as PublicProduct;
    render(<ProductDetailView product={noVariantMedia} />);
    expect(screen.getAllByRole('img', { name: product.name }).some((imageElement) =>
      imageElement.getAttribute('src')?.includes(encodeURIComponent('base-image.jpg')),
    )).toBe(true);
  });

  it('switches to the next valid image when Cloudinary delivery fails', () => {
    render(<ProductDetailView product={product} />);
    const largeOption = screen.getAllByRole('button', { name: 'Large' }).find((button) => button.getAttribute('aria-pressed') === 'false');
    expect(largeOption).toBeTruthy();
    fireEvent.click(largeOption!);
    const mainImage = screen.getAllByRole('img', { name: product.name }).find((imageElement) =>
      imageElement.getAttribute('src')?.includes(encodeURIComponent('large-image.jpg')),
    );
    expect(mainImage).toBeTruthy();
    fireEvent.error(mainImage!);
    expect(screen.getByRole('img', { name: product.name }).getAttribute('src')).toContain(encodeURIComponent('large-alt.jpg'));
  });
});
