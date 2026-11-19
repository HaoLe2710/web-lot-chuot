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

  it('locks aggregate inventory mappings in deterministic order before validating variants', async () => {
    const updatedAt = new Date('2026-11-18T10:00:00Z');
    const product = {
      id: 'prd_aggregate_lock_test', productTypeId: 'pty_aggregate_lock_test', name: 'Test product', slug: 'test-product',
      description: null, metadata: {}, optionConfig: { schemaVersion: 1, options: [{ code: 'color', label: 'Color', values: ['black', 'white'], required: true }] }, baseArtworkMediaId: null,
      status: 'DRAFT', createdAt: updatedAt, updatedAt,
    };
    const getInventoryItem = vi.fn(async (id: string) => ({ id, status: 'ACTIVE' }));
    const updateProduct = vi.fn().mockRejectedValue(new Error('stop after lock-order check'));
    const store = {
      getProduct: vi.fn().mockResolvedValue(product),
      getProductType: vi.fn().mockResolvedValue({
        id: product.productTypeId, isActive: true, defaultMetadata: { schemaVersion: 1, fields: [] },
      }),
      getMetadataByCodes: vi.fn().mockResolvedValue([]),
      listVariants: vi.fn().mockResolvedValue([]),
      getInventoryItem,
      getCategoriesByIds: vi.fn().mockResolvedValue([]),
      updateProduct,
      replaceProductCategories: vi.fn(),
      createVariant: vi.fn(),
    } as unknown as CatalogStore;
    const service = new ProductCatalogService({
      ...store,
      transaction: async <T>(work: (transaction: CatalogStore) => Promise<T>) => work(store),
    } as CatalogUnitOfWork);

    await expect(service.saveAggregate(product.id, {
      expectedUpdatedAt: updatedAt.toISOString(),
      productTypeId: product.productTypeId,
      name: product.name,
      slug: product.slug,
      categories: [],
      variants: [
        { sku: 'SKU-Z', optionValues: { color: 'black' }, price: '100000', inventoryItemId: 'inv_z', isDefault: true, status: 'ACTIVE' },
        { sku: 'SKU-A', optionValues: { color: 'white' }, price: '100000', inventoryItemId: 'inv_a', isDefault: false, status: 'ACTIVE' },
      ],
    })).rejects.toThrow('stop after lock-order check');

    expect(getInventoryItem.mock.calls.slice(0, 2).map(([id]) => id)).toEqual(['inv_a', 'inv_z']);
    expect(store.createVariant).not.toHaveBeenCalled();
  });

  it('requires a linked inventory item to exist and be active', async () => {
    const product = { id: 'prd_mapping_test', productTypeId: 'pty_mapping_type', metadata: {}, status: 'DRAFT', optionConfig: { schemaVersion: 1, options: [] } };
    const variantRow = {
      id: 'var_mapping_test', productId: product.id, sku: 'TEST-MAP', optionValues: {},
      variantKey: 'a'.repeat(64), price: '100000.00', currency: 'VND', inventoryItemId: 'inv_mapping_test',
      printConfig: null, artworkMediaId: null, isDefault: true, status: 'ACTIVE',
      createdAt: new Date(), updatedAt: new Date(),
    };

    for (const linkedItem of [null, { id: 'inv_mapping_test', status: 'INACTIVE' }]) {
      const store = {
        getProduct: vi.fn().mockResolvedValue(product),
        getProductType: vi.fn().mockResolvedValue({ id: 'pty_mapping_type', isActive: true, defaultMetadata: { schemaVersion: 1, fields: [] } }),
        getMetadataByCodes: vi.fn().mockResolvedValue([]),
        getInventoryItem: vi.fn().mockResolvedValue(linkedItem),
        createVariant: vi.fn().mockResolvedValue(variantRow),
        clearDefaultVariants: vi.fn(),
        listVariants: vi.fn().mockResolvedValue([variantRow]),
        updateProduct: vi.fn().mockResolvedValue(product),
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
      getProductType: vi.fn().mockResolvedValue({ id: 'pty_mapping_type', isActive: true, defaultMetadata: { schemaVersion: 1, fields: [] } }),
      getMetadataByCodes: vi.fn().mockResolvedValue([]),
      getInventoryItem: vi.fn().mockResolvedValue({ id: 'inv_mapping_test', status: 'ACTIVE' }),
      createVariant: vi.fn().mockResolvedValue(variantRow),
      clearDefaultVariants: vi.fn(),
      listVariants: vi.fn().mockResolvedValue([variantRow]),
      updateProduct: vi.fn().mockResolvedValue(product),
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
