import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PublicProduct } from '@pod/global';
import { ProductVariantSelector } from './product-variant-selector.js';

function productFixture(): PublicProduct {
  return {
    id: 'prd_variant_test', name: 'Printed mat', slug: 'printed-mat', description: null, status: 'ACTIVE',
    productType: { id: 'pty_mat', code: 'mat', name: 'Desk mat' }, categories: [], metadata: [],
    optionConfig: { schemaVersion: 1, options: [
      { code: 'size', label: 'Kích thước', values: ['900x400', '800x300'], valueLabels: { '900x400': '90 × 40 cm', '800x300': '80 × 30 cm' }, required: true },
      { code: 'color', label: 'Màu phôi', values: ['black', 'white'], valueLabels: { black: 'Đen', white: 'Trắng' }, required: true },
    ] },
    variants: [
      { id: 'var_a', sku: 'MAT-A', optionValues: { size: '900x400', color: 'black' }, price: '129000.00', currency: 'VND', isDefault: true, status: 'ACTIVE', availability: 'AVAILABLE', media: [] },
      { id: 'var_b', sku: 'MAT-B', optionValues: { size: '900x400', color: 'white' }, price: '149000.00', currency: 'VND', isDefault: false, status: 'ACTIVE', availability: 'OUT_OF_STOCK', media: [] },
      { id: 'var_c', sku: 'MAT-C', optionValues: { size: '800x300', color: 'black' }, price: '99000.00', currency: 'VND', isDefault: false, status: 'ACTIVE', availability: 'AVAILABLE', media: [] },
      { id: 'var_inactive', sku: 'MAT-INACTIVE', optionValues: { size: '800x300', color: 'white' }, price: '99000.00', currency: 'VND', isDefault: false, status: 'INACTIVE', availability: 'UNAVAILABLE', media: [] },
    ],
    media: [],
  } as PublicProduct;
}

describe('ProductVariantSelector', () => {
  afterEach(() => cleanup());

  it('starts with the default variant and updates price after a matching selection', () => {
    const product = productFixture();
    render(<ProductVariantSelector product={product} />);

    expect(screen.getByText(/129\.000/)).toBeTruthy();
    expect(screen.getByText('MAT-A')).toBeTruthy();
    expect(screen.getByRole('button', { name: /90 × 40 cm/ }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: /80 × 30 cm/ }));
    expect(screen.getByText(/99\.000/)).toBeTruthy();
    expect(screen.getByText('MAT-C')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Trắng/ }).hasAttribute('disabled')).toBe(true);
  });

  it('lets the shopper change a selected dimension without retaining an invalid tag', () => {
    const product = productFixture();
    render(<ProductVariantSelector product={product} />);
    fireEvent.click(screen.getByRole('button', { name: /Trắng/ }));
    expect(screen.getByText(/149\.000/)).toBeTruthy();
    expect(screen.getByText('MAT-B')).toBeTruthy();
    expect(screen.getByRole('button', { name: /80 × 30 cm/ }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Đen/ }));
    expect(screen.getByText(/129\.000/)).toBeTruthy();
    expect(screen.getByText('MAT-A')).toBeTruthy();
  });

  it('keeps selections empty when there is no default variant and reports inactive combinations', () => {
    const product = productFixture();
    product.variants.forEach((variant) => { variant.isDefault = false; });
    render(<ProductVariantSelector product={product} />);
    expect(screen.getByText(/Hãy chọn: Kích thước, Màu phôi/)).toBeTruthy();
    expect(screen.queryByText('MAT-A')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /80 × 30 cm/ }));
    expect(screen.getByRole('button', { name: /Trắng.*Tạm ngừng/ }).hasAttribute('disabled')).toBe(true);
  });

  it('shows an out-of-stock status for a real active combination', () => {
    const product = productFixture();
    product.variants[0]!.isDefault = false;
    product.variants[1]!.isDefault = true;
    render(<ProductVariantSelector product={product} />);
    expect(screen.getByText('Hết phôi')).toBeTruthy();
    expect(screen.getByText('MAT-B')).toBeTruthy();
  });
});
