import { describe, expect, it, vi } from 'vitest';
import type { IdentityService } from '../identity/identity-service.js';
import { DomainError } from '../core/shared/domain-error.js';
import type { CatalogRouteServices } from '../ecommerce/catalog/routes.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function services(): CatalogRouteServices {
  return {
    taxonomy: { listProductTypes: vi.fn().mockResolvedValue({ data: [], total: 0 }) },
    products: {
      listAdmin: vi.fn().mockResolvedValue({ data: [], total: 0 }),
      listPublic: vi.fn().mockResolvedValue({ data: [], total: 0 }),
    },
  } as unknown as CatalogRouteServices;
}

function identity(): IdentityService {
  const requirePermission = vi.fn(async (token: string | undefined, permission: string) => {
    if (!token) throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Authentication is required.');
    if (token === 'read-only' && permission !== 'catalog:read') {
      throw new DomainError(403, 'FORBIDDEN', 'Forbidden', 'Permission is required.');
    }
    if (token !== 'read-only' && token !== 'admin-token') {
      throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Authentication is required.');
    }
    return { user: { id: 'usr_test', email: 'admin@example.test', displayName: null }, permissions: ['catalog:read'] };
  });
  return {
    requirePermission,
    authenticate: vi.fn(),
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
    bootstrapAdmin: vi.fn(),
    seedCatalogPermissions: vi.fn(),
  } as unknown as IdentityService;
}

async function createApp(adminWritesEnabled = true) {
  const app = await buildApp({
    config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    identity: identity(),
    catalog: services(),
    adminWritesEnabled,
  });
  return app;
}

describe('catalog route access controls', () => {
  it('leaves public listing available without a token while protecting admin catalog reads', async () => {
    const app = await createApp();
    try {
      const publicResponse = await app.inject({ method: 'GET', url: '/api/v1/products' });
      const privateResponse = await app.inject({ method: 'GET', url: '/api/v1/admin/catalog/products' });
      expect(publicResponse.statusCode).toBe(200);
      expect(publicResponse.json()).toMatchObject({ data: [], meta: { total: 0 } });
      expect(privateResponse.statusCode).toBe(401);
      expect(privateResponse.headers['content-type']).toContain('application/problem+json');
    } finally {
      await app.close();
    }
  });

  it('denies a read-only principal from publishing and fails writes closed when disabled', async () => {
    const app = await createApp(false);
    const body = { productTypeId: 'pty_test', name: 'A test product', slug: 'a-test-product' };
    try {
      const readOnly = await app.inject({
        method: 'POST', url: '/api/v1/admin/catalog/products',
        headers: { authorization: 'Bearer read-only' }, payload: body,
      });
      const disabled = await app.inject({
        method: 'POST', url: '/api/v1/admin/catalog/products',
        headers: { authorization: 'Bearer admin-token' }, payload: body,
      });
      expect(readOnly.statusCode).toBe(403);
      expect(readOnly.json()).toMatchObject({ code: 'FORBIDDEN' });
      expect(disabled.statusCode).toBe(503);
      expect(disabled.json()).toMatchObject({ code: 'ADMIN_WRITES_DISABLED' });
    } finally {
      await app.close();
    }
  });

  it('serves admin read routes to authenticated catalog readers', async () => {
    const app = await createApp();
    try {
      const response = await app.inject({
        method: 'GET', url: '/api/v1/admin/catalog/products?page=1&pageSize=10',
        headers: { authorization: 'Bearer read-only' },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ data: [], meta: { page: 1, pageSize: 10 } });
    } finally {
      await app.close();
    }
  });
});
