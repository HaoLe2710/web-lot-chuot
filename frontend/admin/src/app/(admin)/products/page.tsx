'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, Image as ImageIcon, Plus, RefreshCw, Search } from 'lucide-react';
import type { AdminProductListItem, AdminProductQuery, CategoryItem, PageMeta, ProductTypeItem } from '@pod/global';
import { formatPriceRange } from '@pod/global';
import { api } from '@/lib/api';

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, AdminProductListItem>();
const columns = columnHelper.columns([
  columnHelper.accessor('name', { header: 'Sản phẩm', cell: ({ row, getValue }) => <div className="flex min-w-56 items-center gap-3"><span aria-label="Chưa có ảnh sản phẩm" role="img" className="grid h-12 w-12 shrink-0 place-items-center border border-line bg-ice-white text-muted"><ImageIcon aria-hidden="true" className="h-5 w-5" strokeWidth={1.6} /></span><div className="min-w-0"><Link href={`/products/${row.original.id}/edit`} className="line-clamp-2 font-semibold text-deep-ink hover:text-vivid-cobalt">{getValue()}</Link><p className="mt-1 truncate text-xs text-muted">/{row.original.slug}</p></div></div> }),
  columnHelper.accessor('productType.name', { header: 'Loại sản phẩm', cell: ({ getValue }) => <span className="text-sm text-deep-ink/80">{getValue()}</span> }),
  columnHelper.accessor('categories', { header: 'Danh mục', cell: ({ getValue }) => <span className="block max-w-40 truncate text-sm text-deep-ink/75">{getValue().map((category) => category.name).join(', ') || 'Chưa gán'}</span> }),
  columnHelper.accessor('variantCount', { header: 'Biến thể', cell: ({ getValue }) => <span className="text-sm tabular-nums">{getValue()}</span> }),
  columnHelper.accessor('minPrice', { header: 'Khoảng giá', cell: ({ row }) => <span className="whitespace-nowrap text-sm">{formatPriceRange(row.original.minPrice, row.original.maxPrice)}</span> }),
  columnHelper.accessor('status', { header: 'Trạng thái', cell: ({ getValue }) => <StatusBadge status={getValue()} /> }),
  columnHelper.accessor('updatedAt', { header: 'Cập nhật', cell: ({ getValue }) => <time className="whitespace-nowrap text-xs text-muted" dateTime={getValue()}>{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(getValue()))}</time> }),
  columnHelper.display({ id: 'actions', header: 'Thao tác', cell: ({ row }) => <ProductActions item={row.original} /> }),
]);

function StatusBadge({ status }: { status: AdminProductListItem['status'] }) {
  const style = status === 'ACTIVE' ? 'bg-success-pale text-success-action' : status === 'ARCHIVED' ? 'bg-neutral-soft text-neutral-muted' : 'bg-warning-tint text-warning';
  const label = status === 'ACTIVE' ? 'Đang bán' : status === 'ARCHIVED' ? 'Đã lưu trữ' : 'Bản nháp';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${style}`}>{label}</span>;
}

function ProductActions({ item }: { item: AdminProductListItem }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmAction, setConfirmAction] = useState<'publish' | 'unpublish' | 'archive' | null>(null);

  async function transition(action: 'publish' | 'unpublish' | 'archive') {
    setBusy(true);
    setError('');
    const result = action === 'publish'
      ? await api.POST('/api/v1/admin/catalog/products/{id}/publish', { params: { path: { id: item.id } } })
      : action === 'unpublish'
        ? await api.POST('/api/v1/admin/catalog/products/{id}/unpublish', { params: { path: { id: item.id } } })
        : await api.POST('/api/v1/admin/catalog/products/{id}/archive', { params: { path: { id: item.id } } });
    setBusy(false);
    if (result.error) {
      setError(result.error.detail ?? 'Không thể cập nhật trạng thái sản phẩm.');
      return;
    }
    setConfirmAction(null);
    router.refresh();
    window.dispatchEvent(new Event('catalog-refresh'));
  }

  const actionLabel = confirmAction === 'publish' ? 'Xuất bản' : confirmAction === 'unpublish' ? 'Gỡ bán' : 'Lưu trữ';
  const dialogTitle = confirmAction === 'publish' ? 'Xuất bản sản phẩm?' : confirmAction === 'unpublish' ? 'Gỡ sản phẩm khỏi cửa hàng?' : 'Lưu trữ sản phẩm?';
  const dialogDescription = confirmAction === 'publish'
    ? 'Sản phẩm sẽ xuất hiện trong catalog công khai.'
    : confirmAction === 'unpublish'
      ? 'Sản phẩm sẽ chuyển về bản nháp và bị ẩn khỏi catalog công khai.'
      : 'Sản phẩm sẽ không còn xuất hiện trong catalog công khai. Dữ liệu và biến thể được giữ lại.';
  return <div className="flex min-w-28 flex-col items-start gap-1"><div className="flex items-center gap-2"><Link href={`/products/${item.id}/edit`} className="text-xs font-semibold text-vivid-cobalt hover:underline" aria-label={`Sửa ${item.name}`}>Sửa</Link>{item.status !== 'ARCHIVED' && <><button type="button" disabled={busy} onClick={() => { setError(''); setConfirmAction('archive'); }} className="text-xs font-semibold text-danger-action hover:underline">Lưu trữ</button>{item.status === 'DRAFT' && <button type="button" disabled={busy} onClick={() => { setError(''); setConfirmAction('publish'); }} className="text-xs font-semibold text-success-action hover:underline">Xuất bản</button>}{item.status === 'ACTIVE' && <button type="button" disabled={busy} onClick={() => { setError(''); setConfirmAction('unpublish'); }} className="text-xs font-semibold text-warning hover:underline">Gỡ bán</button>}</>}{item.status !== 'ARCHIVED' && <AlertDialog.Root open={confirmAction !== null} onOpenChange={(open) => { if (!open) setConfirmAction(null); }}><AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-40 bg-deep-ink/35" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-white p-6 shadow-lg"><AlertDialog.Title className="text-lg font-semibold">{dialogTitle}</AlertDialog.Title><AlertDialog.Description className="mt-2 text-sm leading-6 text-muted">{dialogDescription}</AlertDialog.Description>{error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}<div className="mt-5 flex justify-end gap-2"><AlertDialog.Cancel asChild><button className="min-h-10 rounded-xl border border-line px-3 text-sm font-medium">Hủy</button></AlertDialog.Cancel><AlertDialog.Action asChild><button type="button" onClick={(event) => { event.preventDefault(); if (confirmAction) void transition(confirmAction); }} disabled={busy} className="min-h-10 rounded-xl bg-vivid-cobalt px-3 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : actionLabel}</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>}</div>{error && confirmAction === null && <span className="max-w-44 text-[11px] text-danger">{error}</span>}</div>;
}

const defaultMeta: PageMeta = { page: 1, pageSize: 20, total: 0, totalPages: 0 };

export default function ProductListPage() {
  const [rows, setRows] = useState<AdminProductListItem[]>([]);
  const [meta, setMeta] = useState<PageMeta>(defaultMeta);
  const [types, setTypes] = useState<ProductTypeItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [filters, setFilters] = useState<Omit<AdminProductQuery, 'page' | 'pageSize'>>({ sort: '-updatedAt' });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const table = useTable({ features, columns, data: rows, getRowId: (row) => row.id });

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    const query: AdminProductQuery = { page, pageSize: 20, ...filters };
    const result = await api.GET('/api/v1/admin/catalog/products', { params: { query } });
    if (result.error) {
      setError(result.error.detail ?? 'Không thể tải danh sách sản phẩm.');
      setRows([]);
      setMeta(defaultMeta);
      setBusy(false);
      return;
    }
    setRows(result.data.data);
    setMeta(result.data.meta);
    setBusy(false);
  }, [filters, page]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener('catalog-refresh', refresh);
    return () => window.removeEventListener('catalog-refresh', refresh);
  }, [load]);
  useEffect(() => {
    void Promise.all([
      api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page: 1, pageSize: 100 } } }),
      api.GET('/api/v1/admin/catalog/categories', { params: { query: { page: 1, pageSize: 100 } } }),
    ]).then(([typeResult, categoryResult]) => {
      if (typeResult.data) setTypes(typeResult.data.data);
      if (categoryResult.data) setCategories(categoryResult.data.data);
    });
  }, []);

  function applySearch() {
    setPage(1);
    setFilters((current) => {
      const next = { ...current };
      if (searchDraft.trim()) next.search = searchDraft.trim();
      else delete next.search;
      return next;
    });
  }
  function updateFilter(key: 'status' | 'productTypeId' | 'categoryId', value: string) {
    setPage(1);
    setFilters((current) => {
      const next = { ...current };
      if (!value) delete next[key];
      else if (key === 'status') next.status = value as NonNullable<AdminProductQuery['status']>;
      else next[key] = value;
      return next;
    });
  }
  function updateSort(value: NonNullable<AdminProductQuery['sort']>) {
    setPage(1);
    setFilters((current) => ({ ...current, sort: value }));
  }

  const visibleRows = table.getRowModel().rows;

  return <div className="w-full">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-semibold">Sản phẩm</h1><p className="mt-1 text-sm text-muted">{meta.total.toLocaleString('vi-VN')} sản phẩm</p></div><Link href="/products/new" className="inline-flex min-h-11 items-center justify-center gap-2 bg-vivid-cobalt px-4 text-sm font-semibold text-white active:opacity-90"><Plus className="h-4 w-4" />Tạo sản phẩm</Link></div>
    <section aria-label="Bộ lọc sản phẩm" className="mt-6 rounded-2xl border border-line bg-white p-3 sm:p-4"><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1.5fr)_repeat(3,minmax(9rem,1fr))_auto]"><form className="relative" onSubmit={(event) => { event.preventDefault(); applySearch(); }}><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input aria-label="Tìm sản phẩm" placeholder="Tìm theo tên…" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10" /></form><select aria-label="Lọc trạng thái" value={filters.status ?? ''} onChange={(event) => updateFilter('status', event.target.value)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Tất cả trạng thái</option><option value="DRAFT">Bản nháp</option><option value="ACTIVE">Đang bán</option><option value="ARCHIVED">Đã lưu trữ</option></select><select aria-label="Lọc loại sản phẩm" value={filters.productTypeId ?? ''} onChange={(event) => updateFilter('productTypeId', event.target.value)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Tất cả loại</option>{types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select><select aria-label="Lọc danh mục" value={filters.categoryId ?? ''} onChange={(event) => updateFilter('categoryId', event.target.value)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Tất cả danh mục</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><select aria-label="Sắp xếp" value={filters.sort ?? '-updatedAt'} onChange={(event) => updateSort(event.target.value as NonNullable<AdminProductQuery['sort']>)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="-updatedAt">Mới cập nhật</option><option value="-createdAt">Mới tạo</option><option value="name">Tên từ A đến Z</option><option value="-name">Tên từ Z đến A</option><option value="price">Giá thấp trước</option><option value="-price">Giá cao trước</option></select></div></section>
    {error && <div role="alert" className="mt-4 flex flex-col gap-3 rounded-2xl border border-danger-line bg-danger-soft p-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-danger-strong">{error}</p><button onClick={() => void load()} className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-danger-strong"><RefreshCw className="h-4 w-4" />Thử lại</button></div>}
    <section className="mt-4 overflow-hidden border-y border-line bg-white">
      <div className="hidden overflow-x-auto xl:block"><table className="w-full min-w-[940px] border-collapse text-left"><thead className="bg-ice-white">{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id} scope="col" className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted">{header.isPlaceholder ? null : <table.FlexRender header={header} />}</th>)}</tr>)}</thead><tbody className="divide-y divide-line">{busy ? Array.from({ length: 5 }, (_, index) => <tr key={index}><td colSpan={8} className="px-4 py-5"><span className="block h-4 animate-pulse motion-reduce:animate-none rounded bg-ice-white" /></td></tr>) : visibleRows.map((row) => <tr key={row.id} className="align-middle hover:bg-ice-white/60">{row.getAllCells().map((cell) => <td key={cell.id} className="px-4 py-4"><table.FlexRender cell={cell} /></td>)}</tr>)}</tbody></table></div>
      <ul className="divide-y divide-line xl:hidden">{busy ? <li role="status" className="p-5 text-sm text-muted">Đang tải sản phẩm…</li> : rows.map((item) => <li key={item.id} className="space-y-3 p-4 sm:p-5">
        <div className="flex items-start gap-3"><span aria-label="Chưa có ảnh sản phẩm" role="img" className="grid h-12 w-12 shrink-0 place-items-center border border-line bg-ice-white text-muted"><ImageIcon aria-hidden="true" className="h-5 w-5" strokeWidth={1.6} /></span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><Link href={`/products/${item.id}/edit`} className="min-w-0 font-semibold text-deep-ink hover:text-vivid-cobalt">{item.name}</Link><StatusBadge status={item.status} /></div><p className="mt-1 truncate text-xs text-muted">/{item.slug}</p></div></div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs"><div><dt className="text-muted">Loại sản phẩm</dt><dd className="mt-0.5 font-medium">{item.productType.name}</dd></div><div><dt className="text-muted">Danh mục</dt><dd className="mt-0.5 truncate font-medium">{item.categories.map((category) => category.name).join(', ') || 'Chưa gán'}</dd></div><div><dt className="text-muted">Biến thể</dt><dd className="mt-0.5 font-medium tabular-nums">{item.variantCount}</dd></div><div><dt className="text-muted">Khoảng giá</dt><dd className="mt-0.5 font-medium">{formatPriceRange(item.minPrice, item.maxPrice)}</dd></div></dl>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2"><time className="text-xs text-muted" dateTime={item.updatedAt}>{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(item.updatedAt))}</time><ProductActions item={item} /></div>
      </li>)}</ul>
      {!busy && rows.length === 0 && <div className="px-5 py-14 text-center"><p className="font-semibold">{error ? 'Không tải được dữ liệu' : 'Chưa có sản phẩm phù hợp'}</p><p className="mt-2 text-sm text-muted">{error ? 'Kiểm tra kết nối rồi thử tải lại.' : 'Điều chỉnh bộ lọc hoặc tạo sản phẩm đầu tiên.'}</p>{!error && <Link href="/products/new" className="mt-4 inline-flex min-h-10 items-center gap-2 bg-vivid-cobalt px-4 text-sm font-semibold text-white active:opacity-90"><Plus className="h-4 w-4" />Tạo sản phẩm</Link>}</div>}
      <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-muted">Trang {meta.page} / {Math.max(meta.totalPages, 1)} · {meta.total.toLocaleString('vi-VN')} kết quả</p><div className="flex items-center gap-2"><button disabled={page <= 1 || busy} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-40"><ChevronLeft className="h-4 w-4" />Trước</button><button disabled={page >= meta.totalPages || busy} onClick={() => setPage((current) => current + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-40">Sau<ChevronRight className="h-4 w-4" /></button></div></div>
    </section>
  </div>;
}
