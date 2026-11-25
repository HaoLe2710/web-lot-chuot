import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '@/lib/api';
import { InventoryList } from './inventory-list';
import { InventoryItemForm } from './inventory-item-form';
import { VariantInventorySelector } from './variant-inventory-selector';
import type { InventoryItem } from '@pod/global';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const row: InventoryItem = {
  id: 'inv_test', code: 'MAT-TEST', name: 'Test blank', itemType: 'Blank', specifications: { size: '900x400mm' },
  productTypeId: null, productType: null, legacySpecifications: { size: '900x400mm' }, configurationStatus: 'LEGACY', configurationIssues: ['Review required'],
  onHandQty: 100, reservedQty: 20, availableQty: 80, unit: 'piece', status: 'ACTIVE',
  createdAt: '2026-11-18T10:00:00.000Z', updatedAt: '2026-11-18T10:00:00.000Z',
};

describe('Inventory Admin UI', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('shows stock quantities and material search results', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: { data: [row], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }, response: new Response() } as never);
    render(<InventoryList />);
    expect(screen.getByRole('status').textContent).toContain('Đang tải kho hàng');
    expect(await screen.findAllByText('MAT-TEST')).toHaveLength(2);
    expect(screen.getAllByText('100 cái')).toHaveLength(2);
    expect(screen.getByText('80', { selector: 'td' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tìm phôi'), { target: { value: 'mat-test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    await waitFor(() => expect(api.GET).toHaveBeenCalledWith('/api/v1/admin/inventory/items', expect.objectContaining({ params: { query: expect.objectContaining({ search: 'mat-test' }) } })));
  });

  it('shows a useful API failure instead of a blank list', async () => {
    vi.mocked(api.GET).mockResolvedValue({ error: { detail: 'Permission required' }, response: new Response(null, { status: 403 }) } as never);
    render(<InventoryList />);
    expect((await screen.findByRole('alert')).textContent).toContain('Permission required');
  });

  it('shows an empty state when no inventory rows match', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: { data: [], meta: { page: 1, pageSize: 25, total: 0, totalPages: 0 } }, response: new Response() } as never);
    render(<InventoryList />);
    expect(await screen.findByText('Chưa có phôi phù hợp')).toBeTruthy();
  });

  it('does not expose a raw JSON field and requires a product type before creating a stock item', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: { data: [], meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 } }, response: new Response() } as never);
    render(<InventoryItemForm />);
    expect(await screen.findByLabelText('Mã phôi *')).toBeTruthy();
    expect(screen.queryByLabelText(/JSON/i)).toBeNull();
    fireEvent.change(screen.getByLabelText('Mã phôi *'), { target: { value: 'mat-ui-test' } });
    fireEvent.change(screen.getByLabelText('Tên phôi *'), { target: { value: 'UI test blank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo phôi' }));
    expect(await screen.findByText('Chọn loại sản phẩm trước khi tạo mã phôi.')).toBeTruthy();
    expect(api.POST).not.toHaveBeenCalled();
  });

  it('shows shared inventory quantity and supports clearing a mapping', async () => {
    const onChange = vi.fn();
    vi.mocked(api.GET).mockResolvedValueOnce({ data: { data: { item: row, variants: [] } }, response: new Response() } as never);
    render(<VariantInventorySelector value={row.id} productTypeId={null} attributes={[]} selectedItem={row} label="Phôi liên kết Variant 1" onChange={onChange} />);
    expect(await screen.findByText(/Còn 80 cái khả dụng/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('searches paginated, Product Type-filtered inventory choices', async () => {
    const compatible = { ...row, productTypeId: 'pty_test', productType: { id: 'pty_test', code: 'blank', name: 'Blank type' } };
    const more = { ...compatible, id: 'inv_more', code: 'MAT-OTHER', name: 'Other material' };
    vi.mocked(api.GET).mockResolvedValueOnce({ data: { data: [compatible], meta: { page: 1, pageSize: 25, total: 2, totalPages: 2 } }, response: new Response() } as never)
      .mockResolvedValueOnce({ data: { data: [more], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }, response: new Response() } as never);
    vi.useFakeTimers();
    render(<VariantInventorySelector value={null} productTypeId="pty_test" attributes={[]} selectedItem={null} label="Tìm phôi cho Variant 2" onChange={() => undefined} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(180); });
    expect(screen.getByRole('option', { name: /Test blank/ })).toBeTruthy();
    await act(async () => {
      fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm phôi cho Variant 2' }), { target: { value: 'MAT-OTHER' } });
      await vi.advanceTimersByTimeAsync(180);
    });
    expect(screen.getByRole('option', { name: /Other material/ })).toBeTruthy();
    expect(api.GET).toHaveBeenCalled();
    expect(vi.mocked(api.GET).mock.calls.at(-1)?.[1]).toMatchObject({ params: { query: { page: 1, pageSize: 25, productTypeId: 'pty_test', status: 'ACTIVE', search: 'MAT-OTHER' } } });
    vi.useRealTimers();
  });
});
