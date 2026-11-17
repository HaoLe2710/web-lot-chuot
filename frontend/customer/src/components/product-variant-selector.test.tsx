import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PublicProduct } from '@pod/global';
import { ProductVariantSelector } from './product-variant-selector.js';

const product = {
  id: 'prd_variant_test',
  name: 'Printed mat',
  slug: 'printed-mat',
  description: null,
  status: 'ACTIVE',
  productType: { id: 'pty_mat', code: 'mat', name: 'Desk mat' },
  categories: [],
  metadata: [],
  optionConfig: { schemaVersion: 1, options: [{ code: 'size', label: 'Size', values: ['Small', 'Large'], required: true }] },
  variants: [
    { id: 'var_small', sku: 'MAT-SMALL', optionValues: { size: 'Small' }, price: '129000.00', currency: 'VND', isDefault: true },
    { id: 'var_large', sku: 'MAT-LARGE', optionValues: { size: 'Large' }, price: '249000.00', currency: 'VND', isDefault: false },
  ],
  media: [],
} as unknown as PublicProduct;

describe('ProductVariantSelector', () => {
  it('shows only the selected variant price and updates it after selection', () => {
    render(<ProductVariantSelector product={product} />);

    expect(screen.getByText(/129\.000/)).toBeTruthy();
    expect(screen.queryByText(/249\.000/)).toBeNull();
    expect(screen.getByText('MAT-SMALL')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Large' }));

    expect(screen.getByText(/249\.000/)).toBeTruthy();
    expect(screen.queryByText(/129\.000/)).toBeNull();
    expect(screen.getByText('MAT-LARGE')).toBeTruthy();
  });
});
