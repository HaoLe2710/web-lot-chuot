'use client';

import { useCallback, useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { MetadataItem, ProductTypeItem } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  code: z.string().min(1, 'Nhập mã ổn định.').regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch dưới.'),
  name: z.string().trim().min(1, 'Nhập tên loại sản phẩm.').max(160),
  description: z.string().max(4000),
});
type FormValues = z.infer<typeof schema>;

export default function ProductTypesPage() {
  const [items, setItems] = useState<ProductTypeItem[]>([]);
  const [metadata, setMetadata] = useState<MetadataItem[]>([]);
  const [selected, setSelected] = useState<ProductTypeItem | null>(null);
  const [fields, setFields] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { code: '', name: '', description: '' } });

  const load = useCallback(async () => {
    setLoading(true);
    const [typesResult, metadataResult] = await Promise.all([
      api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page: 1, pageSize: 100, includeInactive: true, ...(search.trim() ? { search: search.trim() } : {}) } } }),
      api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page: 1, pageSize: 100, includeInactive: true } } }),
    ]);
    if (typesResult.error) setError(typesResult.error.detail ?? 'Không tải được loại sản phẩm.');
    else { setItems(typesResult.data.data); setError(''); }
    if (metadataResult.data) setMetadata(metadataResult.data.data);
    setLoading(false);
  }, [search]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (selected) {
      reset({ code: selected.code, name: selected.name, description: selected.description ?? '' });
      setFields(selected.defaultMetadata.fields);
    } else {
      reset({ code: '', name: '', description: '' });
      setFields([]);
    }
  }, [selected, reset]);

  const submit = handleSubmit(async (values) => {
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: selected.id } }, body: { name: values.name, description: values.description || null, defaultMetadata: { schemaVersion: 1, fields } } })
      : await api.POST('/api/v1/admin/catalog/product-types', { body: { code: values.code, name: values.name, description: values.description || null, defaultMetadata: { schemaVersion: 1, fields } } });
    if (result.error) { setError(result.error.detail ?? 'Không lưu được loại sản phẩm.'); setBusy(false); return; }
    setSelected(null); reset({ code: '', name: '', description: '' }); setFields([]); setBusy(false); await load();
  });

  async function toggle(item: ProductTypeItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: item.id } }, body: { isActive: !item.isActive } });
    if (result.error) setError(result.error.detail ?? 'Không đổi được trạng thái.'); else await load();
  }

  return <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(19rem,.8fr)]">
    <section className="min-w-0"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Taxonomy</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Loại sản phẩm</h1><p className="mt-2 text-sm text-muted">Mỗi loại có thể khai báo bộ thuộc tính riêng từ metadata hiện có.</p></div><input aria-label="Tìm loại sản phẩm" placeholder="Tìm loại…" value={search} onChange={(event) => setSearch(event.target.value)} className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt" /></div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0EB] p-3 text-sm text-[#9A3412]">{error}</p>}
      <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left"><thead className="bg-[#F8FAFF]"><tr>{['Loại', 'Mã', 'Sản phẩm', 'Thuộc tính mặc định', 'Trạng thái', ''].map((label) => <th key={label} className="px-4 py-3 text-[10px] font-bold uppercase tracking-[.12em] text-muted">{label}</th>)}</tr></thead><tbody className="divide-y divide-line">{loading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">Đang tải…</td></tr> : items.map((item) => <tr key={item.id} className="hover:bg-[#FBFCFF]"><td className="px-4 py-4"><button onClick={() => setSelected(item)} className="text-left font-semibold hover:text-vivid-cobalt">{item.name}</button>{item.description && <p className="mt-1 max-w-52 truncate text-xs text-muted">{item.description}</p>}</td><td className="px-4 py-4 font-mono text-xs">{item.code}</td><td className="px-4 py-4 text-sm tabular-nums">{item.productCount}</td><td className="px-4 py-4 text-sm">{item.defaultMetadata.fields.length}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.isActive ? 'bg-[#E4F5EB] text-[#17643A]' : 'bg-[#F0F1F4] text-[#626B7A]'}`}>{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></td><td className="px-4 py-4"><div className="flex gap-3"><button onClick={() => setSelected(item)} className="text-xs font-semibold text-vivid-cobalt">Sửa</button><button onClick={() => void toggle(item)} className="text-xs font-semibold text-[#8F3220]">{item.isActive ? 'Tắt' : 'Bật'}</button></div></td></tr>)}</tbody></table></div>{!loading && items.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted">Chưa có loại sản phẩm phù hợp.</p>}</div>
    </section>
    <section className="h-fit rounded-2xl border border-line bg-white p-5 sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{selected ? 'Chỉnh sửa' : 'Thêm mới'}</p><h2 className="mt-1 text-xl font-semibold">{selected ? selected.name : 'Loại sản phẩm'}</h2></div>{selected && <button onClick={() => setSelected(null)} className="text-xs font-semibold text-vivid-cobalt">Thêm mới</button>}</div><form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
      <div><label htmlFor="type-code" className="mb-1.5 block text-sm font-medium">Mã loại</label><input id="type-code" disabled={!!selected} {...register('code')} placeholder="mousepad" className="min-h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt disabled:bg-ice-white" />{errors.code && <p className="mt-1 text-xs text-[#B42318]">{errors.code.message}</p>}</div>
      <div><label htmlFor="type-name" className="mb-1.5 block text-sm font-medium">Tên hiển thị</label><input id="type-name" {...register('name')} className="min-h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt" />{errors.name && <p className="mt-1 text-xs text-[#B42318]">{errors.name.message}</p>}</div>
      <div><label htmlFor="type-description" className="mb-1.5 block text-sm font-medium">Mô tả</label><textarea id="type-description" rows={3} {...register('description')} className="w-full rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-vivid-cobalt" /></div>
      <fieldset><legend className="text-sm font-medium">Thuộc tính mặc định</legend><p className="mt-1 text-xs leading-5 text-muted">Chọn metadata definitions được dùng khi tạo sản phẩm thuộc loại này.</p><div className="mt-2 max-h-48 space-y-2 overflow-y-auto rounded-xl border border-line p-3">{metadata.filter((field) => field.isActive).length ? metadata.filter((field) => field.isActive).map((field) => <label key={field.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fields.includes(field.code)} onChange={(event) => setFields((current) => event.target.checked ? [...current, field.code] : current.filter((code) => code !== field.code))} className="h-4 w-4 accent-[#2359DE]" /><span>{field.name}</span><span className="ml-auto text-[10px] text-muted">{field.dataType}</span></label>) : <p className="text-xs text-muted">Tạo metadata trước để cấu hình trường mặc định.</p>}</div></fieldset>
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}<button disabled={busy} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo loại sản phẩm'}</button>
    </form></section>
  </div>;
}
