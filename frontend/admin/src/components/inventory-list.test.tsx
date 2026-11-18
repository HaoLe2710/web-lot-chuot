import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  onHandQty: 100, reservedQty: 20, availableQty: 80, unit: 'piece', status: 'ACTIVE',
  createdAt: '2026-11-18T10:00:00.000Z', updatedAt: '2026-11-18T10:00:00.000Z',
};

describe('Inventory Admin UI', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows stock quantities and material search results', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: { data: [row], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }, response: new Response() } as never);
    render(<InventoryList />);
    expect(screen.getByRole('status').textContent).toContain('Đang tải kho hàng');
    expect(await screen.findByText('MAT-TEST')).toBeTruthy();
    expect(screen.getByText('100 piece')).toBeTruthy();
    expect(screen.getByText('80', { selector: 'td' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tìm mã hoặc tên'), { target: { value: 'mat-test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(2));
  });

  it('shows a useful API failure instead of a blank list', async () => {
    vi.mocked(api.GET).mockResolvedValue({ error: { detail: 'Permission required' }, response: new Response(null, { status: 403 }) } as never);
    render(<InventoryList />);
    expect((await screen.findByRole('alert')).textContent).toContain('Permission required');
  });

  it('shows an empty state when no inventory rows match', async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: { data: [], meta: { page: 1, pageSize: 25, total: 0, totalPages: 0 } }, response: new Response() } as never);
    render(<InventoryList />);
    expect(await screen.findByText('Chưa có vật tư phù hợp')).toBeTruthy();
  });

  it('validates material JSON before sending create requests', async () => {
    render(<InventoryItemForm />);
    fireEvent.change(screen.getByLabelText('Mã vật tư'), { target: { value: 'mat-ui-test' } });
    fireEvent.change(screen.getByLabelText('Tên vật tư'), { target: { value: 'UI test blank' } });
    fireEvent.change(screen.getByLabelText('Loại vật tư'), { target: { value: 'Blank' } });
    fireEvent.change(screen.getByLabelText('Thông số linh hoạt (JSON)'), { target: { value: '[' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo vật tư' }));
    expect(await screen.findByText(/đối tượng JSON hợp lệ/)).toBeTruthy();
    expect(api.POST).not.toHaveBeenCalled();
  });

  it('shows Available in the Variant selector and supports clearing a mapping', () => {
    const onChange = vi.fn();
    render(<VariantInventorySelector value={row.id} items={[row]} label="Vật tư liên kết biến thể 1" onChange={onChange} />);
    expect(screen.getByRole('option', { name: /MAT-TEST.*Available 80 piece/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Vật tư liên kết biến thể 1'), { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('searches beyond the initial Variant choices through the inventory API', async () => {
    const more = { ...row, id: 'inv_more', code: 'MAT-OTHER', name: 'Other material' };
    vi.mocked(api.GET).mockResolvedValue({ data: { data: [more], meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 } }, response: new Response() } as never);
    render(<VariantInventorySelector value={null} items={[row]} label="Vật tư liên kết biến thể 2" onChange={() => undefined} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm Vật tư liên kết biến thể 2' }), { target: { value: 'MAT-OTHER' } });
    expect(await screen.findByRole('option', { name: /MAT-OTHER.*Available 80 piece/ })).toBeTruthy();
    expect(api.GET).toHaveBeenCalled();
  });
});
