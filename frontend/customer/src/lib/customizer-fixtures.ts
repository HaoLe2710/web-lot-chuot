import type { PublicProduct } from '@pod/global';

const image = (id: string) => ({
  id,
  variantId: 'var_dev',
  mimeType: 'image/png',
  widthPx: 1600,
  heightPx: 1200,
  sortOrder: 0,
  isPrimary: true,
  url: '/demo-local-art/cobalt-rift.png',
  thumbnailUrl: '/demo-local-art/cobalt-rift.png',
});

export function customizerFixture(kind: 'phone-case' | 'desk-mat'): PublicProduct {
  const phone = kind === 'phone-case';
  return {
    id: `dev_${kind}`,
    name: phone ? 'Development · Clear iPhone Case' : 'Development · Custom Desk Mat',
    slug: `dev-${kind}`,
    description: 'Development-only customizer fixture. This product is not connected to production catalog data.',
    status: 'ACTIVE',
    productType: { id: `pty_dev_${kind}`, code: phone ? 'iphone_case' : 'desk_mat', name: phone ? 'iPhone Case' : 'Desk Mat' },
    categories: [],
    metadata: phone ? [] : [
      { code: 'length', name: 'Length', dataType: 'NUMBER', value: 900, unit: 'mm' },
      { code: 'width', name: 'Width', dataType: 'NUMBER', value: 400, unit: 'mm' },
      { code: 'thickness', name: 'Thickness', dataType: 'NUMBER', value: 4, unit: 'mm' },
    ],
    optionConfig: { schemaVersion: 1, options: [{ code: 'material', label: 'Material', values: ['premium'] }] },
    media: [image(`media_${kind}`)],
    variants: [{ id: 'var_dev', sku: phone ? 'DEV-CASE' : 'DEV-MAT', optionValues: { material: 'premium' }, price: phone ? '299000.00' : '349000.00', currency: 'VND', isDefault: true, status: 'ACTIVE', availability: 'AVAILABLE', media: [image(`variant_${kind}`)] }],
  } as unknown as PublicProduct;
}
