import { describe, expect, it, vi } from 'vitest';
import type { CatalogUnitOfWork, ProductMetadataRow } from '../core/repositories/catalog-store.js';
import { TaxonomyService } from '../ecommerce/catalog/taxonomy-service.js';

describe('metadata compatibility checks', () => {
  it('does not require Inventory-only fields on existing Products when metadata config changes', async () => {
    const now = new Date('2026-11-26T00:00:00.000Z');
    let current: ProductMetadataRow = {
      id: 'pmd_size', code: 'size_mm', name: 'Size', dataType: 'number',
      config: { schemaVersion: 1, required: true, min: 0, unit: 'mm', precision: 0 },
      isActive: true, createdAt: now, updatedAt: now,
    };
    const productType = {
      id: 'pty_blank', code: 'blank', name: 'Blank', description: null, isActive: true,
      defaultMetadata: { schemaVersion: 2, attributes: [{ code: 'size_mm', required: true, roles: ['stock_identity'] }] },
      createdAt: now, updatedAt: now,
    };
    const store = {
      getMetadata: vi.fn(async () => current),
      metadataUsage: vi.fn().mockResolvedValue({ productTypes: 1, products: 1, inventoryItems: 0 }),
      listProductTypes: vi.fn().mockResolvedValue({ items: [productType], total: 1 }),
      getMetadataByCodes: vi.fn().mockResolvedValue([current]),
      productsForType: vi.fn().mockResolvedValue([{ id: 'prd_legacy', metadata: {} }]),
      inventorySpecificationsForType: vi.fn().mockResolvedValue([]),
      updateMetadata: vi.fn(async (_id: string, patch: Partial<ProductMetadataRow>) => {
        current = { ...current, ...patch };
        return current;
      }),
    } as unknown as CatalogUnitOfWork;
    const service = new TaxonomyService(store);

    const updated = await service.updateMetadata('pmd_size', {
      config: { schemaVersion: 1, required: true, min: 1, unit: 'mm', precision: 0 },
    });

    expect(updated.config.min).toBe(1);
    expect(store.updateMetadata).toHaveBeenCalledWith('pmd_size', expect.objectContaining({
      config: expect.objectContaining({ min: 1 }),
    }));
  });
});
