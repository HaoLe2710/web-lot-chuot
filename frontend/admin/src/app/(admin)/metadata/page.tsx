'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import type { MetadataItem } from '@pod/global';
import { slugify } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  code: z.string().min(1, 'Nhập mã thuộc tính.').regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch dưới.'),
  name: z.string().trim().min(1, 'Nhập tên thuộc tính.').max(160),
  dataType: z.enum(['text', 'number', 'boolean', 'select', 'multi_select']),
  required: z.boolean(),
  unit: z.string().max(24),
  min: z.string(), max: z.string(), step: z.string(), precision: z.string(), minLength: z.string(), maxLength: z.string(),
});
type FormValues = z.infer<typeof schema>;
type OptionRow = { value: string; label: string };
type StatusFilter = 'all' | 'active' | 'inactive';
const emptyValues: FormValues = { code: '', name: '', dataType: 'text', required: false, unit: '', min: '', max: '', step: '', precision: '', minLength: '', maxLength: '' };
const inputClass = 'min-h-11 w-full border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-2 focus:ring-vivid-cobalt/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt disabled:bg-ice-white';
const pageSize = 25;

function formValues(item: MetadataItem): FormValues {
  return {
    code: item.code, name: item.name, dataType: item.dataType, required: item.config.required ?? false,
    unit: item.config.unit ?? '', min: item.config.min?.toString() ?? '', max: item.config.max?.toString() ?? '',
    step: item.config.step?.toString() ?? '', precision: item.config.precision?.toString() ?? '',
    minLength: item.config.minLength?.toString() ?? '', maxLength: item.config.maxLength?.toString() ?? '',
  };
}

function typeLabel(type: MetadataItem['dataType']): string {
  return ({ text: 'Văn bản', number: 'Số', boolean: 'Có / Không', select: 'Chọn một', multi_select: 'Chọn nhiều' })[type];
}

function optionSummary(item: MetadataItem): string {
  if (item.dataType === 'select' || item.dataType === 'multi_select') {
    const options = item.config.options ?? [];
    return options.length ? `${options.slice(0, 2).map(({ label }) => label).join(', ')}${options.length > 2 ? ` +${options.length - 2}` : ''}` : 'Chưa có lựa chọn';
  }
  if (item.dataType === 'number') {
    const min = item.config.min === undefined ? '−∞' : item.config.min;
    const max = item.config.max === undefined ? '+∞' : item.config.max;
    return `${min} đến ${max}${item.config.unit ? ` ${item.config.unit}` : ''}`;
  }
  return item.config.unit ?? '—';
}

export default function MetadataPage() {
  const [items, setItems] = useState<MetadataItem[]>([]);
  const [selected, setSelected] = useState<MetadataItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [optionRows, setOptionRows] = useState<OptionRow[]>([]);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, watch, reset, setValue, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: emptyValues });
  const dataType = watch('dataType');
  const selectedUsageCount = selected ? selected.usage.productTypes + selected.usage.products + selected.usage.inventoryItems : 0;

  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); setSearch(searchDraft.trim()); }, 250);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const load = useCallback(async () => {
    setLoading(true);
    const all: MetadataItem[] = [];
    let requestedPage = 1;
    let totalPages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page: requestedPage, pageSize: 100, includeInactive: true, ...(search ? { search } : {}) } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được thuộc tính.'); setLoading(false); return; }
      all.push(...result.data.data);
      totalPages = result.data.meta.totalPages;
      requestedPage += 1;
    } while (requestedPage <= totalPages);
    setItems(all);
    setError('');
    setLoading(false);
  }, [search]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    reset(selected ? formValues(selected) : emptyValues);
    setOptionRows(selected?.config.options?.map(({ value, label }) => ({ value, label })) ?? []);
    setError('');
  }, [selected, reset]);

  const filtered = useMemo(() => items.filter((item) => statusFilter === 'all' || (statusFilter === 'active' ? item.isActive : !item.isActive)), [items, statusFilter]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  const submit = handleSubmit(async (values) => {
    const options = optionRows.map(({ value, label }) => ({ value: value.trim(), label: label.trim() })).filter(({ value, label }) => value || label);
    if ((values.dataType === 'select' || values.dataType === 'multi_select') && options.length === 0) { setError('Thêm ít nhất một lựa chọn.'); return; }
    if (options.some(({ value, label }) => !value || !label || value.length > 120 || label.length > 160)) { setError('Mỗi lựa chọn cần giá trị và nhãn hợp lệ.'); return; }
    if (new Set(options.map((option) => option.value)).size !== options.length) { setError('Mỗi giá trị lựa chọn phải duy nhất.'); return; }
    const numeric = (text: string): number | undefined => text.trim() ? Number(text) : undefined;
    const min = values.dataType === 'number' ? numeric(values.min) : undefined;
    const max = values.dataType === 'number' ? numeric(values.max) : undefined;
    const step = values.dataType === 'number' ? numeric(values.step) : undefined;
    const precision = values.dataType === 'number' && values.precision.trim() ? Number(values.precision) : undefined;
    const minLength = values.dataType === 'text' && values.minLength.trim() ? Number(values.minLength) : undefined;
    const maxLength = values.dataType === 'text' && values.maxLength.trim() ? Number(values.maxLength) : undefined;
    if ([min, max, step, precision, minLength, maxLength].some((value) => value !== undefined && !Number.isFinite(value))) { setError('Giới hạn phải là số hợp lệ.'); return; }
    if (min !== undefined && max !== undefined && min > max) { setError('Giá trị nhỏ nhất không thể lớn hơn giá trị lớn nhất.'); return; }
    if (step !== undefined && step <= 0) { setError('Bước số phải lớn hơn 0.'); return; }
    if (precision !== undefined && (!Number.isInteger(precision) || precision < 0 || precision > 12)) { setError('Số lẻ tối đa phải từ 0 đến 12.'); return; }
    if (minLength !== undefined && (!Number.isInteger(minLength) || minLength < 0)) { setError('Độ dài tối thiểu phải là số nguyên không âm.'); return; }
    if (maxLength !== undefined && (!Number.isInteger(maxLength) || maxLength < 1)) { setError('Độ dài tối đa phải là số nguyên dương.'); return; }
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) { setError('Độ dài tối thiểu không thể lớn hơn tối đa.'); return; }
    const config = {
      schemaVersion: 1 as const,
      required: values.required,
      ...(values.unit.trim() && (values.dataType === 'text' || values.dataType === 'number') ? { unit: values.unit.trim() } : {}),
      ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(step !== undefined ? { step } : {}),
      ...(precision !== undefined ? { precision } : {}), ...(minLength !== undefined ? { minLength } : {}), ...(maxLength !== undefined ? { maxLength } : {}),
      ...(['select', 'multi_select'].includes(values.dataType) ? { options } : {}),
    };
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/metadata/{id}', { params: { path: { id: selected.id } }, body: { name: values.name, config } })
      : await api.POST('/api/v1/admin/catalog/metadata', { body: { code: values.code, name: values.name, dataType: values.dataType, config } });
    if (result.error) { setError(result.error.detail ?? 'Không lưu được thuộc tính.'); setBusy(false); return; }
    setBusy(false); setSelected(null); setEditing(false); reset(emptyValues); await load();
  });

  async function toggle(item: MetadataItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/metadata/{id}', { params: { path: { id: item.id } }, body: { isActive: !item.isActive } });
    if (result.error) setError(result.error.detail ?? 'Không đổi được trạng thái.'); else await load();
  }

  if (editing) {
    return <div className="mx-auto max-w-5xl">
      <button type="button" onClick={() => { setEditing(false); setSelected(null); setError(''); }} className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-vivid-cobalt focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt"><ArrowLeft aria-hidden="true" className="h-4 w-4" />Quay lại danh sách</button>
      <div className="border-b border-line pb-4"><h1 className="text-2xl font-semibold">{selected ? 'Sửa thuộc tính' : 'Thêm thuộc tính'}</h1>{selected && <p className="mt-1 font-mono text-xs text-muted">{selected.code}</p>}</div>
      {selectedUsageCount > 0 && selected && <p role="status" className="mt-4 border-l-2 border-sunny-yellow bg-ice-white px-4 py-3 text-sm">Đang dùng: {selected.usage.productTypes} loại sản phẩm, {selected.usage.products} sản phẩm, {selected.usage.inventoryItems} phôi</p>}
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div><label htmlFor="metadata-name" className="mb-1.5 block text-sm font-medium">Tên thuộc tính *</label><input id="metadata-name" {...register('name')} className={inputClass} autoFocus />{errors.name && <FieldError>{errors.name.message}</FieldError>}</div>
          {!selected && <div><label htmlFor="metadata-code" className="mb-1.5 block text-sm font-medium">Mã thuộc tính *</label><div className="flex gap-2"><input id="metadata-code" {...register('code')} className={`${inputClass} font-mono`} /><button type="button" onClick={() => setValue('code', slugify(watch('name')).replaceAll('-', '_'), { shouldDirty: true })} className="min-h-11 shrink-0 border border-line px-3 text-xs font-semibold">Gợi ý mã</button></div>{errors.code && <FieldError>{errors.code.message}</FieldError>}</div>}
          <div><label htmlFor="metadata-type" className="mb-1.5 block text-sm font-medium">Kiểu dữ liệu</label><select id="metadata-type" disabled={!!selected} {...register('dataType')} className={inputClass}><option value="text">Văn bản</option><option value="number">Số</option><option value="boolean">Có / Không</option><option value="select">Chọn một</option><option value="multi_select">Chọn nhiều</option></select></div>
          <label className="flex min-h-11 items-center gap-3 border border-line px-3 text-sm"><input type="checkbox" {...register('required')} className="h-4 w-4 accent-vivid-cobalt" />Bắt buộc mặc định</label>
        </div>
        {dataType === 'number' && <fieldset className="border-t border-line pt-4"><legend className="mb-3 text-sm font-semibold">Giới hạn số</legend><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{(['min', 'max', 'step'] as const).map((key) => <div key={key}><label htmlFor={`metadata-${key}`} className="mb-1 block text-xs font-medium">{key === 'min' ? 'Tối thiểu' : key === 'max' ? 'Tối đa' : 'Bước'}</label><input id={`metadata-${key}`} type="number" step="any" {...register(key)} className={inputClass} /></div>)}<div><label htmlFor="metadata-precision" className="mb-1 block text-xs font-medium">Số lẻ tối đa</label><input id="metadata-precision" type="number" min={0} max={12} step={1} {...register('precision')} className={inputClass} /></div><div><label htmlFor="metadata-unit" className="mb-1 block text-xs font-medium">Đơn vị chuẩn</label><input id="metadata-unit" {...register('unit')} className={inputClass} /></div></div></fieldset>}
        {dataType === 'text' && <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2"><div><label htmlFor="metadata-minLength" className="mb-1 block text-xs font-medium">Độ dài tối thiểu</label><input id="metadata-minLength" type="number" min={0} step={1} {...register('minLength')} className={inputClass} /></div><div><label htmlFor="metadata-maxLength" className="mb-1 block text-xs font-medium">Độ dài tối đa</label><input id="metadata-maxLength" type="number" min={1} step={1} {...register('maxLength')} className={inputClass} /></div></div>}
        {(dataType === 'select' || dataType === 'multi_select') && <fieldset className="border-t border-line pt-4"><div className="flex items-center justify-between gap-3"><legend className="text-sm font-semibold">Lựa chọn</legend><button type="button" onClick={() => setOptionRows((current) => [...current, { value: '', label: '' }])} className="inline-flex min-h-9 items-center gap-1 border border-line px-3 text-xs font-semibold"><Plus aria-hidden="true" className="h-3.5 w-3.5" />Thêm lựa chọn</button></div><div className="mt-3 divide-y divide-line border-y border-line">{optionRows.map((option, index) => <div key={`${index}-${option.value}`} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"><div><label htmlFor={`option-value-${index}`} className="mb-1 block text-xs font-medium">Giá trị chuẩn</label><input id={`option-value-${index}`} value={option.value} onChange={(event) => setOptionRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, value: event.target.value } : row))} className={`${inputClass} font-mono`} /></div><div><label htmlFor={`option-label-${index}`} className="mb-1 block text-xs font-medium">Nhãn hiển thị</label><input id={`option-label-${index}`} value={option.label} onChange={(event) => setOptionRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, label: event.target.value } : row))} className={inputClass} /></div><div className="flex items-end"><button type="button" aria-label={`Xóa lựa chọn ${index + 1}`} onClick={() => setOptionRows((current) => current.filter((_, rowIndex) => rowIndex !== index))} className="min-h-11 border border-line px-3 text-xs font-semibold text-danger">Xóa</button></div></div>)}{optionRows.length === 0 && <p className="py-4 text-sm text-muted">Chưa có lựa chọn.</p>}</div></fieldset>}
        {error && <p role="alert" className="border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => { setEditing(false); setSelected(null); setError(''); }} className="min-h-11 border border-line px-4 text-sm font-semibold">Hủy</button><button disabled={busy} className="min-h-11 bg-vivid-cobalt px-5 text-sm font-semibold text-white active:opacity-90 disabled:opacity-50">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo thuộc tính'}</button></div>
      </form>
    </div>;
  }

  return <div className="w-full">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-semibold">Thuộc tính</h1><p className="mt-1 text-sm text-muted">{items.length.toLocaleString('vi-VN')} thuộc tính</p></div><button type="button" onClick={() => { setSelected(null); setEditing(true); }} className="inline-flex min-h-11 items-center justify-center gap-2 bg-vivid-cobalt px-4 text-sm font-semibold text-white"><Plus aria-hidden="true" className="h-4 w-4" />Thêm thuộc tính</button></div>
    <div className="mt-5 flex flex-col gap-2 border-y border-line py-3 sm:flex-row sm:items-center">
      <form className="relative min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchDraft.trim()); }}><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input type="search" aria-label="Tìm thuộc tính" placeholder="Tìm theo tên hoặc mã" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} className={`${inputClass} pl-9`} /></form>
      <select aria-label="Lọc trạng thái" value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value as StatusFilter); }} className={`${inputClass} sm:w-52`}><option value="all">Mọi trạng thái</option><option value="active">Đang dùng</option><option value="inactive">Tạm dừng</option></select>
    </div>
    {error && <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm"><span>{error}</span><button type="button" onClick={() => void load()} className="min-h-9 font-semibold text-vivid-cobalt">Thử lại</button></div>}
    <div className="mt-4 space-y-3 lg:hidden">
      {loading ? <p role="status" className="py-10 text-center text-sm text-muted">Đang tải thuộc tính…</p> : pageItems.map((item) => <article key={item.id} className="border-b border-line py-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words font-semibold">{item.name}</h2><code className="mt-1 block break-all font-mono text-xs text-muted">{item.code}</code></div><span className="inline-flex shrink-0 items-center gap-2 text-xs"><span aria-hidden="true" className={'h-2 w-2 ' + (item.isActive ? 'bg-success-strong' : 'bg-deep-ink/30')} />{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs"><div><dt className="text-muted">Kiểu</dt><dd className="mt-0.5 font-medium">{typeLabel(item.dataType)}</dd></div><div><dt className="text-muted">Đang dùng</dt><dd className="mt-0.5 font-medium">{item.usage.productTypes} loại, {item.usage.products} sản phẩm, {item.usage.inventoryItems} phôi</dd></div><div className="col-span-2"><dt className="text-muted">Giá trị</dt><dd className="mt-0.5 break-words">{optionSummary(item)}</dd></div></dl>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => { setSelected(item); setEditing(true); }} className="min-h-10 border border-line px-3 text-sm font-semibold text-vivid-cobalt">Sửa</button><button type="button" onClick={() => void toggle(item)} className="min-h-10 px-3 text-sm font-semibold">{item.isActive ? 'Tạm dừng' : 'Kích hoạt'}</button></div>
      </article>)}
      {!loading && pageItems.length === 0 && <div className="py-10 text-center"><p className="font-semibold">{filtered.length ? 'Không có thuộc tính ở trang này' : 'Chưa có thuộc tính phù hợp'}</p>{filtered.length === 0 && <button type="button" onClick={() => { setSelected(null); setEditing(true); }} className="mt-3 min-h-10 font-semibold text-vivid-cobalt">Tạo thuộc tính</button>}</div>}
    </div>
    <div className="mt-4 hidden overflow-x-auto border-y border-line lg:block">
      <table className="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead className="border-b border-line bg-ice-white/70"><tr>{['Thuộc tính', 'Kiểu', 'Giá trị', 'Đang dùng', 'Trạng thái', ''].map((label) => <th key={label} scope="col" className="px-3 py-3 text-xs font-semibold text-muted">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {loading ? <tr><td colSpan={6} className="px-3 py-10 text-center text-sm text-muted">Đang tải thuộc tính…</td></tr> : pageItems.map((item) => <tr key={item.id} className="align-top hover:bg-ice-white/50">
            <th scope="row" className="px-3 py-3 text-left"><span className="block font-semibold">{item.name}</span><code className="mt-1 block font-mono text-xs text-muted">{item.code}</code></th>
            <td className="px-3 py-3">{typeLabel(item.dataType)}</td>
            <td className="max-w-64 px-3 py-3 text-sm text-deep-ink/75"><span>{optionSummary(item)}</span>{item.config.options && item.config.options.length > 2 && <details className="mt-1"><summary className="cursor-pointer text-xs font-medium text-vivid-cobalt">Xem {item.config.options.length} lựa chọn</summary><ul className="mt-2 space-y-1 text-xs">{item.config.options.map((option) => <li key={option.value}><span className="font-medium">{option.label}</span><code className="ml-2 font-mono text-muted">{option.value}</code></li>)}</ul></details>}</td>
            <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums">{item.usage.productTypes} loại, {item.usage.products} sản phẩm, {item.usage.inventoryItems} phôi</td>
            <td className="px-3 py-3"><span className="inline-flex items-center gap-2 text-xs"><span aria-hidden="true" className={'h-2 w-2 ' + (item.isActive ? 'bg-success-strong' : 'bg-deep-ink/30')} />{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></td>
            <td className="px-3 py-3"><div className="flex items-center gap-3"><button type="button" onClick={() => { setSelected(item); setEditing(true); }} className="min-h-9 px-2 text-xs font-semibold text-vivid-cobalt hover:underline">Sửa</button><button type="button" onClick={() => void toggle(item)} className="min-h-9 px-2 text-xs font-semibold hover:underline">{item.isActive ? 'Tạm dừng' : 'Kích hoạt'}</button></div></td>
          </tr>)}
        </tbody>
      </table>
      {!loading && pageItems.length === 0 && <div className="px-4 py-12 text-center"><p className="font-semibold">{filtered.length ? 'Không có thuộc tính ở trang này' : 'Chưa có thuộc tính phù hợp'}</p>{filtered.length === 0 && <button type="button" onClick={() => { setSelected(null); setEditing(true); }} className="mt-3 min-h-10 font-semibold text-vivid-cobalt">Tạo thuộc tính</button>}</div>}
    </div>
    <div className="flex flex-col gap-2 py-3 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><span>{filtered.length.toLocaleString('vi-VN')} kết quả · Trang {page}/{totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex min-h-10 items-center gap-1 border border-line px-3 font-semibold disabled:opacity-40"><ChevronLeft aria-hidden="true" className="h-4 w-4" />Trước</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} className="inline-flex min-h-10 items-center gap-1 border border-line px-3 font-semibold disabled:opacity-40">Sau<ChevronRight aria-hidden="true" className="h-4 w-4" /></button></div></div>
  </div>;
}

function FieldError({ children }: { children?: React.ReactNode }) { return <p role="alert" className="mt-1 text-xs text-danger">{children}</p>; }
