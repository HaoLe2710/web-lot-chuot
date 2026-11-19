'use client';

import { useCallback, useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { MetadataItem } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  code: z.string().min(1, 'Nhập mã thuộc tính.').regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch dưới.'),
  name: z.string().trim().min(1, 'Nhập tên thuộc tính.').max(160),
  dataType: z.enum(['text', 'number', 'boolean', 'select', 'multi_select']),
  required: z.boolean(),
  unit: z.string().max(24),
  min: z.string(),
  max: z.string(),
  step: z.string(),
  precision: z.string(),
  minLength: z.string(),
  maxLength: z.string(),
});
type FormValues = z.infer<typeof schema>;
type OptionRow = { value: string; label: string };

const emptyValues: FormValues = { code: '', name: '', dataType: 'text', required: false, unit: '', min: '', max: '', step: '', precision: '', minLength: '', maxLength: '' };

function formValues(item: MetadataItem): FormValues {
  return {
    code: item.code, name: item.name, dataType: item.dataType, required: item.config.required ?? false,
    unit: item.config.unit ?? '', min: item.config.min?.toString() ?? '', max: item.config.max?.toString() ?? '', step: item.config.step?.toString() ?? '', precision: item.config.precision?.toString() ?? '',
    minLength: item.config.minLength?.toString() ?? '', maxLength: item.config.maxLength?.toString() ?? '',
  };
}

function metadataSummary(item: MetadataItem): string {
  const parts: string[] = [];
  if (item.config.unit) parts.push(`Đơn vị chuẩn: ${item.config.unit}`);
  if (item.config.options?.length) parts.push(`Lựa chọn: ${item.config.options.map((option) => option.label).join(', ')}`);
  if (item.dataType === 'number') {
    if (item.config.min !== undefined || item.config.max !== undefined) parts.push(`Giới hạn: ${item.config.min ?? 'không giới hạn'}–${item.config.max ?? 'không giới hạn'}`);
    if (item.config.step !== undefined) parts.push(`Bước: ${item.config.step}`);
    if (item.config.precision !== undefined) parts.push(`Tối đa ${item.config.precision} chữ số thập phân`);
  }
  parts.push(item.config.required ? 'Bắt buộc' : 'Không bắt buộc');
  return parts.join(' · ');
}

export default function MetadataPage() {
  const [items, setItems] = useState<MetadataItem[]>([]);
  const [selected, setSelected] = useState<MetadataItem | null>(null);
  const [optionRows, setOptionRows] = useState<OptionRow[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, watch, reset, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: emptyValues });
  const dataType = watch('dataType');
  const selectedUsageCount = selected ? selected.usage.productTypes + selected.usage.products + selected.usage.inventoryItems : 0;

  const load = useCallback(async () => {
    setLoading(true);
    const all: MetadataItem[] = [];
    let page = 1;
    let totalPages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true, ...(search.trim() ? { search: search.trim() } : {}) } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được thuộc tính.'); setLoading(false); return; }
      all.push(...result.data.data);
      totalPages = result.data.meta.totalPages;
      page += 1;
    } while (page <= totalPages);
    setItems(all); setError('');
    setLoading(false);
  }, [search]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    reset(selected ? formValues(selected) : emptyValues);
    setOptionRows(selected?.config.options?.map(({ value, label }) => ({ value, label })) ?? []);
  }, [selected, reset]);

  const submit = handleSubmit(async (values) => {
    const options = optionRows.map(({ value, label }) => ({ value: value.trim(), label: label.trim() })).filter(({ value, label }) => value || label);
    if ((values.dataType === 'select' || values.dataType === 'multi_select') && options.length === 0) {
      setError('Select và multi-select cần ít nhất một lựa chọn.'); return;
    }
    if (options.some(({ value, label }) => !value || !label || value.length > 120 || label.length > 160)) { setError('Mỗi lựa chọn cần giá trị và nhãn hợp lệ.'); return; }
    if (new Set(options.map((option) => option.value)).size !== options.length) { setError('Mỗi giá trị lựa chọn phải duy nhất.'); return; }
    const numeric = (text: string): number | undefined => text.trim() ? Number(text) : undefined;
    const integer = (text: string): number | undefined => text.trim() ? Number(text) : undefined;
    const min = values.dataType === 'number' ? numeric(values.min) : undefined;
    const max = values.dataType === 'number' ? numeric(values.max) : undefined;
    const step = values.dataType === 'number' ? numeric(values.step) : undefined;
    const precision = values.dataType === 'number' ? integer(values.precision) : undefined;
    const minLength = values.dataType === 'text' ? integer(values.minLength) : undefined;
    const maxLength = values.dataType === 'text' ? integer(values.maxLength) : undefined;
    if ([min, max, step, precision, minLength, maxLength].some((value) => value !== undefined && !Number.isFinite(value))) { setError('Giới hạn phải là số hợp lệ.'); return; }
    if (min !== undefined && max !== undefined && min > max) { setError('Giá trị nhỏ nhất không thể lớn hơn giá trị lớn nhất.'); return; }
    if (step !== undefined && step <= 0) { setError('Bước số phải lớn hơn 0.'); return; }
    if (precision !== undefined && (!Number.isInteger(precision) || precision < 0 || precision > 12)) { setError('Độ chính xác phải là số nguyên từ 0 đến 12.'); return; }
    if (minLength !== undefined && (!Number.isInteger(minLength) || minLength < 0)) { setError('Độ dài tối thiểu phải là số nguyên không âm.'); return; }
    if (maxLength !== undefined && (!Number.isInteger(maxLength) || maxLength < 1)) { setError('Độ dài tối đa phải là số nguyên dương.'); return; }
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) { setError('Độ dài tối thiểu không thể lớn hơn tối đa.'); return; }
    const config = {
      schemaVersion: 1 as const,
      required: values.required,
      ...(values.unit.trim() && (values.dataType === 'text' || values.dataType === 'number') ? { unit: values.unit.trim() } : {}),
      ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(step !== undefined ? { step } : {}),
      ...(precision !== undefined ? { precision } : {}),
      ...(minLength !== undefined ? { minLength } : {}), ...(maxLength !== undefined ? { maxLength } : {}),
      ...(['select', 'multi_select'].includes(values.dataType) ? { options } : {}),
    };
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/metadata/{id}', { params: { path: { id: selected.id } }, body: { name: values.name, config } })
      : await api.POST('/api/v1/admin/catalog/metadata', { body: { code: values.code, name: values.name, dataType: values.dataType, config } });
    if (result.error) { setError(result.error.detail ?? 'Không lưu được thuộc tính.'); setBusy(false); return; }
    setSelected(null); reset(emptyValues); setBusy(false); await load();
  });

  async function toggle(item: MetadataItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/metadata/{id}', { params: { path: { id: item.id } }, body: { isActive: !item.isActive } });
    if (result.error) setError(result.error.detail ?? 'Không đổi được trạng thái.'); else await load();
  }

  return <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(20rem,.9fr)]">
    <section className="min-w-0"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Metadata</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Thuộc tính sản phẩm</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Tạo các định nghĩa dùng lại cho nhiều loại sản phẩm. Cấu hình có kiểm soát, không nhập JSON thô.</p></div><input aria-label="Tìm thuộc tính" placeholder="Tìm thuộc tính…" value={search} onChange={(event) => setSearch(event.target.value)} className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt" /></div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0EB] p-3 text-sm text-[#9A3412]">{error}</p>}
      <div className="mt-5 space-y-3">{loading ? <div className="rounded-2xl border border-line bg-white p-8 text-center text-sm text-muted">Đang tải…</div> : items.map((item) => <article key={item.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{item.name}</h2><code className="rounded bg-ice-white px-2 py-0.5 text-[11px] text-muted">{item.code}</code><span className="rounded-full bg-[#EAF0FF] px-2 py-0.5 text-[10px] font-semibold text-vivid-cobalt">{item.dataType}</span><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.isActive ? 'bg-[#E7F5EC] text-[#28633B]' : 'bg-[#F1F2F5] text-deep-ink/65'}`}>{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></div><p className="mt-1 text-xs text-muted">Dùng trong {item.usage.productTypes} loại · {item.usage.products} sản phẩm · {item.usage.inventoryItems} vật tư</p><p className="mt-1 truncate text-xs text-muted">{metadataSummary(item)}</p></div><div className="flex shrink-0 gap-3"><button onClick={() => setSelected(item)} className="text-xs font-semibold text-vivid-cobalt">Sửa</button><button onClick={() => void toggle(item)} className="text-xs font-semibold text-[#8F3220]">{item.isActive ? 'Tắt' : 'Bật'}</button></div></article>)}{!loading && items.length === 0 && <div className="rounded-2xl border border-dashed border-line bg-white px-5 py-12 text-center"><p className="font-semibold">Chưa có thuộc tính</p><p className="mt-1 text-sm text-muted">Tạo metadata đầu tiên ở biểu mẫu bên cạnh.</p></div>}</div>
    </section>
    <section className="h-fit rounded-2xl border border-line bg-white p-5 sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{selected ? 'Chỉnh sửa' : 'Thêm mới'}</p><h2 className="mt-1 text-xl font-semibold">{selected ? selected.name : 'Định nghĩa thuộc tính'}</h2></div>{selected && <button onClick={() => setSelected(null)} className="text-xs font-semibold text-vivid-cobalt">Thêm mới</button>}</div>
      {selectedUsageCount > 0 && selected && <p role="status" className="mt-4 rounded-xl border border-[#E9B44C] bg-[#FFF9E5] p-3 text-xs leading-5 text-deep-ink">Thuộc tính này đang được dùng trong {selected.usage.productTypes} Product Type, {selected.usage.products} sản phẩm và {selected.usage.inventoryItems} vật tư. Thay đổi đơn vị, giới hạn hoặc lựa chọn có thể ảnh hưởng dữ liệu đang dùng; rà soát các cấu hình liên quan trước khi lưu.</p>}
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-3.5">
        <div><label htmlFor="metadata-code" className="mb-1 block text-xs font-semibold">Mã thuộc tính</label><input id="metadata-code" disabled={!!selected} {...register('code')} placeholder="material" className="min-h-10 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt disabled:bg-ice-white" />{errors.code && <p className="mt-1 text-xs text-[#B42318]">{errors.code.message}</p>}</div>
        <div><label htmlFor="metadata-name" className="mb-1 block text-xs font-semibold">Tên hiển thị</label><input id="metadata-name" {...register('name')} className="min-h-10 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt" />{errors.name && <p className="mt-1 text-xs text-[#B42318]">{errors.name.message}</p>}</div>
        <div><label htmlFor="metadata-type" className="mb-1 block text-xs font-semibold">Kiểu dữ liệu</label><select id="metadata-type" disabled={!!selected} {...register('dataType')} className="min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm disabled:bg-ice-white"><option value="text">Văn bản</option><option value="number">Số</option><option value="boolean">Có / Không</option><option value="select">Chọn một</option><option value="multi_select">Chọn nhiều</option></select></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register('required')} className="h-4 w-4 accent-[#2359DE]" />Bắt buộc điền</label>
        {dataType === 'number' && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{(['min', 'max', 'step'] as const).map((key) => <div key={key}><label htmlFor={`metadata-${key}`} className="mb-1 block text-xs font-medium">{key === 'min' ? 'Tối thiểu' : key === 'max' ? 'Tối đa' : 'Bước'}</label><input id={`metadata-${key}`} type="number" step="any" {...register(key)} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" /></div>)}<div><label htmlFor="metadata-precision" className="mb-1 block text-xs font-medium">Số lẻ tối đa</label><input id="metadata-precision" type="number" min={0} max={12} step={1} {...register('precision')} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" /></div><div className="col-span-2 sm:col-span-4"><label htmlFor="metadata-unit" className="mb-1 block text-xs font-medium">Đơn vị chuẩn</label><input id="metadata-unit" {...register('unit')} placeholder="mm" className="min-h-10 w-full rounded-lg border border-line px-3 text-sm" /><p className="mt-1 text-[10px] text-muted">Để dùng số làm định danh phôi, Product Type yêu cầu đơn vị chuẩn và số lẻ tối đa rõ ràng.</p></div></div>}
        {dataType === 'text' && <div className="grid grid-cols-2 gap-2">{(['minLength', 'maxLength'] as const).map((key) => <div key={key}><label htmlFor={`metadata-${key}`} className="mb-1 block text-xs font-medium">{key === 'minLength' ? 'Độ dài tối thiểu' : 'Độ dài tối đa'}</label><input id={`metadata-${key}`} type="number" min={key === 'minLength' ? 0 : 1} step={1} {...register(key)} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" /></div>)}</div>}
        {(dataType === 'select' || dataType === 'multi_select') && <fieldset><legend className="text-xs font-semibold">Các lựa chọn</legend><p className="mt-1 text-[11px] text-muted">Mỗi lựa chọn có giá trị ổn định và nhãn dễ hiểu.</p><div className="mt-2 space-y-2">{optionRows.map((option, index) => <div key={`${index}-${option.value}`} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_1fr_auto]"><div><label htmlFor={`option-value-${index}`} className="mb-1 block text-[10px] font-semibold">Giá trị</label><input id={`option-value-${index}`} aria-label={`Giá trị lựa chọn ${index + 1}`} value={option.value} onChange={(event) => setOptionRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, value: event.target.value } : row))} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" placeholder="rubber" /></div><div><label htmlFor={`option-label-${index}`} className="mb-1 block text-[10px] font-semibold">Nhãn</label><input id={`option-label-${index}`} aria-label={`Nhãn lựa chọn ${index + 1}`} value={option.label} onChange={(event) => setOptionRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, label: event.target.value } : row))} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" placeholder="Cao su" /></div><div className="flex items-end gap-1"><button type="button" aria-label={`Di chuyển lựa chọn ${index + 1} lên`} disabled={index === 0} onClick={() => setOptionRows((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; return next; })} className="min-h-10 rounded-lg border border-line px-2 text-xs disabled:opacity-40">↑</button><button type="button" aria-label={`Di chuyển lựa chọn ${index + 1} xuống`} disabled={index === optionRows.length - 1} onClick={() => setOptionRows((current) => { const next = [...current]; [next[index + 1], next[index]] = [next[index]!, next[index + 1]!]; return next; })} className="min-h-10 rounded-lg border border-line px-2 text-xs disabled:opacity-40">↓</button><button type="button" onClick={() => setOptionRows((current) => current.filter((_, row) => row !== index))} className="min-h-10 rounded-lg border border-[#F0C4B7] px-2 text-xs font-semibold text-[#A23D2A]">Gỡ</button></div></div>)}</div><button type="button" onClick={() => setOptionRows((current) => [...current, { value: '', label: '' }])} className="mt-2 min-h-9 rounded-lg border border-line px-3 text-xs font-semibold">+ Thêm lựa chọn</button></fieldset>}
        {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}<button disabled={busy} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo thuộc tính'}</button>
      </form>
    </section>
  </div>;
}
