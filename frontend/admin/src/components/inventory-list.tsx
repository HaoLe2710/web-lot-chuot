'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { InventoryItem, InventoryQuery, ProductTypeItem } from '@pod/global';
import { api } from '@/lib/api';

const numberFormat = new Intl.NumberFormat('vi-VN');

export function InventoryList() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [productTypes, setProductTypes] = useState<ProductTypeItem[]>([]);
  const [productTypeId, setProductTypeId] = useState('');
  const [status, setStatus] = useState<InventoryQuery['status'] | ''>('');
  const [sort, setSort] = useState<NonNullable<InventoryQuery['sort']>>('-updatedAt');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const query: InventoryQuery = {
      page,
      pageSize,
      sort,
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(productTypeId ? { productTypeId } : {}),
      ...(status ? { status } : {}),
    };
    try {
      const result = await api.GET('/api/v1/admin/inventory/items', { params: { query } });
      if (result.error) {
        setError(result.error.detail ?? 'Không tải được kho vật tư.');
        setItems([]);
        setTotal(0);
      } else {
        setItems(result.data.data);
        setTotal(result.data.meta.total);
      }
    } catch {
      setError('Không kết nối được API kho vật tư.');
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, productTypeId, search, sort, status]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let active = true;
    async function loadTypes() {
      const all: ProductTypeItem[] = [];
      let page = 1; let pages: number;
      do {
        const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page, pageSize: 100, includeInactive: true } } });
        if (!active || result.error) return;
        all.push(...result.data.data); pages = result.data.meta.totalPages; page += 1;
      } while (page <= pages);
      if (active) setProductTypes(all);
    }
    void loadTypes();
    return () => { active = false; };
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return <div className="mx-auto max-w-7xl">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-xs font-bold uppercase tracking-[.16em] text-vivid-cobalt">Vật tư sản xuất</p><h1 className="mt-1 text-3xl font-semibold tracking-[-.04em]">Kho hàng</h1><p className="mt-2 text-sm text-deep-ink/70">Theo dõi tồn vật lý, lượng giữ chỗ và số lượng còn khả dụng.</p></div>
      <Link href="/inventory/new" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white">+ Tạo vật tư</Link>
    </div>

    <section className="mt-6 rounded-2xl border border-line bg-white p-4 sm:p-5" aria-label="Bộ lọc kho vật tư">
      <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-[2fr_1.4fr_1fr_1fr_auto]" onSubmit={(event) => event.preventDefault()}>
        <div><label htmlFor="inventory-search" className="mb-1 block text-xs font-semibold">Tìm mã hoặc tên</label><input id="inventory-search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="MAT-MOUSEPAD-9040" className="min-h-10 w-full rounded-lg border border-line px-3 text-sm" /></div>
        <div><label htmlFor="inventory-type" className="mb-1 block text-xs font-semibold">Product Type</label><select id="inventory-type" value={productTypeId} onChange={(event) => { setProductTypeId(event.target.value); setPage(1); }} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="">Mọi Product Type</option>{productTypes.map((type) => <option key={type.id} value={type.id}>{type.name}{type.isActive ? '' : ' · tạm dừng'}</option>)}</select></div>
        <div><label htmlFor="inventory-status" className="mb-1 block text-xs font-semibold">Trạng thái</label><select id="inventory-status" value={status} onChange={(event) => { setStatus(event.target.value as InventoryQuery['status'] | ''); setPage(1); }} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="">Tất cả</option><option value="ACTIVE">Đang dùng</option><option value="INACTIVE">Ngừng dùng</option></select></div>
        <div><label htmlFor="inventory-sort" className="mb-1 block text-xs font-semibold">Sắp xếp</label><select id="inventory-sort" value={sort} onChange={(event) => setSort(event.target.value as NonNullable<InventoryQuery['sort']>)} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="-updatedAt">Vừa cập nhật</option><option value="-createdAt">Mới tạo</option><option value="code">Mã A–Z</option><option value="-code">Mã Z–A</option><option value="name">Tên A–Z</option><option value="-name">Tên Z–A</option><option value="available">Khả dụng tăng dần</option><option value="-available">Khả dụng giảm dần</option><option value="onHand">Tồn vật lý tăng dần</option><option value="-onHand">Tồn vật lý giảm dần</option></select></div>
        <button type="submit" className="min-h-10 self-end rounded-lg border border-line px-4 text-sm font-semibold hover:bg-ice-white">Tìm kiếm</button>
      </form>
    </section>

    {error && <div role="alert" className="mt-5 rounded-xl border border-[#F0C4B7] bg-[#FFF4F0] p-4 text-sm text-[#8F3220]">{error} <button type="button" onClick={() => void load()} className="ml-2 font-semibold underline">Thử lại</button></div>}
    <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-white" aria-label="Danh sách vật tư">
      {loading ? <div role="status" className="p-8 text-sm text-muted">Đang tải kho hàng…</div> : items.length === 0 ? <div className="p-8 text-center"><h2 className="font-semibold">Chưa có vật tư phù hợp</h2><p className="mt-1 text-sm text-muted">Tạo vật tư để bắt đầu theo dõi tồn kho.</p></div> : <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-ice-white text-xs text-deep-ink/70"><tr><th scope="col" className="px-4 py-3 font-semibold">Phôi</th><th scope="col" className="px-4 py-3 font-semibold">Product Type / kiểm tra</th><th scope="col" className="px-4 py-3 text-right font-semibold">Tồn hiện có</th><th scope="col" className="px-4 py-3 text-right font-semibold">Đã giữ</th><th scope="col" className="px-4 py-3 text-right font-semibold">Khả dụng</th><th scope="col" className="px-4 py-3 font-semibold">Trạng thái</th><th scope="col" className="px-4 py-3"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody className="divide-y divide-line">{items.map((item) => <tr key={item.id} className="hover:bg-ice-white/60"><th scope="row" className="px-4 py-3 font-medium"><Link href={`/inventory/${item.id}`} className="font-semibold text-vivid-cobalt hover:underline">{item.name}</Link><p className="mt-0.5 font-mono text-xs text-muted">{item.code}</p></th><td className="px-4 py-3"><span>{item.productType?.name ?? 'Chưa phân loại'}</span><p className={`mt-1 text-[10px] font-medium ${item.configurationStatus === 'READY' ? 'text-[#28633B]' : 'text-[#8F5A00]'}`}>{item.configurationStatus === 'READY' ? 'Cấu hình hợp lệ' : item.configurationStatus === 'LEGACY' ? 'Legacy · cần rà soát' : 'Cần rà soát'}</p></td><td className="px-4 py-3 text-right tabular-nums">{numberFormat.format(item.onHandQty)} {item.unit}</td><td className="px-4 py-3 text-right tabular-nums">{numberFormat.format(item.reservedQty)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{numberFormat.format(item.availableQty)}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.status === 'ACTIVE' ? 'bg-[#E7F5EC] text-[#28633B]' : 'bg-[#F1F2F5] text-deep-ink/65'}`}>{item.status === 'ACTIVE' ? 'Đang dùng' : 'Ngừng dùng'}</span></td><td className="px-4 py-3 text-right"><Link href={`/inventory/${item.id}`} className="rounded-lg px-3 py-2 text-xs font-semibold text-vivid-cobalt hover:bg-ice-white">Chi tiết</Link></td></tr>)}</tbody>
        </table>
      </div>}
      {!loading && total > 0 && <footer className="flex flex-col gap-3 border-t border-line px-4 py-3 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><span>{numberFormat.format(total)} vật tư · Trang {page}/{totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="min-h-9 rounded-lg border border-line px-3 font-semibold text-deep-ink disabled:opacity-40">Trước</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))} className="min-h-9 rounded-lg border border-line px-3 font-semibold text-deep-ink disabled:opacity-40">Sau</button></div></footer>}
    </section>
  </div>;
}
