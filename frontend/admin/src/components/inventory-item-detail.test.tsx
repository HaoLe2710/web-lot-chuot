import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryItem } from '@pod/global';

const apiMock = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: apiMock }));

import { api } from '@/lib/api';
import { InventoryItemDetail } from './inventory-item-detail';

const item: InventoryItem = {
  id: 'inv_test',
  code: 'MAT-TEST',
  name: 'Test blank',
  itemType: 'Blank',
  productTypeId: null,
  productType: null,
  specifications: {},
  legacySpecifications: {},
  configurationStatus: 'LEGACY',
  configurationIssues: ['Review required'],
  onHandQty: 100,
  reservedQty: 0,
  availableQty: 100,
  unit: 'piece',
  status: 'ACTIVE',
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};
const operationKey = '11111111-1111-4111-8111-111111111111';
const successfulMutation = {
  data: { data: { item, movement: { id: 'stm_test' } } },
  response: new Response(null, { status: 201 }),
};

function mockReads() {
  for (let cycle = 0; cycle < 2; cycle += 1) {
    apiMock.GET.mockResolvedValueOnce({
      data: { data: { item, variants: [] } },
      response: new Response(),
    });
    apiMock.GET.mockResolvedValueOnce({
      data: { data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
      response: new Response(),
    });
  }
}

describe('Inventory receipt and adjustment requests', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    apiMock.GET.mockReset();
    apiMock.POST.mockReset();
    mockReads();
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(operationKey);
  });

  it('renders the piece unit as Vietnamese in details and receipt dialog', async () => {
    render(<InventoryItemDetail itemId={item.id} />);

    await screen.findByText('Đơn vị');
    expect(screen.getByText('Đơn vị').parentElement?.textContent).toContain('cái');
    expect(screen.queryByText('piece', { exact: true })).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: /Nhập kho/ }));
    expect((await screen.findAllByText(/tồn hiện tại 100 cái/)).length).toBeGreaterThan(0);
  });

  it('puts stock operations ahead of the secondary edit action', async () => {
    render(<InventoryItemDetail itemId={item.id} />);
    await screen.findByText('Đơn vị');

    const receipt = screen.getByRole('button', { name: 'Nhập kho' });
    const adjustment = screen.getByRole('button', { name: 'Điều chỉnh tồn' });
    const edit = screen.getByRole('link', { name: 'Chỉnh sửa vật tư' });
    expect(receipt.compareDocumentPosition(adjustment) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(adjustment.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(receipt.className).toContain('bg-vivid-cobalt');
  });

  it('sends the receipt payload and retries an uncertain request with the same key and payload', async () => {
    apiMock.POST.mockRejectedValueOnce(new TypeError('simulated network interruption'));
    apiMock.POST.mockResolvedValueOnce(successfulMutation);
    render(<InventoryItemDetail itemId={item.id} />);

    fireEvent.click(await screen.findByRole('button', { name: /Nhập kho/ }));
    fireEvent.change(await screen.findByLabelText('Số lượng nhập *'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: 'Initial receipt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/Mất kết nối trước khi nhận xác nhận/);
    expect(screen.queryByText('Đã ghi nhận phiếu nhập kho.')).toBeNull();
    expect(apiMock.POST).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại cùng yêu cầu' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    expect(await screen.findByText('Đã ghi nhận phiếu nhập kho.')).toBeTruthy();
    expect(apiMock.POST).toHaveBeenCalledTimes(2);

    const calls = vi.mocked(api.POST).mock.calls;
    expect(calls[0]?.[0]).toBe('/api/v1/admin/inventory/items/{id}/receipts');
    expect(calls[0]?.[1]).toMatchObject({
      params: { path: { id: item.id }, header: { 'idempotency-key': operationKey } },
      body: { quantity: 100, note: 'Initial receipt' },
    });
    expect(calls[1]?.[1]).toEqual(calls[0]?.[1]);
  });

  it('sends the adjustment payload under the generated OpenAPI header contract', async () => {
    apiMock.POST.mockResolvedValueOnce(successfulMutation);
    render(<InventoryItemDetail itemId={item.id} />);

    fireEvent.click(await screen.findByRole('button', { name: /Điều chỉnh tồn/ }));
    fireEvent.change(await screen.findByLabelText('Mức điều chỉnh *'), { target: { value: '-5' } });
    fireEvent.change(screen.getByLabelText('Lý do *'), { target: { value: 'Cycle count' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => expect(apiMock.POST).toHaveBeenCalledTimes(1));
    expect(apiMock.POST).toHaveBeenCalledWith('/api/v1/admin/inventory/items/{id}/adjustments', {
      params: { path: { id: item.id }, header: { 'idempotency-key': operationKey } },
      body: { quantityDelta: -5, reason: 'Cycle count' },
    });
    expect(await screen.findByText('Đã ghi nhận điều chỉnh tồn kho.')).toBeTruthy();
  });

  it('does not send a second request when confirmation is double-clicked', async () => {
    let resolveMutation: ((value: unknown) => void) | undefined;
    apiMock.POST.mockImplementationOnce(() => new Promise((resolve) => { resolveMutation = resolve; }));
    render(<InventoryItemDetail itemId={item.id} />);

    fireEvent.click(await screen.findByRole('button', { name: /Nhập kho/ }));
    fireEvent.change(await screen.findByLabelText('Số lượng nhập *'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    const confirm = await screen.findByRole('button', { name: 'Xác nhận' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(apiMock.POST).toHaveBeenCalledTimes(1);

    await act(async () => resolveMutation?.(successfulMutation));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});
