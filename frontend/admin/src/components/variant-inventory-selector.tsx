'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { InventoryDetail, InventoryItem, MetadataItem } from '@pod/global';
import { api } from '@/lib/api';

const inputClass = 'min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function formatSpecification(definition: MetadataItem | undefined, value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => formatSpecification(definition, entry)).join(', ');
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const label = definition?.config.options?.find((option) => option.value === String(value))?.label ?? String(value);
  return `${label}${definition?.config.unit ? ` ${definition.config.unit}` : ''}`;
}

export function VariantInventorySelector({
  value,
  productTypeId,
  attributes,
  selectedItem,
  onChange,
  label,
  currentProductId,
}: Readonly<{
  value: string | null;
  productTypeId: string | null;
  attributes: MetadataItem[];
  selectedItem: InventoryItem | null;
  onChange: (item: InventoryItem | null) => void;
  label: string;
  currentProductId?: string;
}>) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [filterCode, setFilterCode] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [choices, setChoices] = useState<InventoryItem[]>([]);
  const [usageDetail, setUsageDetail] = useState<InventoryDetail | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (requestedPage: number, append: boolean) => {
    if (!productTypeId) { setChoices([]); setTotalPages(0); return; }
    setLoading(true);
    const result = await api.GET('/api/v1/admin/inventory/items', {
      params: { query: {
        page: requestedPage,
        pageSize: 25,
        productTypeId,
        status,
        sort: 'code',
        ...(filterCode && filterValue !== '' ? { specificationCode: filterCode, specificationValue: filterValue } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      } },
    });
    if (result.error) { setError(result.error.detail ?? 'Không thể tìm phôi phù hợp.'); setLoading(false); return; }
    setChoices((current) => append ? [...current, ...result.data.data.filter((item) => !current.some((entry) => entry.id === item.id))] : result.data.data);
    setPage(requestedPage); setTotalPages(result.data.meta.totalPages); setError(''); setLoading(false);
  }, [filterCode, filterValue, productTypeId, search, status]);

  useEffect(() => { const timer = setTimeout(() => { void load(1, false); }, 180); return () => clearTimeout(timer); }, [load]);
  useEffect(() => {
    let active = true;
    if (!value) { setUsageDetail(null); return () => { active = false; }; }
    void api.GET('/api/v1/admin/inventory/items/{id}', { params: { path: { id: value } } }).then((result) => {
      if (active && result.data) setUsageDetail(result.data.data);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [value]);

  const resolvedSelected = selectedItem ?? usageDetail?.item ?? null;
  const selectedIsCompatible = !resolvedSelected || resolvedSelected.productTypeId === productTypeId;
  const filterDefinition = attributes.find((attribute) => attribute.code === filterCode);

  return <div className="rounded-xl bg-ice-white p-3">
    <label className="mb-1.5 block text-xs font-semibold" htmlFor={`${label}-search`}>{label}</label>
    {value && resolvedSelected && <div className={`mt-3 rounded-xl border bg-white p-3 ${selectedIsCompatible ? 'border-line' : 'border-warning-line'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-sm font-semibold">{resolvedSelected.name}</p><p className="mt-0.5 font-mono text-[11px] text-muted">{resolvedSelected.code} · {resolvedSelected.productType?.name ?? 'Chưa phân loại'}</p></div><button type="button" onClick={() => { onChange(null); setUsageDetail(null); }} className="text-xs font-semibold text-danger-action">Bỏ chọn</button></div>
      {!selectedIsCompatible && <p className="mt-2 text-xs text-warning">Phôi này thuộc loại sản phẩm khác. Chọn phôi tương thích để lưu ánh xạ mới.</p>}
      {resolvedSelected.status === 'INACTIVE' && <p className="mt-2 text-xs font-semibold text-danger-strong">Phôi đã tạm dừng; không thể dùng cho biến thể đang hoạt động.</p>}
      {resolvedSelected.configurationStatus !== 'READY' && <p className="mt-2 text-xs text-warning">Cấu hình {resolvedSelected.configurationStatus === 'LEGACY' ? 'cũ' : 'cần rà soát'}; cập nhật thủ công trong trang chi tiết phôi.</p>}
      <p className="mt-2 text-xs text-muted">Còn {resolvedSelected.availableQty} {resolvedSelected.unit === 'piece' ? 'cái' : resolvedSelected.unit} khả dụng, {resolvedSelected.onHandQty} đang có, {resolvedSelected.reservedQty} đã giữ</p>
      {attributes.length > 0 && <p className="mt-2 text-xs text-deep-ink/75">{attributes.map((definition) => { const formatted = formatSpecification(definition, resolvedSelected.specifications[definition.code]); return formatted ? `${definition.name}: ${formatted}` : ''; }).filter(Boolean).join(' · ')}</p>}
      <p className="mt-1 text-xs font-medium text-deep-ink">Các sản phẩm dùng cùng phôi sẽ chia sẻ chung số lượng tồn.</p>
      {usageDetail && usageDetail.variants.filter((variant) => variant.productId !== currentProductId).length > 0 && <div className="mt-2 border-t border-line pt-2"><p className="text-xs font-semibold text-muted">Đang được dùng chung bởi</p><ul className="mt-1 space-y-1">{usageDetail.variants.filter((variant) => variant.productId !== currentProductId).map((variant) => <li key={variant.id} className="text-xs"><Link className="font-semibold text-vivid-cobalt hover:underline" href={`/products/${variant.productId}/edit`}>{variant.productName}</Link><span className="text-muted"> · {variant.sku} · {variant.status === 'ACTIVE' ? 'đang hoạt động' : 'tạm dừng'}</span></li>)}</ul></div>}
    </div>}
    {!productTypeId ? <p className="mt-2 text-xs text-muted">Chọn loại sản phẩm có cấu hình phôi mới trước để tìm thêm phôi tương thích.</p> : <>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <input id={`${label}-search`} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo mã hoặc tên phôi" className={inputClass} />
        <select aria-label={`Lọc trạng thái phôi · ${label}`} value={status} onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')} className={inputClass}><option value="ACTIVE">Phôi đang dùng</option><option value="INACTIVE">Phôi đã tạm dừng</option></select>
      </div>
      {attributes.length > 0 && <div className="mt-2 grid gap-2 sm:grid-cols-2"><div><label className="mb-1 block text-[10px] font-semibold" htmlFor={`${label}-filter-code`}>Lọc theo thông số</label><select id={`${label}-filter-code`} value={filterCode} onChange={(event) => { setFilterCode(event.target.value); setFilterValue(''); }} className={inputClass}><option value="">Tất cả thông số</option>{attributes.map((attribute) => <option key={attribute.id} value={attribute.code}>{attribute.name}</option>)}</select></div>{filterDefinition && <div><label className="mb-1 block text-[10px] font-semibold" htmlFor={`${label}-filter-value`}>{filterDefinition.name}</label><FilterValue definition={filterDefinition} value={filterValue} onChange={setFilterValue} /></div>}</div>}
      {error && <p role="alert" className="mt-2 text-xs text-danger-secondary">{error}</p>}
      <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-line bg-white p-1" role="listbox" aria-label={`Phôi phù hợp · ${label}`}>
        {choices.map((item) => <button type="button" role="option" aria-selected={value === item.id} key={item.id} onClick={() => onChange(item)} className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-cobalt-soft focus-visible:outline-2 focus-visible:outline-vivid-cobalt ${value === item.id ? 'bg-cobalt-soft' : ''}`}><span className="min-w-0"><span className="block truncate text-xs font-semibold">{item.name}</span><span className="mt-0.5 block truncate font-mono text-[10px] text-muted">{item.code}</span><span className="mt-0.5 block truncate text-[10px] text-muted">{attributes.map((definition) => { const formatted = formatSpecification(definition, item.specifications[definition.code]); return formatted ? `${definition.name}: ${formatted}` : ''; }).filter(Boolean).join(' · ')}</span></span><span className="shrink-0 text-right text-[10px] text-muted">Còn {item.availableQty} {item.unit === 'piece' ? 'cái' : item.unit}</span></button>)}
        {!loading && choices.length === 0 && <p className="p-3 text-xs text-muted">Không có phôi {status === 'ACTIVE' ? 'đang dùng' : 'đã tạm dừng'} phù hợp{search.trim() ? ' với nội dung tìm kiếm' : ''}.</p>}
        {loading && <p role="status" className="p-3 text-xs text-muted">Đang tìm phôi…</p>}
      </div>
      {page < totalPages && <button type="button" disabled={loading} onClick={() => void load(page + 1, true)} className="mt-2 min-h-9 rounded-lg border border-line bg-white px-3 text-xs font-semibold disabled:opacity-50">Tải thêm phôi</button>}
      {totalPages > 0 && <p className="mt-1 text-[10px] text-muted">Trang {page} / {totalPages} · {choices.length} kết quả đã tải</p>}
    </>}
  </div>;
}

function FilterValue({ definition, value, onChange }: { definition: MetadataItem; value: string; onChange: (value: string) => void }) {
  if (definition.dataType === 'select' || definition.dataType === 'multi_select') return <select id={`${definition.code}-inventory-filter`} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}><option value="">Mọi giá trị</option>{(definition.config.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
  if (definition.dataType === 'boolean') return <select id={`${definition.code}-inventory-filter`} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}><option value="">Mọi giá trị</option><option value="true">Có</option><option value="false">Không</option></select>;
  return <input id={`${definition.code}-inventory-filter`} type={definition.dataType === 'number' ? 'number' : 'search'} value={value} onChange={(event) => onChange(event.target.value)} placeholder={definition.config.unit ? `Giá trị (${definition.config.unit})` : 'Nhập giá trị'} className={inputClass} />;
}
