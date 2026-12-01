import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminOrderListItem } from '@pod/global';
import { api } from '@/lib/api';
import { OrderList } from './order-list';

vi.mock('@/lib/api', () => ({ api: { GET: vi.fn(), POST: vi.fn() } }));

const row: AdminOrderListItem = {
  id: 'ord_test_123', orderNumber: 'ORD-20261201-A1B2C3', customer: { recipientName: 'Nguyễn An', phone: '0900000000', email: 'an@example.test' },
  productSummary: 'Mousepad', itemCount: 2, currency: 'VND', totalAmount: '250000.00', paymentMethod: 'COD', paymentStatus: 'PENDING', status: 'PENDING', createdAt: '2026-12-01T08:00:00.000Z',
};

const success = { data: { data: [row], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }, response: new Response() };

describe('Admin order list', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it('shows order, customer, payment and status, and applies list filters', async () => {
    vi.mocked(api.GET).mockResolvedValue(success as never);
    render(<OrderList />);
    expect(await screen.findAllByText('ORD-20261201-A1B2C3')).toHaveLength(2);
    expect(screen.getAllByText('Nguyễn An').length).toBeGreaterThan(0);
    expect(screen.getAllByText('250.000 VND').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Chờ xác nhận').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByPlaceholderText('Mã đơn hàng'), { target: { value: 'ORD-20261201' } });
    fireEvent.change(screen.getByPlaceholderText('Tên, email hoặc số điện thoại'), { target: { value: '0900000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    await waitFor(() => expect(api.GET).toHaveBeenLastCalledWith('/api/v1/admin/orders', expect.objectContaining({ params: { query: expect.objectContaining({ search: 'ORD-20261201', customerSearch: '0900000000' }) } })));
  });

  it('shows a useful permission/API error instead of a blank page', async () => {
    vi.mocked(api.GET).mockResolvedValue({ error: { detail: 'Contact search permission required' }, response: new Response(null, { status: 403 }) } as never);
    render(<OrderList />);
    expect((await screen.findByRole('alert')).textContent).toContain('Contact search permission required');
  });
});
