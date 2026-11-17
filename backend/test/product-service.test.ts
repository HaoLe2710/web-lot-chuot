import { describe, expect, it, vi } from 'vitest';
import type { CatalogStore, CatalogUnitOfWork } from '../core/repositories/catalog-store.js';
import type { DomainError } from '../core/shared/domain-error.js';
import { ProductCatalogService } from '../ecommerce/catalog/product-service.js';

describe('product publish policy', () => {
  it('blocks publishing when no active default variant is selected', async () => {
    const product = {
      id: 'prd_publish_test',
      productTypeId: 'pty_publish_test',
      name: 'Test product',
      slug: 'test-product',
      metadata: {},
      optionConfig: { schemaVersion: 1, options: [] },
      status: 'DRAFT',
    };
    const transactionStore = {
      getProduct: vi.fn().mockResolvedValue(product),
      getProductType: vi.fn().mockResolvedValue({
        id: 'pty_publish_test',
        isActive: true,
        defaultMetadata: { schemaVersion: 1, fields: [] },
      }),
      getMetadataByCodes: vi.fn().mockResolvedValue([]),
      listVariants: vi.fn().mockResolvedValue([{
        sku: 'TEST-SKU',
        optionValues: {},
        price: '100000.00',
        currency: 'VND',
        isDefault: false,
        status: 'ACTIVE',
      }]),
      setProductStatus: vi.fn(),
    } as unknown as CatalogStore;
    const unitOfWork = {
      ...transactionStore,
      transaction: async <T>(work: (store: CatalogStore) => Promise<T>) => work(transactionStore),
    } as CatalogUnitOfWork;
    const service = new ProductCatalogService(unitOfWork);

    await expect(service.publish(product.id)).rejects.toMatchObject({
      status: 422,
      code: 'PRODUCT_NOT_READY',
    } satisfies Partial<DomainError>);
    expect(transactionStore.setProductStatus).not.toHaveBeenCalled();
  });
});
