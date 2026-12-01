import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '../core/shared/domain-error.js';
import type { IdentityService } from '../identity/identity-service.js';
import type { CartCheckoutOrderServices } from '../ecommerce/cart-checkout-orders/routes.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const cartView = {
  id: 'crt_guest', status: 'ACTIVE', items: [], currency: 'VND', estimatedSubtotal: '0.00', validationIssues: [], updatedAt: '2026-12-01T08:00:00.000Z',
};

function mockCommerce(): CartCheckoutOrderServices {
  return {
    cart: {
      getGuestCart: vi.fn().mockResolvedValue(cartView),
      addItem: vi.fn().mockResolvedValue(cartView),
      updateItem: vi.fn().mockResolvedValue(cartView),
      removeItem: vi.fn().mockResolvedValue(cartView),
      clear: vi.fn().mockResolvedValue(cartView),
    },
    checkout: {
      options: vi.fn().mockResolvedValue({ checkoutAvailable: false, paymentMethods: [] }),
      quoteGuestCart: vi.fn(),
      createGuestOrder: vi.fn(),
    },
    orders: {
      listAdmin: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 25, total: 0, totalPages: 0 } }),
      getAdminDetail: vi.fn(),
      getAdminHistory: vi.fn(),
      getGuestOrderByNumber: vi.fn(),
      confirmCodOrder: vi.fn(),
      cancelOrder: vi.fn(),
      unavailableTransition: vi.fn(),
    },
  } as unknown as CartCheckoutOrderServices;
}

function mockIdentity(): IdentityService {
  return {
    requirePermission: vi.fn(async (token: string | undefined, permission: string) => {
      if (token === 'reader' && permission === 'order:read') return { user: { id: 'usr_reader', email: 'reader@example.test', displayName: null }, permissions: ['order:read'] };
      if (token === 'admin' && ['order:read', 'order:read_contact', 'order:search_contact', 'order:confirm', 'order:cancel'].includes(permission)) {
        return { user: { id: 'usr_admin', email: 'admin@example.test', displayName: 'Admin' }, permissions: ['order:read', 'order:read_contact', 'order:search_contact', 'order:confirm', 'order:cancel'] };
      }
      if (!token) throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Authentication is required.');
      throw new DomainError(403, 'FORBIDDEN', 'Forbidden', 'Permission is required.');
    }),
    authenticate: vi.fn(), login: vi.fn(), refresh: vi.fn(), logout: vi.fn(), bootstrapAdmin: vi.fn(), seedAdminPermissions: vi.fn(),
  } as unknown as IdentityService;
}

async function makeApp(commerce = mockCommerce(), adminWritesEnabled = true) {
  return buildApp({ config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }), identity: mockIdentity(), commerce, adminWritesEnabled });
}

afterEach(() => vi.restoreAllMocks());

describe('cart, checkout, and order API security', () => {
  it('initializes a private guest session and passes only a SHA-256 token hash to the cart domain', async () => {
    const services = mockCommerce();
    const app = await makeApp(services);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/cart' });
      const setCookie = response.headers['set-cookie'];
      const token = typeof setCookie === 'string' ? /pod_guest_cart=([^;]+)/.exec(setCookie)?.[1] : undefined;
      expect(response.statusCode).toBe(200);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Lax');
      expect(setCookie).toContain('Path=/api/v1');
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const hash = vi.mocked(services.cart.getGuestCart).mock.calls[0]?.[0];
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
      expect(hash).not.toBe(token);
      expect(response.headers['cache-control']).toContain('no-store');
    } finally { await app.close(); }
  });

  it('requires an approved Origin and an initialized guest cookie before cart mutation', async () => {
    const services = mockCommerce();
    const app = await makeApp(services);
    try {
      const rejectedOrigin = await app.inject({ method: 'POST', url: '/api/v1/cart/items', headers: { origin: 'https://attacker.example', cookie: 'pod_guest_cart=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }, payload: { variantId: 'var_test', quantity: 1 } });
      const missingSession = await app.inject({ method: 'POST', url: '/api/v1/cart/items', headers: { origin: 'http://localhost:3000' }, payload: { variantId: 'var_test', quantity: 1 } });
      expect(rejectedOrigin.statusCode).toBe(403);
      expect(rejectedOrigin.json()).toMatchObject({ code: 'CSRF_REJECTED' });
      expect(missingSession.statusCode).toBe(428);
      expect(missingSession.json()).toMatchObject({ code: 'GUEST_CART_SESSION_REQUIRED' });
      expect(services.cart.addItem).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('does not treat an Admin bearer token as a customer identity', async () => {
    const services = mockCommerce();
    const app = await makeApp(services);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/cart', headers: { authorization: 'Bearer admin' } });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'CUSTOMER_AUTH_UNAVAILABLE' });
      expect(services.cart.getGuestCart).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('redacts customer contact when the Admin principal lacks contact-read permission', async () => {
    const services = mockCommerce();
    const app = await makeApp(services);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/admin/orders?page=1&pageSize=25', headers: { authorization: 'Bearer reader' } });
      expect(response.statusCode).toBe(200);
      expect(services.orders.listAdmin).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 25, sort: '-createdAt' }), false);
    } finally { await app.close(); }
  });

  it('requires separate permission to search customer contact fields', async () => {
    const services = mockCommerce();
    const app = await makeApp(services);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/admin/orders?customerSearch=reader%40example.test', headers: { authorization: 'Bearer reader' } });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
      expect(services.orders.listAdmin).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('rejects an Admin state command without an Idempotency-Key', async () => {
    const services = mockCommerce();
    const app = await makeApp(services);
    try {
      const response = await app.inject({ method: 'POST', url: '/api/v1/admin/orders/ord_test/confirm', headers: { authorization: 'Bearer admin' }, payload: {} });
      expect(response.statusCode).toBe(400);
      expect(services.orders.confirmCodOrder).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('fails Admin state commands closed when database write safety is disabled', async () => {
    const services = mockCommerce();
    const app = await makeApp(services, false);
    try {
      const response = await app.inject({ method: 'POST', url: '/api/v1/admin/orders/ord_test/confirm', headers: { authorization: 'Bearer admin', 'idempotency-key': 'confirm-test-001' }, payload: {} });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'ADMIN_WRITES_DISABLED' });
      expect(services.orders.confirmCodOrder).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });
});
