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
  minLength: z.string(),
  maxLength: z.string(),
  options: z.string(),
});
type FormValues = z.infer<typeof schema>;

const emptyValues: FormValues = { code: '', name: '', dataType: 'text', required: false, unit: '', min: '', max: '', step: '', minLength: '', maxLength: '', options: '' };

function formValues(item: MetadataItem): FormValues {
  return {
    code: item.code, name: item.name, dataType: item.dataType, required: item.config.required ?? false,
    unit: item.config.unit ?? '', min: item.config.min?.toString() ?? '', max: item.config.max?.toString() ?? '', step: item.config.step?.toString() ?? '',
    minLength: item.config.minLength?.toString() ?? '', maxLength: item.config.maxLength?.toString() ?? '',
    options: item.config.options?.map((option) => `${option.value} | ${option.label}`).join('\n') ?? '',
  };
}

export default function MetadataPage() {
  const [items, setItems] = useState<MetadataItem[]>([]);
  const [selected, setSelected] = useState<MetadataItem | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, watch, reset, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: emptyValues });
  const dataType = watch('dataType');

  const load = useCallback(async () => {
    setLoading(true);
    const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page: 1, pageSize: 100, includeInactive: true, ...(search.trim() ? { search: search.trim() } : {}) } } });
    if (result.error) setError(result.error.detail ?? 'Không tải được thuộc tính.');
    else { setItems(result.data.data); setError(''); }
    setLoading(false);
  }, [search]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { reset(selected ? formValues(selected) : emptyValues); }, [selected, reset]);

  const submit = handleSubmit(async (values) => {
    const options = values.options.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
      const separator = line.indexOf('|');
      const value = (separator < 0 ? line : line.slice(0, separator)).trim();
      const label = (separator < 0 ? line : line.slice(separator + 1)).trim();
      return { value, label };
    });
    if ((values.dataType === 'select' || values.dataType === 'multi_select') && options.length === 0) {
      setError('Select và multi-select cần ít nhất một lựa chọn.'); return;
    }
    if (new Set(options.map((option) => option.value)).size !== options.length) { setError('Mỗi giá trị lựa chọn phải duy nhất.'); return; }
    const numeric = (text: string): number | undefined => text.trim() ? Number(text) : undefined;
    const integer = (text: string): number | undefined => text.trim() ? Number(text) : undefined;
    const min = values.dataType === 'number' ? numeric(values.min) : undefined;
    const max = values.dataType === 'number' ? numeric(values.max) : undefined;
    const step = values.dataType === 'number' ? numeric(values.step) : undefined;
    const minLength = values.dataType === 'text' ? integer(values.minLength) : undefined;
    const maxLength = values.dataType === 'text' ? integer(values.maxLength) : undefined;
    if ([min, max, step, minLength, maxLength].some((value) => value !== undefined && !Number.isFinite(value))) { setError('Giới hạn phải là số hợp lệ.'); return; }
    if (min !== undefined && max !== undefined && min > max) { setError('Giá trị nhỏ nhất không thể lớn hơn giá trị lớn nhất.'); return; }
    if (step !== undefined && step <= 0) { setError('Bước số phải lớn hơn 0.'); return; }
    if (minLength !== undefined && (!Number.isInteger(minLength) || minLength < 0)) { setError('Độ dài tối thiểu phải là số nguyên không âm.'); return; }
    if (maxLength !== undefined && (!Number.isInteger(maxLength) || maxLength < 1)) { setError('Độ dài tối đa phải là số nguyên dương.'); return; }
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) { setError('Độ dài tối thiểu không thể lớn hơn tối đa.'); return; }
    const config = {
      schemaVersion: 1 as const,
      required: values.required,
      ...(values.unit.trim() && (values.dataType === 'text' || values.dataType === 'number') ? { unit: values.unit.trim() } : {}),
      ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(step !== undefined ? { step } : {}),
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
      <div className="mt-5 space-y-3">{loading ? <div className="rounded-2xl border border-line bg-white p-8 text-center text-sm text-muted">Đang tải…</div> : items.map((item) => <article key={item.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{item.name}</h2><code className="rounded bg-ice-white px-2 py-0.5 text-[11px] text-muted">{item.code}</code><span className="rounded-full bg-[#EAF0FF] px-2 py-0.5 text-[10px] font-semibold text-vivid-cobalt">{item.dataType}</span></div><p className="mt-1 text-xs text-muted">Được dùng bởi {item.usage.productTypes} loại sản phẩm · {item.usage.products} sản phẩm</p><p className="mt-1 truncate text-xs text-muted">{item.config.options?.map((option) => option.label).join(' · ') || (item.config.required ? 'Bắt buộc' : 'Không bắt buộc')}</p></div><div className="flex shrink-0 gap-3"><button onClick={() => setSelected(item)} className="text-xs font-semibold text-vivid-cobalt">Sửa</button><button onClick={() => void toggle(item)} className="text-xs font-semibold text-[#8F3220]">{item.isActive ? 'Tắt' : 'Bật'}</button></div></article>)}{!loading && items.length === 0 && <div className="rounded-2xl border border-dashed border-line bg-white px-5 py-12 text-center"><p className="font-semibold">Chưa có thuộc tính</p><p className="mt-1 text-sm text-muted">Tạo metadata đầu tiên ở biểu mẫu bên cạnh.</p></div>}</div>
    </section>
    <section className="h-fit rounded-2xl border border-line bg-white p-5 sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{selected ? 'Chỉnh sửa' : 'Thêm mới'}</p><h2 className="mt-1 text-xl font-semibold">{selected ? selected.name : 'Định nghĩa thuộc tính'}</h2></div>{selected && <button onClick={() => setSelected(null)} className="text-xs font-semibold text-vivid-cobalt">Thêm mới</button>}</div>
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-3.5">
        <div><label htmlFor="metadata-code" className="mb-1 block text-xs font-semibold">Mã thuộc tính</label><input id="metadata-code" disabled={!!selected} {...register('code')} placeholder="material" className="min-h-10 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt disabled:bg-ice-white" />{errors.code && <p className="mt-1 text-xs text-[#B42318]">{errors.code.message}</p>}</div>
        <div><label htmlFor="metadata-name" className="mb-1 block text-xs font-semibold">Tên hiển thị</label><input id="metadata-name" {...register('name')} className="min-h-10 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt" />{errors.name && <p className="mt-1 text-xs text-[#B42318]">{errors.name.message}</p>}</div>
        <div><label htmlFor="metadata-type" className="mb-1 block text-xs font-semibold">Kiểu dữ liệu</label><select id="metadata-type" disabled={!!selected} {...register('dataType')} className="min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm disabled:bg-ice-white"><option value="text">Văn bản</option><option value="number">Số</option><option value="boolean">Có / Không</option><option value="select">Chọn một</option><option value="multi_select">Chọn nhiều</option></select></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register('required')} className="h-4 w-4 accent-[#2359DE]" />Bắt buộc điền</label>
        {dataType === 'number' && <div className="grid grid-cols-3 gap-2">{(['min', 'max', 'step'] as const).map((key) => <div key={key}><label htmlFor={`metadata-${key}`} className="mb-1 block text-xs font-medium">{key === 'min' ? 'Tối thiểu' : key === 'max' ? 'Tối đa' : 'Bước'}</label><input id={`metadata-${key}`} type="number" step="any" {...register(key)} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" /></div>)}<div className="col-span-3"><label htmlFor="metadata-unit" className="mb-1 block text-xs font-medium">Đơn vị</label><input id="metadata-unit" {...register('unit')} placeholder="mm" className="min-h-10 w-full rounded-lg border border-line px-3 text-sm" /></div></div>}
        {dataType === 'text' && <div className="grid grid-cols-2 gap-2">{(['minLength', 'maxLength'] as const).map((key) => <div key={key}><label htmlFor={`metadata-${key}`} className="mb-1 block text-xs font-medium">{key === 'minLength' ? 'Độ dài tối thiểu' : 'Độ dài tối đa'}</label><input id={`metadata-${key}`} type="number" min={key === 'minLength' ? 0 : 1} step={1} {...register(key)} className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" /></div>)}</div>}
        {(dataType === 'select' || dataType === 'multi_select') && <div><label htmlFor="metadata-options" className="mb-1 block text-xs font-semibold">Các lựa chọn</label><textarea id="metadata-options" rows={5} {...register('options')} placeholder={'fabric | Vải\nrubber | Cao su'} className="w-full rounded-xl border border-line px-3 py-2 font-mono text-xs outline-none focus:border-vivid-cobalt" /><p className="mt-1 text-[11px] leading-4 text-muted">Mỗi dòng một lựa chọn: giá trị | nhãn. Nếu bỏ phần nhãn, giá trị sẽ được dùng làm nhãn.</p></div>}
        {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}<button disabled={busy} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo thuộc tính'}</button>
      </form>
    </section>
  </div>;
}
