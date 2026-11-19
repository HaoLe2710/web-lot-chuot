import { describe, expect, it, vi } from 'vitest';
import type { IdentityService } from '../identity/identity-service.js';
import type { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import { DomainError } from '../core/shared/domain-error.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const item = {
  id: 'inv_route_test', code: 'MAT-ROUTE', name: 'Route material', itemType: 'Blank', specifications: {},
  productTypeId: null, productType: null, legacySpecifications: {}, configurationStatus: 'LEGACY', configurationIssues: [],
  onHandQty: 0, reservedQty: 0, availableQty: 0, unit: 'piece', status: 'ACTIVE',
  createdAt: '2026-11-18T10:00:00.000Z', updatedAt: '2026-11-18T10:00:00.000Z',
};

function identity(): IdentityService {
  return {
    requirePermission: vi.fn(async (token: string | undefined, permission: string) => {
      if (token === 'reader' && permission === 'inventory:read') {
        return { user: { id: 'usr_reader', email: 'reader@example.test', displayName: 'Reader' }, permissions: ['inventory:read'] };
      }
      if (token === 'admin') {
        return { user: { id: 'usr_admin', email: 'admin@example.test', displayName: 'Admin' }, permissions: ['inventory:read', 'inventory:create', 'inventory:update', 'inventory:adjust'] };
      }
      if (!token) throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Valid administrator authentication is required.');
      throw new DomainError(403, 'FORBIDDEN', 'Forbidden', 'The required permission is missing.');
    }),
  } as unknown as IdentityService;
}

function inventory(): InventoryService {
  return {
    list: vi.fn().mockResolvedValue({ data: [item], total: 1, meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }),
    create: vi.fn().mockResolvedValue(item),
    detail: vi.fn().mockResolvedValue({ item, variants: [] }),
    update: vi.fn().mockResolvedValue(item),
    movements: vi.fn().mockResolvedValue({ data: [], total: 0, meta: { page: 1, pageSize: 25, total: 0, totalPages: 0 } }),
    receive: vi.fn().mockResolvedValue({ item, movement: { id: 'stm_test', inventoryItemId: item.id, movementType: 'RECEIPT', quantityDelta: 1, referenceType: null, referenceId: null, operationKey: 'receipt-test-001', actor: null, note: null, createdAt: item.createdAt } }),
    adjust: vi.fn().mockResolvedValue({ item, movement: { id: 'stm_test', inventoryItemId: item.id, movementType: 'ADJUSTMENT', quantityDelta: -1, referenceType: null, referenceId: null, operationKey: 'adjustment-test-001', actor: null, note: 'Count', createdAt: item.createdAt } }),
  } as unknown as InventoryService;
}

async function makeApp(adminWritesEnabled = true) {
  return buildApp({ config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }), identity: identity(), inventory: inventory(), adminWritesEnabled });
}

describe('inventory HTTP authorization and request validation', () => {
  it('requires inventory:read for inventory routes', async () => {
    const app = await makeApp();
    try {
      const anonymous = await app.inject({ method: 'GET', url: '/api/v1/admin/inventory/items' });
      const reader = await app.inject({ method: 'GET', url: '/api/v1/admin/inventory/items', headers: { authorization: 'Bearer reader' } });
      expect(anonymous.statusCode).toBe(401);
      expect(reader.statusCode).toBe(200);
      expect(reader.json()).toMatchObject({ data: [{ id: item.id, availableQty: 0 }], meta: { total: 1 } });
    } finally { await app.close(); }
  });

  it('prevents direct quantity writes through item create and update contracts', async () => {
    const app = await makeApp();
    try {
      const create = await app.inject({
        method: 'POST', url: '/api/v1/admin/inventory/items', headers: { authorization: 'Bearer admin' },
        payload: { code: 'MAT-X', name: 'Material', itemType: 'Blank', onHandQty: 10, reservedQty: 0 },
      });
      const update = await app.inject({
        method: 'PATCH', url: `/api/v1/admin/inventory/items/${item.id}`, headers: { authorization: 'Bearer admin' },
        payload: { onHandQty: 10 },
      });
      expect(create.statusCode).toBe(400);
      expect(update.statusCode).toBe(400);
    } finally { await app.close(); }
  });

  it('rejects a stock receipt without Idempotency-Key before calling InventoryService', async () => {
    const inventoryService = inventory();
    const app = await buildApp({
      config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
      identity: identity(),
      inventory: inventoryService,
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/inventory/items/${item.id}/receipts`,
        headers: { authorization: 'Bearer admin' },
        payload: { quantity: 100, note: 'Initial stock' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'INVALID_REQUEST' });
      expect(inventoryService.receive).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('requires inventory:adjust and fails writes closed when the database role is unsafe', async () => {
    const readOnlyApp = await makeApp();
    try {
      const denied = await readOnlyApp.inject({
        method: 'POST', url: `/api/v1/admin/inventory/items/${item.id}/adjustments`,
        headers: { authorization: 'Bearer reader', 'idempotency-key': 'adjustment-test-001' },
        payload: { quantityDelta: -1, reason: 'Cycle count' },
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json()).toMatchObject({ code: 'FORBIDDEN' });
    } finally { await readOnlyApp.close(); }

    const disabledApp = await makeApp(false);
    try {
      const disabled = await disabledApp.inject({
        method: 'POST', url: '/api/v1/admin/inventory/items', headers: { authorization: 'Bearer admin' },
        payload: { code: 'MAT-X', name: 'Material', itemType: 'Blank' },
      });
      expect(disabled.statusCode).toBe(503);
      expect(disabled.json()).toMatchObject({ code: 'ADMIN_WRITES_DISABLED' });
    } finally { await disabledApp.close(); }
  });
});
