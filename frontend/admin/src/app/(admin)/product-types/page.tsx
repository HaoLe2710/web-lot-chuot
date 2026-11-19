'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
type RuleRole = 'descriptive' | 'stock_identity' | 'customer_selectable';
type RuleDraft = { code: string; required: boolean; roles: RuleRole[] };
type DefaultMetadata = ProductTypeItem['defaultMetadata'];
const roleLabels: Record<RuleRole, string> = { descriptive: 'Mô tả sản phẩm', stock_identity: 'Định danh phôi', customer_selectable: 'Khách chọn' };
const inputClass = 'min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function toRules(defaultMetadata: DefaultMetadata): RuleDraft[] {
  if (defaultMetadata.schemaVersion === 2) return defaultMetadata.attributes.map((rule) => ({ ...rule, roles: [...rule.roles] }));
  return defaultMetadata.fields.map((code) => ({ code, required: false, roles: ['descriptive'] }));
}

function metadataCount(defaultMetadata: DefaultMetadata): number {
  return defaultMetadata.schemaVersion === 2 ? defaultMetadata.attributes.length : defaultMetadata.fields.length;
}

export default function ProductTypesPage() {
  const [items, setItems] = useState<ProductTypeItem[]>([]);
  const [metadata, setMetadata] = useState<MetadataItem[]>([]);
  const [selected, setSelected] = useState<ProductTypeItem | null>(null);
  const [rules, setRules] = useState<RuleDraft[]>([]);
  const [rulesDirty, setRulesDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [metadataSearch, setMetadataSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { code: '', name: '', description: '' } });

  const load = useCallback(async () => {
    setLoading(true);
    const types: ProductTypeItem[] = [];
    const definitions: MetadataItem[] = [];
    let page = 1;
    let typePages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page, pageSize: 100, includeInactive: true, ...(search.trim() ? { search: search.trim() } : {}) } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được loại sản phẩm.'); setLoading(false); return; }
      types.push(...result.data.data);
      typePages = result.data.meta.totalPages;
      page += 1;
    } while (page <= typePages);
    page = 1;
    let metadataPages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true, ...(metadataSearch.trim() ? { search: metadataSearch.trim() } : {}) } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được thuộc tính.'); setLoading(false); return; }
      definitions.push(...result.data.data);
      metadataPages = result.data.meta.totalPages;
      page += 1;
    } while (page <= metadataPages);
    setItems(types);
    setMetadata(definitions);
    setError('');
    setLoading(false);
  }, [metadataSearch, search]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    reset(selected ? { code: selected.code, name: selected.name, description: selected.description ?? '' } : { code: '', name: '', description: '' });
    setRules(selected ? toRules(selected.defaultMetadata) : []);
    setRulesDirty(false);
    setError('');
  }, [selected, reset]);

  const visibleMetadata = useMemo(() => metadata.filter((field) => field.isActive &&
    (!metadataSearch.trim() || `${field.name} ${field.code}`.toLocaleLowerCase().includes(metadataSearch.trim().toLocaleLowerCase()))), [metadata, metadataSearch]);
  const hasIdentity = rules.some((rule) => rule.roles.includes('stock_identity'));

  function toggleMetadata(field: MetadataItem, checked: boolean) {
    setRules((current) => {
      if (checked) {
        const exists = current.some((rule) => rule.code === field.code);
        return exists ? current : [...current, { code: field.code, required: false, roles: ['descriptive'] }];
      }
      return current.filter((rule) => rule.code !== field.code);
    });
    setRulesDirty(true);
  }

  function toggleRole(code: string, role: RuleRole, checked: boolean) {
    setRules((current) => current.map((rule) => {
      if (rule.code !== code) return rule;
      const next = new Set(rule.roles);
      if (checked) next.add(role);
      else next.delete(role);
      if (checked && role === 'customer_selectable') next.add('stock_identity');
      if (checked && role === 'stock_identity') return { ...rule, required: true, roles: [...next] };
      return { ...rule, roles: [...next] };
    }).filter((rule) => rule.roles.length > 0));
    setRulesDirty(true);
  }

  function toggleRequired(code: string, required: boolean) {
    setRules((current) => current.map((rule) => rule.code === code ? { ...rule, required } : rule));
    setRulesDirty(true);
  }

  const submit = handleSubmit(async (values) => {
    const legacyUnchanged = selected?.defaultMetadata.schemaVersion === 1 && !rulesDirty;
    if (!legacyUnchanged && !hasIdentity) { setError('Chọn ít nhất một thuộc tính định danh phôi trước khi lưu Product Type V2.'); return; }
    const defaultMetadata = !rulesDirty && selected?.defaultMetadata.schemaVersion === 1
      ? selected.defaultMetadata
      : { schemaVersion: 2 as const, attributes: rules.map(({ code, required, roles }) => ({ code, required, roles })) };
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/product-types/{id}', {
          params: { path: { id: selected.id } },
          body: { name: values.name, description: values.description || null, ...(rulesDirty ? { defaultMetadata } : {}) },
        })
      : await api.POST('/api/v1/admin/catalog/product-types', {
          body: { code: values.code, name: values.name, description: values.description || null, defaultMetadata },
        });
    if (result.error) { setError(result.error.detail ?? 'Không lưu được loại sản phẩm.'); setBusy(false); return; }
    setSelected(null); reset({ code: '', name: '', description: '' }); setRules([]); setRulesDirty(false); setBusy(false); await load();
  });

  async function toggle(item: ProductTypeItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: item.id } }, body: { isActive: !item.isActive } });
    if (result.error) setError(result.error.detail ?? 'Không đổi được trạng thái.'); else await load();
  }

  return <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(22rem,.95fr)]">
    <section className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Product configuration</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Loại sản phẩm</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Khai báo thuộc tính của phôi, thông tin mô tả và các lựa chọn khách hàng có thể chọn.</p></div><input aria-label="Tìm loại sản phẩm" placeholder="Tìm loại…" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} sm:max-w-64`} /></div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0EB] p-3 text-sm text-[#9A3412]">{error}</p>}
      <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left"><thead className="bg-[#F8FAFF]"><tr>{['Loại sản phẩm', 'Sản phẩm', 'Vật tư', 'Thuộc tính', 'Trạng thái', ''].map((label) => <th key={label} className="px-4 py-3 text-[10px] font-bold uppercase tracking-[.12em] text-muted">{label}</th>)}</tr></thead><tbody className="divide-y divide-line">{loading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">Đang tải…</td></tr> : items.map((item) => <tr key={item.id} className="hover:bg-[#FBFCFF]"><td className="px-4 py-4"><button onClick={() => setSelected(item)} className="text-left font-semibold hover:text-vivid-cobalt">{item.name}</button><p className="mt-1 text-[11px] text-muted">{item.code}</p></td><td className="px-4 py-4 text-sm tabular-nums">{item.productCount}</td><td className="px-4 py-4 text-sm tabular-nums">{item.inventoryItemCount}</td><td className="px-4 py-4 text-sm">{metadataCount(item.defaultMetadata)}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.isActive ? 'bg-[#E4F5EB] text-[#17643A]' : 'bg-[#F0F1F4] text-[#626B7A]'}`}>{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></td><td className="px-4 py-4"><div className="flex gap-3"><button onClick={() => setSelected(item)} className="text-xs font-semibold text-vivid-cobalt">Sửa</button><button onClick={() => void toggle(item)} className="text-xs font-semibold text-[#8F3220]">{item.isActive ? 'Tắt' : 'Bật'}</button></div></td></tr>)}</tbody></table></div>{!loading && items.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted">Chưa có loại sản phẩm phù hợp.</p>}</div>
    </section>
    <section className="h-fit rounded-2xl border border-line bg-white p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{selected ? 'Chỉnh sửa' : 'Thêm mới'}</p><h2 className="mt-1 text-xl font-semibold">{selected ? selected.name : 'Cấu hình loại sản phẩm'}</h2></div>{selected && <button type="button" onClick={() => setSelected(null)} className="text-xs font-semibold text-vivid-cobalt">Tạo mới</button>}</div>
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
        <div><label htmlFor="type-code" className="mb-1.5 block text-sm font-medium">Mã loại</label><input id="type-code" disabled={!!selected} {...register('code')} placeholder="desk_mat" className={inputClass} />{errors.code && <p className="mt-1 text-xs text-[#B42318]">{errors.code.message}</p>}</div>
        <div><label htmlFor="type-name" className="mb-1.5 block text-sm font-medium">Tên hiển thị</label><input id="type-name" {...register('name')} className={inputClass} />{errors.name && <p className="mt-1 text-xs text-[#B42318]">{errors.name.message}</p>}</div>
        <div><label htmlFor="type-description" className="mb-1.5 block text-sm font-medium">Mô tả</label><textarea id="type-description" rows={2} {...register('description')} className="w-full rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-vivid-cobalt" /></div>
        <fieldset><legend className="text-sm font-semibold">Thuộc tính áp dụng</legend><p className="mt-1 text-xs leading-5 text-muted">Tìm định nghĩa rồi chọn cách dùng. “Khách chọn” tự động cũng định danh phôi và bắt buộc.</p><label htmlFor="type-metadata-search" className="sr-only">Tìm thuộc tính</label><input id="type-metadata-search" type="search" value={metadataSearch} onChange={(event) => setMetadataSearch(event.target.value)} placeholder="Tìm thuộc tính…" className={`${inputClass} mt-3`} />
          <div className="mt-2 max-h-72 space-y-2 overflow-y-auto rounded-xl border border-line p-3">{visibleMetadata.length ? visibleMetadata.map((field) => {
            const rule = rules.find((item) => item.code === field.code);
            const roles = rule?.roles ?? [];
            const configuredRequired = Boolean(field.config.required || rule?.required);
            return <div key={field.id} className={`rounded-xl border p-3 ${rule ? 'border-vivid-cobalt/30 bg-[#F7F9FF]' : 'border-line'}`}>
              <label className="flex cursor-pointer items-start gap-2"><input type="checkbox" checked={Boolean(rule)} onChange={(event) => toggleMetadata(field, event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2359DE]" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{field.name}</span><span className="mt-0.5 block text-[11px] text-muted">{field.dataType}{field.config.unit ? ` · ${field.config.unit}` : ''}{field.config.options?.length ? ` · ${field.config.options.length} lựa chọn` : ''}</span></span></label>
              {rule && <div className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={roles.includes('descriptive')} onChange={(event) => toggleRole(field.code, 'descriptive', event.target.checked)} className="h-4 w-4 accent-[#2359DE]" />Mô tả sản phẩm</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={roles.includes('stock_identity')} disabled={roles.includes('customer_selectable')} onChange={(event) => toggleRole(field.code, 'stock_identity', event.target.checked)} className="h-4 w-4 accent-[#2359DE]" />Định danh phôi</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={roles.includes('customer_selectable')} onChange={(event) => toggleRole(field.code, 'customer_selectable', event.target.checked)} className="h-4 w-4 accent-[#2359DE]" />Khách chọn</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={configuredRequired} disabled={Boolean(field.config.required || roles.includes('stock_identity'))} onChange={(event) => toggleRequired(field.code, event.target.checked)} className="h-4 w-4 accent-[#2359DE]" />Bắt buộc{field.config.required ? ' · từ Metadata' : ''}</label></div>}
            </div>;
          }) : <p className="p-2 text-xs text-muted">Không tìm thấy thuộc tính đang hoạt động.</p>}</div>
        </fieldset>
        <section className="rounded-xl bg-ice-white p-4"><p className="text-xs font-bold uppercase tracking-[.12em] text-vivid-cobalt">Xem trước biểu mẫu phôi</p>{rules.length === 0 ? <p className="mt-2 text-xs text-muted">Chọn thuộc tính để xem các trường sẽ xuất hiện khi tạo phôi.</p> : <div className="mt-3 grid gap-2 sm:grid-cols-2">{rules.map((rule) => {
            const field = metadata.find((item) => item.code === rule.code);
            if (!field) return null;
            return <div key={rule.code} className="rounded-lg border border-line bg-white px-3 py-2"><p className="text-xs font-medium">{field.name}{field.config.required || rule.required ? ' *' : ''}{field.config.unit ? ` (${field.config.unit})` : ''}</p><p className="mt-1 text-[10px] text-muted">{field.dataType} · {rule.roles.map((role) => roleLabels[role]).join(' · ')}</p></div>;
          })}</div>}<p className="mt-3 text-[11px] leading-5 text-muted">Thông tin định danh vật lý được kiểm tra trước khi lưu. Sửa thay đổi có thể bị chặn khi phôi đã có tồn kho hoặc liên kết.</p></section>
        {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
        <button disabled={busy || (!selected && !hasIdentity) || (rulesDirty && !hasIdentity)} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo Product Type'}</button>
      </form>
    </section>
  </div>;
}
