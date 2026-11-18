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

  it('requires a linked inventory item to exist and be active', async () => {
    const product = { id: 'prd_mapping_test', status: 'DRAFT', optionConfig: { schemaVersion: 1, options: [] } };
    const variantRow = {
      id: 'var_mapping_test', productId: product.id, sku: 'TEST-MAP', optionValues: {},
      variantKey: 'a'.repeat(64), price: '100000.00', currency: 'VND', inventoryItemId: 'inv_mapping_test',
      printConfig: null, artworkMediaId: null, isDefault: true, status: 'ACTIVE',
      createdAt: new Date(), updatedAt: new Date(),
    };

    for (const linkedItem of [null, { id: 'inv_mapping_test', status: 'INACTIVE' }]) {
      const store = {
        getProduct: vi.fn().mockResolvedValue(product),
        getInventoryItem: vi.fn().mockResolvedValue(linkedItem),
        createVariant: vi.fn().mockResolvedValue(variantRow),
        clearDefaultVariants: vi.fn(),
      } as unknown as CatalogStore;
      const service = new ProductCatalogService({
        ...store,
        transaction: async <T>(work: (transaction: CatalogStore) => Promise<T>) => work(store),
      } as CatalogUnitOfWork);

      await expect(service.createVariant(product.id, {
        sku: 'TEST-MAP', optionValues: {}, price: '100000', inventoryItemId: 'inv_mapping_test',
      })).rejects.toMatchObject({ code: linkedItem ? 'INVENTORY_ITEM_INACTIVE' : 'INVENTORY_ITEM_NOT_FOUND' });
      expect(store.createVariant).not.toHaveBeenCalled();
    }

    const activeStore = {
      getProduct: vi.fn().mockResolvedValue(product),
      getInventoryItem: vi.fn().mockResolvedValue({ id: 'inv_mapping_test', status: 'ACTIVE' }),
      createVariant: vi.fn().mockResolvedValue(variantRow),
      clearDefaultVariants: vi.fn(),
    } as unknown as CatalogStore;
    const activeService = new ProductCatalogService({
      ...activeStore,
      transaction: async <T>(work: (transaction: CatalogStore) => Promise<T>) => work(activeStore),
    } as CatalogUnitOfWork);
    await expect(activeService.createVariant(product.id, {
      sku: 'TEST-MAP', optionValues: {}, price: '100000', inventoryItemId: 'inv_mapping_test',
    })).resolves.toMatchObject({ inventoryItemId: 'inv_mapping_test' });
    expect(activeStore.getInventoryItem).toHaveBeenCalledWith('inv_mapping_test', true);
  });
});
