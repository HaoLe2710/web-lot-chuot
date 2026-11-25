'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { InventoryItem, InventoryQuery, MetadataItem, ProductTypeItem } from '@pod/global';
import { api } from '@/lib/api';

const numberFormat = new Intl.NumberFormat('vi-VN');

function formatSpecification(definition: MetadataItem | undefined, value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => formatSpecification(definition, entry)).join(', ');
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const label = definition?.config.options?.find((option) => option.value === String(value))?.label ?? String(value);
  return label + (definition?.config.unit ? ' ' + definition.config.unit : '');
}

export function InventoryList() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [productTypes, setProductTypes] = useState<ProductTypeItem[]>([]);
  const [definitions, setDefinitions] = useState<MetadataItem[]>([]);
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
      const allDefinitions: MetadataItem[] = [];
      let page = 1; let pages: number;
      do {
        const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page, pageSize: 100, includeInactive: true } } });
        if (!active || result.error) return;
        all.push(...result.data.data); pages = result.data.meta.totalPages; page += 1;
      } while (page <= pages);
      page = 1;
      do {
        const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true } } });
        if (!active || result.error) return;
        allDefinitions.push(...result.data.data); pages = result.data.meta.totalPages; page += 1;
      } while (page <= pages);
      if (active) { setProductTypes(all); setDefinitions(allDefinitions); }
    }
    void loadTypes();
    return () => { active = false; };
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const definitionsByCode = useMemo(() => new Map(definitions.map((definition) => [definition.code, definition])), [definitions]);
  function specificationSummary(item: InventoryItem) {
    const productType = productTypes.find((type) => type.id === item.productTypeId);
    const codes = productType?.defaultMetadata.schemaVersion === 2
      ? productType.defaultMetadata.attributes.filter((rule) => rule.roles.includes('stock_identity')).map((rule) => rule.code)
      : [];
    return codes.map((code) => {
      const definition = definitionsByCode.get(code);
      const value = formatSpecification(definition, item.specifications[code]);
      return value ? { code, name: definition?.name ?? code, value } : null;
    }).filter((entry): entry is { code: string; name: string; value: string } => Boolean(entry));
  }
  return <div className="mx-auto max-w-7xl">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><h1 className="text-2xl font-semibold">Phôi và tồn kho</h1><p className="mt-1 text-sm text-muted">Tồn vật lý, lượng đã giữ và khả dụng theo từng mã phôi.</p></div>
      <Link href="/inventory/new" className="inline-flex min-h-11 items-center justify-center bg-vivid-cobalt px-4 text-sm font-semibold text-white">Tạo phôi</Link>
    </div>

    <section className="mt-6 rounded-2xl border border-line bg-white p-4 sm:p-5" aria-label="Bộ lọc kho vật tư">
      <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-[2fr_1.4fr_1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); setSearch(searchDraft.trim()); setPage(1); }}>
        <div><label htmlFor="inventory-search" className="mb-1 block text-xs font-semibold">Tìm phôi</label><input id="inventory-search" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Mã hoặc tên phôi" className="min-h-10 w-full rounded-lg border border-line px-3 text-sm" /></div>
        <div><label htmlFor="inventory-type" className="mb-1 block text-xs font-semibold">Loại sản phẩm</label><select id="inventory-type" value={productTypeId} onChange={(event) => { setProductTypeId(event.target.value); setPage(1); }} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="">Tất cả loại</option>{productTypes.map((type) => <option key={type.id} value={type.id}>{type.name}{type.isActive ? '' : ' · tạm dừng'}</option>)}</select></div>
        <div><label htmlFor="inventory-status" className="mb-1 block text-xs font-semibold">Trạng thái</label><select id="inventory-status" value={status} onChange={(event) => { setStatus(event.target.value as InventoryQuery['status'] | ''); setPage(1); }} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="">Tất cả</option><option value="ACTIVE">Đang dùng</option><option value="INACTIVE">Ngừng dùng</option></select></div>
        <div><label htmlFor="inventory-sort" className="mb-1 block text-xs font-semibold">Sắp xếp</label><select id="inventory-sort" value={sort} onChange={(event) => setSort(event.target.value as NonNullable<InventoryQuery['sort']>)} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="-updatedAt">Vừa cập nhật</option><option value="-createdAt">Mới tạo</option><option value="code">Mã từ A đến Z</option><option value="-code">Mã từ Z đến A</option><option value="name">Tên từ A đến Z</option><option value="-name">Tên từ Z đến A</option><option value="available">Khả dụng tăng dần</option><option value="-available">Khả dụng giảm dần</option><option value="onHand">Tồn vật lý tăng dần</option><option value="-onHand">Tồn vật lý giảm dần</option></select></div>
        <button type="submit" className="min-h-10 self-end bg-deep-ink px-4 text-sm font-semibold text-white">Tìm kiếm</button>
      </form>
    </section>

    {error && <div role="alert" className="mt-5 rounded-xl border border-danger-line bg-danger-soft p-4 text-sm text-danger-strong">{error} <button type="button" onClick={() => void load()} className="ml-2 font-semibold underline">Thử lại</button></div>}
    <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-white" aria-label="Danh sách vật tư">
      {loading ? <div role="status" className="p-8 text-sm text-muted">Đang tải kho hàng…</div> : items.length === 0 ? <div className="p-8 text-center"><h2 className="font-semibold">Chưa có phôi phù hợp</h2><Link href="/inventory/new" className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-vivid-cobalt">Tạo phôi</Link></div> : <>
        <div className="hidden overflow-x-auto xl:block">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-ice-white text-xs text-deep-ink/70"><tr><th scope="col" className="px-4 py-3 font-semibold">Phôi</th><th scope="col" className="px-4 py-3 font-semibold">Loại sản phẩm · thông số</th><th scope="col" className="px-4 py-3 text-right font-semibold">Tồn thực tế</th><th scope="col" className="px-4 py-3 text-right font-semibold">Đã giữ</th><th scope="col" className="px-4 py-3 text-right font-semibold">Khả dụng</th><th scope="col" className="px-4 py-3 font-semibold">Trạng thái</th><th scope="col" className="px-4 py-3"><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody className="divide-y divide-line">{items.map((item) => <tr key={item.id} className="hover:bg-ice-white/60"><th scope="row" className="px-4 py-3 font-medium"><Link href={`/inventory/${item.id}`} className="font-semibold text-vivid-cobalt hover:underline">{item.name}</Link><p className="mt-0.5 font-mono text-xs text-muted">{item.code}</p></th><td className="px-4 py-3"><span>{item.productType?.name ?? 'Chưa phân loại'}</span><p className={'mt-1 text-xs font-medium '+(item.configurationStatus === 'READY' ? 'text-success' : 'text-warning-muted')}>{item.configurationStatus === 'READY' ? 'Cấu hình hợp lệ' : item.configurationStatus === 'LEGACY' ? 'Dữ liệu cũ, cần rà soát' : 'Cần rà soát'}</p>{specificationSummary(item).slice(0,2).map((spec) => <p key={spec.code} className="mt-1 text-xs"><span className="text-muted">{spec.name}: </span>{spec.value}</p>)}{specificationSummary(item).length > 2 && <p className="mt-1 text-xs text-muted">+{specificationSummary(item).length-2} thông số</p>}</td><td className="px-4 py-3 text-right tabular-nums">{numberFormat.format(item.onHandQty)} cái</td><td className="px-4 py-3 text-right tabular-nums">{numberFormat.format(item.reservedQty)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{numberFormat.format(item.availableQty)}</td><td className="px-4 py-3"><span className={`text-xs font-semibold ${item.status === 'ACTIVE' ? 'text-success' : 'text-deep-ink/65'}`}>{item.status === 'ACTIVE' ? 'Đang dùng' : 'Ngừng dùng'}</span>{item.availableQty === 0 && <span className="mt-1 block text-xs text-danger">Hết phôi</span>}</td><td className="px-4 py-3 text-right"><Link href={`/inventory/${item.id}`} className="rounded-lg px-3 py-2 text-xs font-semibold text-vivid-cobalt hover:bg-ice-white">Chi tiết</Link></td></tr>)}</tbody>
          </table>
        </div>
        <ul className="divide-y divide-line xl:hidden">{items.map((item) => <li key={item.id} className="px-4 py-4 sm:px-5">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><Link href={`/inventory/${item.id}`} className="font-semibold text-vivid-cobalt hover:underline">{item.name}</Link><p className="mt-0.5 font-mono text-xs text-muted">{item.code}</p></div><Link href={`/inventory/${item.id}`} className="inline-flex min-h-10 shrink-0 items-center px-2 text-sm font-semibold text-vivid-cobalt">Chi tiết</Link></div>
          <p className="mt-2 text-sm">{item.productType?.name ?? 'Chưa phân loại'} <span className="text-muted">·</span> {item.configurationStatus === 'READY' ? 'Cấu hình hợp lệ' : item.configurationStatus === 'LEGACY' ? 'Dữ liệu cũ, cần rà soát' : 'Cần rà soát'}</p>
          {specificationSummary(item).length > 0 && <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">{specificationSummary(item).slice(0,3).map((spec) => <div key={spec.code} className="flex gap-1"><dt className="text-muted">{spec.name}</dt><dd className="font-medium">{spec.value}</dd></div>)}</dl>}
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-xs"><div><dt className="text-muted">Tồn thực tế</dt><dd className="mt-1 font-semibold tabular-nums">{numberFormat.format(item.onHandQty)} cái</dd></div><div><dt className="text-muted">Đã giữ</dt><dd className="mt-1 font-semibold tabular-nums">{numberFormat.format(item.reservedQty)}</dd></div><div><dt className="text-muted">Khả dụng</dt><dd className={`mt-1 font-semibold tabular-nums ${item.availableQty === 0 ? 'text-danger' : ''}`}>{numberFormat.format(item.availableQty)}{item.availableQty === 0 ? ' · hết' : ''}</dd></div></dl>
          <p className="mt-2 text-xs text-muted">{item.status === 'ACTIVE' ? 'Đang dùng' : 'Ngừng dùng'}</p>
        </li>)}</ul>
      </>}
      {!loading && total > 0 && <footer className="flex flex-col gap-3 border-t border-line px-4 py-3 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><span>{numberFormat.format(total)} vật tư · Trang {page}/{totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="min-h-9 rounded-lg border border-line px-3 font-semibold text-deep-ink disabled:opacity-40">Trước</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))} className="min-h-9 rounded-lg border border-line px-3 font-semibold text-deep-ink disabled:opacity-40">Sau</button></div></footer>}
    </section>
  </div>;
}
