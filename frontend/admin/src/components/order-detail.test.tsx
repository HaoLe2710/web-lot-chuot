import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminOrderDetail } from '@pod/global';
import { api } from '@/lib/api';
import { OrderDetail } from './order-detail';

vi.mock('@/lib/api', () => ({ api: { GET: vi.fn(), POST: vi.fn() } }));

const detail: AdminOrderDetail = {
  id: 'ord_test_123', orderNumber: 'ORD-20261201-A1B2C3', status: 'PENDING',
  customer: { recipientName: 'Nguyễn An', phone: '0900000000', email: 'an@example.test' },
  shippingAddress: { line1: '1 Main', ward: 'Ward 1', district: 'District 1', province: 'HCMC', country: 'VN' },
  pricing: { currency: 'VND', subtotalAmount: '250000.00', discountAmount: '0.00', shippingFee: '5000.00', taxAmount: '0.00', totalAmount: '255000.00' },
  items: [{ id: 'oit_test_123', productSnapshot: { product: { name: 'Mousepad' }, variant: { sku: 'MP-01', optionLabels: [{ code: 'size', label: 'Kích thước', value: 'XL' }] } }, quantity: 2, unitPrice: '125000.00', lineTotal: '250000.00', reservation: { id: 'res_test', status: 'HELD', quantity: 2 } }],
  payments: [{ method: 'COD', status: 'PENDING', amount: '255000.00', currency: 'VND', paidAt: null }],
  reservationsByInventory: [{ inventoryItemId: 'inv_test_123', code: 'BLANK-01', name: 'Phôi A3', unit: 'piece', specifications: { size: 'A3' }, totalQuantity: 2, heldQuantity: 2, releasedQuantity: 0, consumedQuantity: 0 }],
  history: [{ id: 'aud_test_123', action: 'order.created', at: '2026-12-01T08:00:00.000Z', actor: null, details: { status: 'PENDING' } }],
  allowedActions: ['cancel'],
  actionStates: [
    { action: 'confirm', allowed: false, blocker: 'ORDER_CONFIRMATION_POLICY_UNCONFIGURED' },
    { action: 'cancel', allowed: true, blocker: null },
    { action: 'start-processing', allowed: false, blocker: 'PRODUCTION_WORKFLOW_UNAVAILABLE' },
    { action: 'ship', allowed: false, blocker: 'SHIPPING_WORKFLOW_UNAVAILABLE' },
    { action: 'complete', allowed: false, blocker: 'DELIVERY_CONFIRMATION_UNAVAILABLE' },
    { action: 'reconcile-payment', allowed: false, blocker: 'PAYMENT_RECONCILIATION_UNAVAILABLE' },
  ],
  createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z',
};

const getResult = { data: { data: detail }, response: new Response() };

describe('Admin order detail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('crypto', { randomUUID: () => 'cancel-test-key-123' });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows immutable item details, grouped reservations, and blocked workflow explanations', async () => {
    vi.mocked(api.GET).mockResolvedValue(getResult as never);
    render(<OrderDetail orderId={detail.id} />);
    expect(await screen.findByText('ORD-20261201-A1B2C3')).toBeTruthy();
    expect(screen.getByText('Mousepad')).toBeTruthy();
    expect(screen.getByText('Kích thước')).toBeTruthy();
    expect(screen.getByText('Phôi A3')).toBeTruthy();
    expect(screen.getByText('Đang giữ')).toBeTruthy();
    expect(screen.getByText('Chưa có quy trình lệnh sản xuất được duyệt.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xác nhận COD' }).getAttribute('disabled')).not.toBeNull();
  });

  it('requires a cancellation reason and sends an idempotency key before refreshing', async () => {
    vi.mocked(api.GET).mockResolvedValue(getResult as never);
    vi.mocked(api.POST).mockResolvedValue({ data: { data: { id: detail.id, orderNumber: detail.orderNumber, status: 'CANCELLED' } }, response: new Response() } as never);
    render(<OrderDetail orderId={detail.id} />);
    await screen.findByText('ORD-20261201-A1B2C3');
    fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }));
    fireEvent.change(screen.getByLabelText('Lý do hủy'), { target: { value: 'Khách đổi ý' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => expect(api.POST).toHaveBeenCalledWith('/api/v1/admin/orders/{id}/cancel', expect.objectContaining({
      params: { path: { id: detail.id }, header: { 'idempotency-key': 'cancel-test-key-123' } },
      body: { reason: 'Khách đổi ý' },
    })));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Đơn đã được hủy và các phôi đang giữ đã được giải phóng.');
    expect(api.GET).toHaveBeenCalledTimes(2);
  });
});
