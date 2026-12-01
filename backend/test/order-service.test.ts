import { describe, expect, it, vi } from 'vitest';
import type { CommerceStore, OrderItemRow, OrderRow } from '../core/repositories/commerce-store.js';
import type { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import { OrderService } from '../ecommerce/orders/order-service.js';

const at = new Date('2026-12-01T08:00:00.000Z');
const tokenHash = 'a'.repeat(64);
const order: OrderRow = {
  id: 'ord_guest_test', orderNumber: 'ORD-20261201-ABC123', userId: null, guestAccessTokenHash: tokenHash, status: 'PENDING',
  contactInfo: { recipientName: 'Guest', phone: '0900000000' }, shippingAddress: { line1: '1 Main', country: 'VN' }, currency: 'VND',
  subtotalAmount: '125.50', discountAmount: '0.00', shippingFee: '0.00', taxAmount: '0.00', totalAmount: '125.50', paymentDueAt: null,
  confirmedAt: null, shippedAt: null, completedAt: null, cancelledAt: null, cancellationReason: null, createdAt: at, updatedAt: at,
};
const item: OrderItemRow = {
  id: 'oit_guest_test', orderId: order.id, variantId: 'var_guest_test', quantity: 1, unitPrice: '125.50', lineTotal: '125.50',
  productSnapshot: {
    schemaVersion: 1,
    product: { id: 'prd_guest_test', name: 'Mousepad', slug: 'mousepad', productType: { id: 'pty_internal', name: 'Desk Mat', code: 'desk_mat' } },
    variant: { id: 'var_guest_test', sku: 'MP-01', optionValues: { size: 'XL' }, optionLabels: [{ code: 'size', label: 'Size', value: 'XL' }], inventoryItemId: 'inv_private', inventoryItemName: 'Private blank', inventoryItemCode: 'BLANK-PRIVATE', inventorySpecifications: { source: 'internal' }, inventoryUnit: 'piece', artworkMediaId: 'med_internal' },
    publicThumbnailMediaId: 'med_public', publicThumbnailUrl: 'https://cdn.example.test/public.jpg',
    sale: { currency: 'VND', unitPrice: '125.50', quantity: 1, lineTotal: '125.50' },
  },
  customization: null, sourceMediaId: null, previewMediaId: null, createdAt: at,
};

describe('guest order access', () => {
  it('requires the guest credential at lookup and returns only public snapshot fields', async () => {
    const store = {
      getOrderByNumberForGuest: vi.fn().mockResolvedValue(order),
      listOrderItems: vi.fn().mockResolvedValue([item]),
      listPayments: vi.fn().mockResolvedValue([]),
    } as unknown as CommerceStore;
    const service = new OrderService(store, {} as InventoryService, { codEnabled: true, flatShippingFeeVnd: '0.00', taxAmountVnd: '0.00', cancellationEnabled: false });

    const result = await service.getGuestOrderByNumber(order.orderNumber, tokenHash);
    const snapshot = result.data.items[0]?.productSnapshot;

    expect(store.getOrderByNumberForGuest).toHaveBeenCalledWith(order.orderNumber, tokenHash);
    expect(snapshot).toMatchObject({
      product: { id: 'prd_guest_test', name: 'Mousepad', slug: 'mousepad', productType: { name: 'Desk Mat' } },
      variant: { id: 'var_guest_test', sku: 'MP-01', optionLabels: [{ code: 'size', label: 'Size', value: 'XL' }] },
      publicThumbnailMediaId: 'med_public', publicThumbnailUrl: 'https://cdn.example.test/public.jpg',
      sale: { currency: 'VND', unitPrice: '125.50', quantity: 1, lineTotal: '125.50' },
    });
    expect(snapshot?.variant).not.toHaveProperty('inventoryItemId');
    expect(snapshot?.variant).not.toHaveProperty('inventorySpecifications');
    expect(snapshot?.variant).not.toHaveProperty('artworkMediaId');
  });
});
