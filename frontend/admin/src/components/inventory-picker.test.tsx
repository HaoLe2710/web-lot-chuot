import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InventoryItem, MetadataItem } from '@pod/global';
import { api } from '@/lib/api';
import { InventoryPicker } from './inventory-picker';

vi.mock('@/lib/api', () => ({ api: { GET: vi.fn() } }));

const first: InventoryItem = {
  id: 'inv_first', code: 'MAT-001', name: 'Phôi thứ nhất', itemType: 'Blank', specifications: { size: '40' },
  productTypeId: 'pty_mat', productType: { id: 'pty_mat', code: 'mat', name: 'Túi in' }, legacySpecifications: {},
  configurationStatus: 'READY', configurationIssues: [], onHandQty: 8, reservedQty: 1, availableQty: 7, unit: 'piece', status: 'ACTIVE',
  createdAt: '2026-11-18T10:00:00.000Z', updatedAt: '2026-11-18T10:00:00.000Z',
};
const second: InventoryItem = {
  ...first, id: 'inv_second', code: 'MAT-002', name: 'Phôi thứ hai', specifications: { size: '60' },
};
const page = (items: InventoryItem[], total: number, pageNumber: number) => ({
  data: { data: items, meta: { page: pageNumber, pageSize: 20, total, totalPages: 2 } }, response: new Response(),
});

describe('InventoryPicker', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('retains multi-selection across pages and confirms all chosen items once', async () => {
    vi.mocked(api.GET).mockResolvedValueOnce(page([first], 21, 1) as never).mockResolvedValueOnce(page([second], 21, 2) as never);
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(<InventoryPicker open productTypeId="pty_mat" productTypeName="Túi in" attributes={[]} initialSelected={[]} excludedIds={[]} mode="multiple" onClose={onClose} onConfirm={onConfirm} />);

    fireEvent.click((await screen.findAllByRole('checkbox', { name: 'Chọn MAT-001' }))[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    fireEvent.click((await screen.findAllByRole('checkbox', { name: 'Chọn MAT-002' }))[0]!);

    expect(screen.getByText('Đã chọn 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bỏ chọn MAT-001' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận 2 phôi' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith([first, second]);
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(2));
  });

  it('filters by a specification and status, and disables inactive inventory', async () => {
    const inactive: InventoryItem = { ...first, id: 'inv_inactive', code: 'MAT-003', status: 'INACTIVE' };
    const size: MetadataItem = { id: 'md_size', code: 'size', name: 'Kích thước', dataType: 'number', config: { schemaVersion: 1, unit: 'cm' }, isActive: true, usage: { productTypes: 1, products: 0, inventoryItems: 2 }, createdAt: '2026-11-18T10:00:00.000Z', updatedAt: '2026-11-18T10:00:00.000Z' };
    vi.mocked(api.GET).mockResolvedValue(page([inactive], 1, 1) as never);
    render(<InventoryPicker open productTypeId="pty_mat" productTypeName="Túi in" attributes={[size]} initialSelected={[]} excludedIds={[]} mode="multiple" onClose={vi.fn()} onConfirm={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Lọc thông số'), { target: { value: 'size' } });
    fireEvent.change(screen.getByLabelText('Lọc Kích thước'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'INACTIVE' } });

    await waitFor(() => {
      const call = vi.mocked(api.GET).mock.calls.at(-1);
      expect(call?.[1]).toMatchObject({ params: { query: { productTypeId: 'pty_mat', status: 'INACTIVE', specificationCode: 'size', specificationValue: '40' } } });
    });
    const choices = await screen.findAllByRole('checkbox', { name: 'Chọn MAT-003' });
    expect(choices.length).toBeGreaterThan(0);
    expect(choices.every((choice) => (choice as HTMLInputElement).disabled)).toBe(true);
  });
});
