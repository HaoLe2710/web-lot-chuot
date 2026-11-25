import { describe, expect, it, vi } from 'vitest';
import type { CatalogStore, CatalogUnitOfWork, ProductMetadataRow } from '../core/repositories/catalog-store.js';
import type { ProductAggregateSave, ProductInput } from '../ecommerce/catalog/contracts.js';
import { ProductCatalogService } from '../ecommerce/catalog/product-service.js';

const now = new Date('2026-11-26T00:00:00.000Z');
const metadata: ProductMetadataRow[] = [
  { id: 'pmd_design', code: 'design_finish', name: 'Finish', dataType: 'text', config: { schemaVersion: 1, required: false }, isActive: true, createdAt: now, updatedAt: now },
  { id: 'pmd_size', code: 'size_mm', name: 'Size', dataType: 'number', config: { schemaVersion: 1, required: true, min: 1, unit: 'mm', precision: 0 }, isActive: true, createdAt: now, updatedAt: now },
];
const productType = {
  id: 'pty_owned_metadata', code: 'blank_product', name: 'Blank Product', description: null, isActive: true,
  defaultMetadata: { schemaVersion: 2, attributes: [
    { code: 'design_finish', required: false, roles: ['descriptive'] },
    { code: 'size_mm', required: true, roles: ['descriptive', 'stock_identity'] },
  ] },
  createdAt: now, updatedAt: now,
};
const currentProduct = {
  id: 'prd_owned_metadata', productTypeId: productType.id, name: 'Test design', slug: 'test-design', description: null,
  metadata: { design_finish: 'matte', size_mm: 900 }, optionConfig: { schemaVersion: 1, options: [] },
  baseArtworkMediaId: null, status: 'DRAFT', createdAt: now, updatedAt: now,
};

function createStore(overrides: Partial<CatalogStore> = {}) {
  let product = currentProduct;
  const store = {
    transaction: async <T>(work: (unit: CatalogStore) => Promise<T>) => work(store as unknown as CatalogStore),
    getProductType: vi.fn(async () => productType),
    getMetadataByCodes: vi.fn(async () => metadata),
    getCategoriesByIds: vi.fn(async () => []),
    getProduct: vi.fn(async () => product),
    getProductBySlug: vi.fn(async () => product),
    getProductBundle: vi.fn(async () => ({ product, productType, categories: [], variants: [], media: [], variantMedia: [] })),
    countProductsByType: vi.fn(async () => 1),
    countInventoryItemsByType: vi.fn(async () => 1),
    countActiveProductsByType: vi.fn(async () => 0),
    listVariants: vi.fn(async () => []),
    replaceProductCategories: vi.fn(async () => undefined),
    createProduct: vi.fn(async (input: Omit<typeof currentProduct, 'id' | 'createdAt' | 'updatedAt'>) => {
      product = { ...currentProduct, ...input };
      return product;
    }),
    updateProduct: vi.fn(async (_id: string, patch: Partial<typeof currentProduct>) => {
      product = { ...product, ...patch };
      return product;
    }),
    ...overrides,
  };
  return store;
}

function serviceFor(store: ReturnType<typeof createStore>) {
  return new ProductCatalogService(store as unknown as CatalogUnitOfWork);
}

describe('Product metadata ownership', () => {
  it('rejects a new Product payload that supplies a physical stock identity', async () => {
    const store = createStore();
    const service = serviceFor(store);
    const input = {
      productTypeId: productType.id, name: 'New design', slug: 'new-design',
      metadata: { design_finish: 'matte', size_mm: 900 }, categories: [], variants: [],
    } as ProductInput;

    await expect(service.create(input)).rejects.toMatchObject({ code: 'PRODUCT_METADATA_NOT_OWNED' });
    expect(store.createProduct).not.toHaveBeenCalled();
  });

  it('preserves an existing legacy physical value on Product update while updating Product-owned fields', async () => {
    const stop = new Error('stop after inspecting update payload');
    const store = createStore({ updateProduct: vi.fn().mockRejectedValue(stop) });
    const service = serviceFor(store);

    await expect(service.update(currentProduct.id, { metadata: { design_finish: 'gloss' } })).rejects.toThrow(stop);
    expect(store.updateProduct).toHaveBeenCalledWith(currentProduct.id, expect.objectContaining({
      metadata: { size_mm: 900, design_finish: 'gloss' },
    }));
  });

  it('preserves an existing legacy physical value in the aggregate editor save', async () => {
    const stop = new Error('stop after inspecting aggregate payload');
    const store = createStore({ updateProduct: vi.fn().mockRejectedValue(stop) });
    const service = serviceFor(store);
    const input: ProductAggregateSave = {
      expectedUpdatedAt: now.toISOString(), productTypeId: productType.id,
      name: currentProduct.name, slug: currentProduct.slug, metadata: { design_finish: 'satin' },
      categories: [], variants: [],
    };

    await expect(service.saveAggregate(currentProduct.id, input)).rejects.toThrow(stop);
    expect(store.updateProduct).toHaveBeenCalledWith(currentProduct.id, expect.objectContaining({
      metadata: { size_mm: 900, design_finish: 'satin' },
    }));
  });

  it('keeps physical stock identity values out of public Product metadata', async () => {
    const activeProduct = { ...currentProduct, status: 'ACTIVE' };
    const store = createStore({
      getProductBySlug: vi.fn(async () => activeProduct),
      getProductBundle: vi.fn(async () => ({ product: activeProduct, productType, categories: [], variants: [], media: [], variantMedia: [] })),
    });
    const service = serviceFor(store);

    const result = await service.getPublicBySlug(currentProduct.slug);

    expect(result.metadata).toEqual([{ code: 'design_finish', name: 'Finish', dataType: 'text', value: 'matte' }]);
    expect(JSON.stringify(result)).not.toContain('size_mm');
  });
});
