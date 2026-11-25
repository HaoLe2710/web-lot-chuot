'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import type { InventoryItem, MetadataItem } from '@pod/global';
import { api } from '@/lib/api';

const numberFormat = new Intl.NumberFormat('vi-VN');
const inputClass = 'min-h-11 w-full border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-2 focus:ring-vivid-cobalt/20';

function formatValue(definition: MetadataItem | undefined, value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => formatValue(definition, entry)).join(', ');
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value !== 'string' && typeof value !== 'number') return '—';
  const label = definition?.config.options?.find((option) => option.value === String(value))?.label ?? String(value);
  return `${label}${definition?.config.unit ? ` ${definition.config.unit}` : ''}`;
}

type Props = Readonly<{
  open: boolean;
  productTypeId: string;
  productTypeName: string;
  attributes: MetadataItem[];
  initialSelected: InventoryItem[];
  excludedIds: string[];
  mode: 'multiple' | 'single';
  onClose: () => void;
  onConfirm: (items: InventoryItem[]) => void;
}>;

export function InventoryPicker({ open, productTypeId, productTypeName, attributes, initialSelected, excludedIds, mode, onClose, onConfirm }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const requestId = useRef(0);
  const initialSelectedRef = useRef(initialSelected);
  initialSelectedRef.current = initialSelected;
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [selected, setSelected] = useState<Map<string, InventoryItem>>(new Map());
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [specificationCode, setSpecificationCode] = useState('');
  const [specificationValue, setSpecificationValue] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const totalPages = Math.max(1, Math.ceil(total / 20));
  const excluded = useMemo(() => new Set(excludedIds), [excludedIds]);
  const filteredAttribute = attributes.find((attribute) => attribute.code === specificationCode);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setSelected(new Map(initialSelectedRef.current.map((item) => [item.id, item])));
    setSearchDraft(''); setSearch(''); setSpecificationCode(''); setSpecificationValue(''); setStatusFilter('ACTIVE'); setPage(1); setError('');
  }, [open]);

  const load = useCallback(async (requestedPage: number) => {
    const request = ++requestId.current;
    setLoading(true); setError('');
    try {
      const result = await api.GET('/api/v1/admin/inventory/items', { params: { query: {
        page: requestedPage, pageSize: 20, productTypeId, sort: 'code',
        ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
        ...(search ? { search } : {}),
        ...(specificationCode && specificationValue !== '' ? { specificationCode, specificationValue } : {}),
      } } });
      if (request !== requestId.current) return;
      if (result.error) { setError(result.error.detail ?? 'Không tải được danh sách phôi.'); setItems([]); setTotal(0); }
      else { setItems(result.data.data); setTotal(result.data.meta.total); setPage(requestedPage); }
    } catch {
      if (request === requestId.current) { setError('Không kết nối được kho vật tư.'); setItems([]); setTotal(0); }
    } finally { if (request === requestId.current) setLoading(false); }
  }, [productTypeId, search, specificationCode, specificationValue, statusFilter]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => { void load(1); }, 150);
    return () => clearTimeout(timer);
  }, [load, open]);

  function toggle(item: InventoryItem) {
    if (!selected.has(item.id) && (item.configurationStatus !== 'READY' || item.status !== 'ACTIVE' || excluded.has(item.id))) return;
    setSelected((current) => {
      const next = mode === 'single' ? new Map<string, InventoryItem>() : new Map(current);
      if (current.has(item.id)) next.delete(item.id); else next.set(item.id, item);
      return next;
    });
  }

  function confirmSelection() {
    const chosen = [...selected.values()];
    const initialIds = new Set(initialSelected.map((item) => item.id));
    if (!chosen.length || chosen.some((item) => (item.configurationStatus !== 'READY' || item.status !== 'ACTIVE' || excluded.has(item.id)) && !initialIds.has(item.id))) return;
    onConfirm(chosen);
    onClose();
  }

  return <dialog ref={dialogRef} aria-labelledby="inventory-picker-title" aria-describedby="inventory-picker-description" onCancel={(event) => { event.preventDefault(); onClose(); }} onClose={onClose} className="m-auto max-h-[min(92dvh,56rem)] w-[min(96vw,68rem)] max-w-none border border-line bg-white p-0 text-deep-ink shadow-lg backdrop:bg-deep-ink/35">
    <div className="flex max-h-[min(92dvh,56rem)] flex-col">
      <header className="flex items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
        <div><h2 id="inventory-picker-title" className="text-xl font-semibold">Chọn phôi</h2><p id="inventory-picker-description" className="mt-1 text-sm text-muted">{productTypeName}</p></div>
        <button type="button" aria-label="Đóng bộ chọn phôi" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center border border-line hover:bg-ice-white"><X aria-hidden="true" className="h-4 w-4" /></button>
      </header>

      <div className="grid gap-3 border-b border-line px-4 py-4 sm:px-6 md:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(9rem,1fr)_minmax(9rem,1fr)_minmax(8rem,.8fr)]">
        <form className="relative" onSubmit={(event) => { event.preventDefault(); setSearch(searchDraft.trim()); setPage(1); }}><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><label htmlFor="inventory-picker-search" className="sr-only">Tìm mã hoặc tên phôi</label><input id="inventory-picker-search" type="search" placeholder="Tìm mã hoặc tên phôi" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} className={`${inputClass} pl-9`} /></form>
        <div><label htmlFor="inventory-picker-attribute" className="mb-1 block text-xs font-medium">Lọc thông số</label><select id="inventory-picker-attribute" value={specificationCode} onChange={(event) => { setSpecificationCode(event.target.value); setSpecificationValue(''); setPage(1); }} className={inputClass}><option value="">Tất cả thông số</option>{attributes.map((attribute) => <option key={attribute.id} value={attribute.code}>{attribute.name}</option>)}</select></div>
        {filteredAttribute && <div><label htmlFor="inventory-picker-value" className="mb-1 block text-xs font-medium">{filteredAttribute.name}</label>{filteredAttribute.config.options?.length ? <select id="inventory-picker-value" aria-label={`Lọc ${filteredAttribute.name}`} value={specificationValue} onChange={(event) => { setSpecificationValue(event.target.value); setPage(1); }} className={inputClass}><option value="">Tất cả giá trị</option>{filteredAttribute.config.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : filteredAttribute.dataType === 'boolean' ? <select id="inventory-picker-value" aria-label={`Lọc ${filteredAttribute.name}`} value={specificationValue} onChange={(event) => { setSpecificationValue(event.target.value); setPage(1); }} className={inputClass}><option value="">Tất cả giá trị</option><option value="true">Có</option><option value="false">Không</option></select> : <input id="inventory-picker-value" aria-label={`Lọc ${filteredAttribute.name}`} type={filteredAttribute.dataType === 'number' ? 'number' : 'text'} min={filteredAttribute.config.min} max={filteredAttribute.config.max} step={filteredAttribute.dataType === 'number' ? filteredAttribute.config.step ?? 'any' : undefined} value={specificationValue} onChange={(event) => { setSpecificationValue(event.target.value); setPage(1); }} className={inputClass} />}</div>}
        <div><label htmlFor="inventory-picker-status" className="mb-1 block text-xs font-medium">Trạng thái</label><select id="inventory-picker-status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as typeof statusFilter); setPage(1); }} className={inputClass}><option value="ACTIVE">Đang dùng</option><option value="INACTIVE">Tạm dừng</option><option value="ALL">Tất cả</option></select></div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {selected.size > 0 && <div className="flex flex-wrap items-center gap-2 border-b border-line bg-ice-white/60 px-4 py-3 sm:px-6"><span className="mr-1 text-xs font-semibold">Đã chọn {selected.size}</span>{[...selected.values()].map((item) => <span key={item.id} className="inline-flex max-w-full items-center gap-1 border border-line bg-white px-2 py-1 text-xs"><span className="truncate">{item.code}</span><button type="button" aria-label={`Bỏ chọn ${item.code}`} onClick={() => setSelected((current) => { const next = new Map(current); next.delete(item.id); return next; })} className="text-muted hover:text-deep-ink"><X aria-hidden="true" className="h-3 w-3" /></button></span>)}</div>}
        {error && <div role="alert" className="mx-4 mt-4 border-l-2 border-vibrant-coral bg-ice-white px-3 py-2 text-sm sm:mx-6">{error} <button type="button" onClick={() => void load(page)} className="font-semibold text-vivid-cobalt underline">Thử lại</button></div>}
        <div className="hidden min-h-0 flex-1 overflow-auto px-4 py-3 sm:px-6 lg:block">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-line bg-ice-white text-xs text-muted"><tr><th scope="col" className="w-12 px-3 py-3"><span className="sr-only">Chọn</span></th><th scope="col" className="min-w-48 px-3 py-3">Phôi</th>{attributes.map((attribute) => <th key={attribute.id} scope="col" className="min-w-28 px-3 py-3">{attribute.name}</th>)}<th scope="col" className="whitespace-nowrap px-3 py-3 text-right">Khả dụng</th><th scope="col" className="px-3 py-3">Trạng thái</th></tr></thead>
            <tbody className="divide-y divide-line">
              {!loading && !error && items.map((item) => {
                const isSelected = selected.has(item.id);
                const alreadyUsed = excluded.has(item.id) && !isSelected;
                const ready = item.configurationStatus === 'READY';
                const inactive = item.status === 'INACTIVE';
                const disabled = !ready || inactive || alreadyUsed;
                return <tr key={item.id} className={`${isSelected ? 'bg-ice-white' : ''} ${disabled ? 'opacity-55' : 'hover:bg-ice-white/50'}`}>
                  <td className="px-3 py-3"><input type={mode === 'single' ? 'radio' : 'checkbox'} name="inventory-picker-choice" aria-label={`Chọn ${item.code}`} checked={isSelected} disabled={disabled} onChange={() => toggle(item)} className="h-4 w-4 accent-vivid-cobalt disabled:opacity-50" /></td>
                  <th scope="row" className="px-3 py-3 text-left"><p className="font-semibold">{item.name}</p><p className="mt-0.5 font-mono text-xs text-muted">{item.code}</p></th>
                  {attributes.map((attribute) => <td key={attribute.id} className="px-3 py-3 text-sm">{formatValue(attribute, item.specifications[attribute.code])}</td>)}
                  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{numberFormat.format(item.availableQty)} {item.unit === 'piece' ? 'cái' : item.unit}</td>
                  <td className="px-3 py-3"><span className={`text-xs font-medium ${inactive ? 'text-deep-ink/70' : ready ? 'text-success' : 'text-warning-muted'}`}>{inactive ? 'Tạm dừng' : ready ? item.availableQty === 0 ? 'Hết phôi' : 'Sẵn sàng' : item.configurationStatus === 'LEGACY' ? 'Dữ liệu cũ, cần rà soát' : 'Cần rà soát'}</span>{alreadyUsed && <span className="mt-1 block text-[10px] text-muted">Đang dùng trong biến thể khác</span>}</td>
                </tr>;
              })}
              {loading && <tr><td colSpan={attributes.length + 4} className="px-4 py-12 text-center text-sm text-muted" role="status">Đang tìm phôi…</td></tr>}
              {!loading && !error && items.length === 0 && <tr><td colSpan={attributes.length + 4} className="px-4 py-12 text-center text-sm text-muted">Không tìm thấy phôi phù hợp.</td></tr>}
            </tbody>
          </table>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-auto px-4 lg:hidden" aria-label="Danh sách phôi">
          {!loading && !error && items.map((item) => {
            const isSelected = selected.has(item.id);
            const alreadyUsed = excluded.has(item.id) && !isSelected;
            const ready = item.configurationStatus === 'READY';
            const inactive = item.status === 'INACTIVE';
            const disabled = !ready || inactive || alreadyUsed;
            return <li key={item.id} className={`${isSelected ? 'bg-ice-white/70' : ''} py-3`}>
              <label className={`flex min-h-11 items-start gap-3 ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'}`}>
                <input type={mode === 'single' ? 'radio' : 'checkbox'} name="inventory-picker-choice" aria-label={`Chọn ${item.code}`} checked={isSelected} disabled={disabled} onChange={() => toggle(item)} className="mt-1 h-4 w-4 shrink-0 accent-vivid-cobalt disabled:opacity-50" />
                <span className="min-w-0 flex-1"><span className="flex items-start justify-between gap-2"><span className="font-semibold">{item.name}</span><span className={`shrink-0 text-xs font-medium ${inactive ? 'text-deep-ink/70' : ready ? 'text-success' : 'text-warning-muted'}`}>{inactive ? 'Tạm dừng' : ready ? item.availableQty === 0 ? 'Hết phôi' : 'Sẵn sàng' : item.configurationStatus === 'LEGACY' ? 'Cần chuẩn hóa' : 'Cần rà soát'}</span></span><span className="mt-0.5 block font-mono text-xs text-muted">{item.code}</span></span>
              </label>
              <dl className="ml-7 mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">{attributes.map((attribute) => <div key={attribute.id} className="flex min-w-0 gap-1"><dt className="truncate text-muted">{attribute.name}:</dt><dd className="truncate font-medium">{formatValue(attribute, item.specifications[attribute.code])}</dd></div>)}<div className="flex gap-1"><dt className="text-muted">Khả dụng:</dt><dd className="font-semibold tabular-nums">{numberFormat.format(item.availableQty)} cái</dd></div></dl>
              {alreadyUsed && <p className="ml-7 mt-1 text-xs text-muted">Đang dùng trong biến thể khác</p>}
            </li>;
          })}
          {loading && <li role="status" className="py-12 text-center text-sm text-muted">Đang tìm phôi…</li>}
          {!loading && !error && items.length === 0 && <li className="py-12 text-center text-sm text-muted">Không tìm thấy phôi phù hợp.</li>}
        </ul>
        <footer className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"><p className="text-xs text-muted">{numberFormat.format(total)} phôi phù hợp, trang {page}/{totalPages}</p><div className="flex items-center justify-between gap-2 sm:justify-end"><div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => void load(page - 1)} className="inline-flex min-h-9 items-center gap-1 border border-line px-3 text-xs font-semibold disabled:opacity-40"><ChevronLeft aria-hidden="true" className="h-4 w-4" />Trước</button><button type="button" disabled={page >= totalPages || loading} onClick={() => void load(page + 1)} className="inline-flex min-h-9 items-center gap-1 border border-line px-3 text-xs font-semibold disabled:opacity-40">Sau<ChevronRight aria-hidden="true" className="h-4 w-4" /></button></div><div className="flex gap-2"><button type="button" onClick={onClose} className="min-h-10 border border-line px-4 text-sm font-semibold">Hủy</button><button type="button" disabled={selected.size === 0} onClick={confirmSelection} className="inline-flex min-h-10 items-center gap-2 bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-45"><Check aria-hidden="true" className="h-4 w-4" />{mode === 'single' ? 'Chọn phôi' : `Xác nhận ${selected.size} phôi`}</button></div></div></footer>
      </div>
    </div>
  </dialog>;
}
