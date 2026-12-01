'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import type { AdminOrderListItem, AdminOrderQuery } from '@pod/global';
import { api } from '@/lib/api';

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, AdminOrderListItem>();
const columns = columnHelper.columns([
  columnHelper.accessor('orderNumber', { header: 'Mã đơn', cell: ({ row, getValue }) => <Link href={`/orders/${row.original.id}`} className="font-semibold text-vivid-cobalt hover:underline">{getValue()}</Link> }),
  columnHelper.accessor('customer.recipientName', { header: 'Khách hàng', cell: ({ row, getValue }) => <div className="min-w-36"><p className="font-medium">{getValue() ?? 'Thông tin bị giới hạn'}</p>{row.original.customer.phone && <p className="mt-1 text-xs text-muted">{row.original.customer.phone}</p>}{row.original.customer.email && <p className="mt-1 max-w-52 truncate text-xs text-muted">{row.original.customer.email}</p>}</div> }),
  columnHelper.accessor('productSummary', { header: 'Sản phẩm', cell: ({ row, getValue }) => <div className="min-w-40"><p className="max-w-64 truncate">{getValue() || 'Sản phẩm đã lưu trong đơn'}</p><p className="mt-1 text-xs text-muted">{row.original.itemCount.toLocaleString('vi-VN')} sản phẩm</p></div> }),
  columnHelper.accessor('totalAmount', { header: 'Tổng tiền', cell: ({ row, getValue }) => <span className="whitespace-nowrap font-semibold tabular-nums">{formatMoney(getValue(), row.original.currency)}</span> }),
  columnHelper.accessor('paymentStatus', { header: 'Thanh toán', cell: ({ row }) => <div><span className="font-medium">{paymentLabel(row.original.paymentStatus)}</span><p className="mt-1 text-xs text-muted">{row.original.paymentMethod ?? 'Chưa tạo'}</p></div> }),
  columnHelper.accessor('status', { header: 'Trạng thái', cell: ({ getValue }) => <StatusBadge status={getValue()} /> }),
  columnHelper.accessor('createdAt', { header: 'Ngày tạo', cell: ({ getValue }) => <time className="whitespace-nowrap text-xs text-muted" dateTime={getValue()}>{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(getValue()))}</time> }),
  columnHelper.display({ id: 'action', header: '', cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="rounded-lg px-3 py-2 text-xs font-semibold text-vivid-cobalt hover:bg-ice-white">Chi tiết</Link> }),
]);

function formatMoney(value: string, currency: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return `${value} ${currency}`;
  const grouped = (match[2] ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fractionDigits = match[3] ?? '';
  const fraction = fractionDigits && !/^0+$/.test(fractionDigits) ? `,${fractionDigits}` : '';
  return `${match[1] ?? ''}${grouped}${fraction} ${currency}`;
}

function paymentLabel(status: string): string {
  const labels: Record<string, string> = { PENDING: 'Chờ thanh toán', SUCCEEDED: 'Đã thanh toán', FAILED: 'Thất bại', EXPIRED: 'Hết hạn', CANCELLED: 'Đã hủy', NOT_CREATED: 'Chưa ghi nhận' };
  return labels[status] ?? status;
}

function StatusBadge({ status }: { status: string }) {
  const label: Record<string, string> = { PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang sản xuất', SHIPPED: 'Đang giao', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy' };
  const style = status === 'COMPLETED' ? 'bg-success-pale text-success-action' : status === 'CANCELLED' ? 'bg-neutral-soft text-neutral-muted' : status === 'PENDING' ? 'bg-warning-tint text-warning' : 'bg-ice-white text-deep-ink/75';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}>{label[status] ?? status}</span>;
}

const defaultMeta = { page: 1, pageSize: 25, total: 0, totalPages: 0 };

export function OrderList() {
  const [rows, setRows] = useState<AdminOrderListItem[]>([]);
  const [meta, setMeta] = useState(defaultMeta);
  const [page, setPage] = useState(1);
  const [orderSearchDraft, setOrderSearchDraft] = useState('');
  const [customerSearchDraft, setCustomerSearchDraft] = useState('');
  const [filters, setFilters] = useState<Omit<AdminOrderQuery, 'page' | 'pageSize'>>({ sort: '-createdAt' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const table = useTable({ features, columns, data: rows, getRowId: (row) => row.id });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query: AdminOrderQuery = { page, pageSize: 25, ...filters };
      const result = await api.GET('/api/v1/admin/orders', { params: { query } });
      if (result.error) {
        setError(result.error.detail ?? 'Không tải được danh sách đơn hàng.');
        setRows([]);
        setMeta(defaultMeta);
      } else {
        setRows(result.data.data);
        setMeta(result.data.meta);
      }
    } catch {
      setError('Không kết nối được API đơn hàng.');
      setRows([]);
      setMeta(defaultMeta);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => { void load(); }, [load]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters((current) => {
      const next = { ...current };
      if (orderSearchDraft.trim()) next.search = orderSearchDraft.trim();
      else delete next.search;
      if (customerSearchDraft.trim()) next.customerSearch = customerSearchDraft.trim();
      else delete next.customerSearch;
      return next;
    });
  }

  function updateFilter(key: 'status' | 'paymentStatus' | 'paymentMethod', value: string) {
    setPage(1);
    setFilters((current) => {
      const next = { ...current };
      if (!value) delete next[key];
      else if (key === 'status') next.status = value as NonNullable<AdminOrderQuery['status']>;
      else if (key === 'paymentStatus') next.paymentStatus = value as NonNullable<AdminOrderQuery['paymentStatus']>;
      else next.paymentMethod = value as NonNullable<AdminOrderQuery['paymentMethod']>;
      return next;
    });
  }

  const visibleRows = table.getRowModel().rows;
  return <div className="mx-auto w-full max-w-[1440px]">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><h1 className="text-2xl font-semibold">Đơn hàng</h1><p className="mt-1 text-sm text-muted">{meta.total.toLocaleString('vi-VN')} đơn trong hệ thống</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-10 items-center justify-center gap-2 self-start border border-line bg-white px-3 text-sm font-semibold hover:bg-ice-white disabled:opacity-50 sm:self-auto"><RefreshCw aria-hidden="true" className="h-4 w-4" />Làm mới</button>
    </div>

    <section aria-label="Bộ lọc đơn hàng" className="mt-6 rounded-2xl border border-line bg-white p-4">
      <form onSubmit={applySearch} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1.2fr_1fr_1fr_1fr_auto]">
        <label className="relative"><span className="sr-only">Tìm mã đơn</span><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input value={orderSearchDraft} onChange={(event) => setOrderSearchDraft(event.target.value)} placeholder="Mã đơn hàng" className="min-h-11 w-full rounded-xl border border-line pl-9 pr-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10" /></label>
        <label><span className="sr-only">Tìm khách hàng theo thông tin liên hệ</span><input value={customerSearchDraft} onChange={(event) => setCustomerSearchDraft(event.target.value)} placeholder="Tên, email hoặc số điện thoại" className="min-h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10" /></label>
        <select aria-label="Lọc trạng thái đơn" value={filters.status ?? ''} onChange={(event) => updateFilter('status', event.target.value)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Tất cả trạng thái</option><option value="PENDING">Chờ xác nhận</option><option value="CONFIRMED">Đã xác nhận</option><option value="PROCESSING">Đang sản xuất</option><option value="SHIPPED">Đang giao</option><option value="COMPLETED">Hoàn tất</option><option value="CANCELLED">Đã hủy</option></select>
        <select aria-label="Lọc trạng thái thanh toán" value={filters.paymentStatus ?? ''} onChange={(event) => updateFilter('paymentStatus', event.target.value)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Mọi thanh toán</option><option value="PENDING">Chờ thanh toán</option><option value="SUCCEEDED">Đã thanh toán</option><option value="FAILED">Thất bại</option><option value="EXPIRED">Hết hạn</option><option value="CANCELLED">Đã hủy</option></select>
        <select aria-label="Lọc phương thức thanh toán" value={filters.paymentMethod ?? ''} onChange={(event) => updateFilter('paymentMethod', event.target.value)} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Mọi phương thức</option><option value="COD">COD</option><option value="BANK_TRANSFER">Chuyển khoản</option><option value="ONLINE">Trực tuyến</option></select>
        <button type="submit" className="min-h-11 bg-vivid-cobalt px-4 text-sm font-semibold text-white hover:bg-vivid-cobalt/90">Tìm kiếm</button>
      </form>
    </section>

    {error && <div role="alert" className="mt-4 flex flex-col gap-3 rounded-xl border border-danger-line bg-danger-soft p-4 text-sm text-danger-strong sm:flex-row sm:items-center sm:justify-between"><p>{error}</p><button type="button" onClick={() => void load()} className="inline-flex min-h-9 items-center gap-2 self-start font-semibold"><RefreshCw aria-hidden="true" className="h-4 w-4" />Thử lại</button></div>}
    <section aria-label="Danh sách đơn hàng" className="mt-5 overflow-hidden rounded-2xl border border-line bg-white">
      <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[1080px] text-left text-sm"><thead className="bg-ice-white">{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id} scope="col" className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-deep-ink/70">{header.isPlaceholder ? null : <table.FlexRender header={header} />}</th>)}</tr>)}</thead><tbody className="divide-y divide-line">{loading ? <tr><td colSpan={8} role="status" className="p-8 text-sm text-muted">Đang tải đơn hàng…</td></tr> : visibleRows.map((row) => <tr key={row.id} className="align-middle hover:bg-ice-white/60">{row.getAllCells().map((cell) => <td key={cell.id} className="px-4 py-4"><table.FlexRender cell={cell} /></td>)}</tr>)}</tbody></table></div>
      <ul className="divide-y divide-line lg:hidden">{loading ? <li role="status" className="p-5 text-sm text-muted">Đang tải đơn hàng…</li> : rows.map((row) => <li key={row.id} className="space-y-3 p-4"><div className="flex items-start justify-between gap-3"><div><Link href={`/orders/${row.id}`} className="font-semibold text-vivid-cobalt hover:underline">{row.orderNumber}</Link><p className="mt-1 text-xs text-muted">{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.createdAt))}</p></div><StatusBadge status={row.status} /></div><div><p className="font-medium">{row.customer.recipientName ?? 'Thông tin bị giới hạn'}</p><p className="mt-1 text-xs text-muted">{row.productSummary || 'Sản phẩm đã lưu trong đơn'} · {row.itemCount.toLocaleString('vi-VN')} sản phẩm</p></div><div className="flex items-center justify-between gap-3 border-t border-line pt-3"><span className="font-semibold tabular-nums">{formatMoney(row.totalAmount, row.currency)}</span><Link href={`/orders/${row.id}`} className="min-h-9 px-3 py-2 text-sm font-semibold text-vivid-cobalt">Chi tiết</Link></div></li>)}</ul>
      {!loading && rows.length === 0 && <div className="px-5 py-12 text-center"><p className="font-semibold">{error ? 'Không tải được danh sách' : 'Chưa có đơn phù hợp'}</p><p className="mt-2 text-sm text-muted">{error ? 'Kiểm tra kết nối rồi thử lại.' : 'Thay đổi bộ lọc để xem các đơn hàng khác.'}</p></div>}
      <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-muted">Trang {meta.page} / {Math.max(meta.totalPages, 1)} · {meta.total.toLocaleString('vi-VN')} kết quả</p><div className="flex items-center gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-40"><ChevronLeft aria-hidden="true" className="h-4 w-4" />Trước</button><button type="button" disabled={page >= meta.totalPages || loading} onClick={() => setPage((current) => current + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-40">Sau<ChevronRight aria-hidden="true" className="h-4 w-4" /></button></div></div>
    </section>
  </div>;
}
