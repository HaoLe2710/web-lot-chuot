'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import type { MetadataItem, ProductTypeItem } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  code: z.string().min(1, 'Nhập mã loại.').regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch dưới.'),
  name: z.string().trim().min(1, 'Nhập tên loại sản phẩm.').max(160),
  description: z.string().max(4000),
});
type FormValues = z.infer<typeof schema>;
type RuleRole = 'descriptive' | 'stock_identity' | 'customer_selectable';
type RuleDraft = { code: string; required: boolean; roles: RuleRole[] };
type DefaultMetadata = ProductTypeItem['defaultMetadata'];
const inputClass = 'min-h-11 w-full border border-line bg-white px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt focus:border-vivid-cobalt focus:ring-2 focus:ring-vivid-cobalt/20 disabled:bg-ice-white';
const pageSize = 25;

function friendlyProductTypeError(error: { code?: string; detail?: string } | undefined, fallback: string): string {
  switch (error?.code) {
    case 'PRODUCT_TYPE_IN_USE': return 'Không thể tạm dừng loại này vì sản phẩm đang bán vẫn đang dùng nó.';
    case 'PRODUCT_TYPE_SCHEMA_IN_USE': return 'Không thể đổi cấu hình vì một phôi hiện có sẽ thiếu thông tin.';
    case 'PRODUCT_TYPE_IDENTITY_IN_USE': return 'Không thể đổi cách phân biệt phôi đã có trong kho.';
    case 'PRODUCT_TYPE_OPTIONS_IN_USE': return 'Không thể đổi lựa chọn đang được biến thể sử dụng.';
    case 'PRODUCT_TYPE_VARIANT_IN_USE': return 'Biến thể hiện có cần tiếp tục gắn với phôi cùng loại.';
    default: return error?.detail ?? fallback;
  }
}

function toRules(value: DefaultMetadata): RuleDraft[] {
  if (value.schemaVersion === 2) return value.attributes.map((rule) => ({ ...rule, roles: [...rule.roles] }));
  return value.fields.map((code) => ({ code, required: false, roles: ['descriptive'] }));
}

function attributeCount(value: DefaultMetadata): number {
  return value.schemaVersion === 2 ? value.attributes.length : value.fields.length;
}

function cleanRolesForSave(rule: RuleDraft): RuleRole[] {
  return rule.roles.includes('stock_identity') ? rule.roles.filter((role) => role !== 'descriptive') : rule.roles;
}

export default function ProductTypesPage() {
  const [items, setItems] = useState<ProductTypeItem[]>([]);
  const [metadata, setMetadata] = useState<MetadataItem[]>([]);
  const [selected, setSelected] = useState<ProductTypeItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [rules, setRules] = useState<RuleDraft[]>([]);
  const [rulesDirty, setRulesDirty] = useState(false);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [metadataSearchDraft, setMetadataSearchDraft] = useState('');
  const [metadataSearch, setMetadataSearch] = useState('');
  const [metadataPage, setMetadataPage] = useState(1);
  const [metadataTotalPages, setMetadataTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [metadataLoading, setMetadataLoading] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { code: '', name: '', description: '' } });

  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); setSearch(searchDraft.trim()); }, 250);
    return () => clearTimeout(timer);
  }, [searchDraft]);
  useEffect(() => {
    const timer = setTimeout(() => { setMetadataPage(1); setMetadataSearch(metadataSearchDraft.trim()); }, 250);
    return () => clearTimeout(timer);
  }, [metadataSearchDraft]);

  const loadTypes = useCallback(async () => {
    setLoading(true);
    const all: ProductTypeItem[] = [];
    let requestedPage = 1;
    let totalPages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page: requestedPage, pageSize: 100, includeInactive: true, ...(search ? { search } : {}) } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được loại sản phẩm.'); setLoading(false); return; }
      all.push(...result.data.data);
      totalPages = result.data.meta.totalPages;
      requestedPage += 1;
    } while (requestedPage <= totalPages);
    setItems(all); setError(''); setLoading(false);
  }, [search]);

  const loadMetadata = useCallback(async () => {
    setMetadataLoading(true);
    const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page: metadataPage, pageSize, ...(metadataSearch ? { search: metadataSearch } : {}) } } });
    if (result.error) { setError(result.error.detail ?? 'Không tải được thuộc tính.'); setMetadata([]); setMetadataLoading(false); return; }
    setMetadata(result.data.data);
    setMetadataTotalPages(Math.max(1, result.data.meta.totalPages));
    setError(''); setMetadataLoading(false);
  }, [metadataPage, metadataSearch]);

  useEffect(() => { void loadTypes(); }, [loadTypes]);
  useEffect(() => { if (editing) void loadMetadata(); }, [editing, loadMetadata]);
  useEffect(() => {
    reset(selected ? { code: selected.code, name: selected.name, description: selected.description ?? '' } : { code: '', name: '', description: '' });
    setRules(selected ? toRules(selected.defaultMetadata) : []);
    setRulesDirty(false);
    setError('');
  }, [selected, editing, reset]);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const pageItems = items.slice((page - 1) * pageSize, page * pageSize);
  const hasIdentity = rules.some((rule) => rule.roles.includes('stock_identity'));
  const designRules = rules.filter((rule) => rule.roles.includes('descriptive') && !rule.roles.includes('stock_identity'));
  const activeNameCounts = useMemo(() => items.reduce((counts, item) => counts.set(item.name, (counts.get(item.name) ?? 0) + 1), new Map<string, number>()), [items]);

  function beginCreate() {
    setSelected(null); setEditing(true); setMetadataPage(1); setMetadataSearch(''); setMetadataSearchDraft(''); setError('');
  }

  function beginEdit(item: ProductTypeItem) {
    setSelected(item); setEditing(true); setMetadataPage(1); setMetadataSearch(''); setMetadataSearchDraft(''); setError('');
  }

  function updateRule(code: string, update: (current: RuleDraft | undefined) => RuleDraft | null) {
    setRules((current) => {
      const existing = current.find((rule) => rule.code === code);
      const next = update(existing);
      if (!existing && next) return [...current, next];
      if (existing && !next) return current.filter((rule) => rule.code !== code);
      return current.map((rule) => rule.code === code ? next! : rule);
    });
    setRulesDirty(true);
  }

  function togglePhysical(field: MetadataItem, checked: boolean) {
    updateRule(field.code, (current) => {
      if (!checked) {
        return null;
      }
      const roles: RuleRole[] = [...new Set<RuleRole>([...(current?.roles ?? []).filter((role) => role !== 'descriptive'), 'stock_identity'])];
      return { code: field.code, required: true, roles };
    });
  }

  function toggleCustomerChoice(field: MetadataItem, checked: boolean) {
    updateRule(field.code, (current) => {
      if (checked) {
        const roles: RuleRole[] = [...new Set<RuleRole>([...(current?.roles ?? []).filter((role) => role !== 'descriptive'), 'stock_identity', 'customer_selectable'])];
        return { code: field.code, required: true, roles };
      }
      if (!current) return null;
      const roles = current.roles.filter((role) => role !== 'customer_selectable');
      return roles.length ? { ...current, roles } : null;
    });
  }

  function toggleDesign(field: MetadataItem, checked: boolean) {
    updateRule(field.code, (current) => {
      if (checked) return { code: field.code, required: current?.required ?? false, roles: ['descriptive'] };
      if (!current) return null;
      const roles = current.roles.filter((role) => role !== 'descriptive');
      return roles.length ? { ...current, roles } : null;
    });
  }

  function toggleDesignRequired(code: string, required: boolean) {
    updateRule(code, (current) => current ? { ...current, required } : null);
  }

  const submit = handleSubmit(async (values) => {
    const legacyUnchanged = selected?.defaultMetadata.schemaVersion === 1 && !rulesDirty;
    if (!legacyUnchanged && !hasIdentity) { setError('Chọn ít nhất một thông số để phân biệt phôi trong kho.'); return; }
    const defaultMetadata = legacyUnchanged
      ? selected.defaultMetadata
      : { schemaVersion: 2 as const, attributes: rules.map(({ code, required, roles }) => ({ code, required, roles: cleanRolesForSave({ code, required, roles }) })) };
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: selected.id } }, body: { name: values.name, description: values.description || null, ...(rulesDirty ? { defaultMetadata } : {}) } })
      : await api.POST('/api/v1/admin/catalog/product-types', { body: { code: values.code, name: values.name, description: values.description || null, defaultMetadata } });
    if (result.error) { setError(friendlyProductTypeError(result.error, 'Không lưu được loại sản phẩm.')); setBusy(false); return; }
    setBusy(false); setEditing(false); setSelected(null); setRules([]); setRulesDirty(false); await loadTypes();
  });

  async function toggle(item: ProductTypeItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: item.id } }, body: { isActive: !item.isActive } });
    if (result.error) setError(friendlyProductTypeError(result.error, 'Không đổi được trạng thái.')); else await loadTypes();
  }

  if (editing) return <div className="mx-auto max-w-6xl">
    <button type="button" onClick={() => { setEditing(false); setSelected(null); setError(''); }} className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-vivid-cobalt"><ArrowLeft aria-hidden="true" className="h-4 w-4" />Quay lại danh sách</button>
    <div className="border-b border-line pb-4"><h1 className="text-2xl font-semibold">{selected ? `Sửa ${selected.name}` : 'Tạo loại sản phẩm'}</h1>{selected && <p className="mt-1 font-mono text-xs text-muted">{selected.code}</p>}</div>
    <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-6">
      <section className="grid gap-4 border-b border-line pb-5 md:grid-cols-2">
        {!selected && <div><label htmlFor="type-code" className="mb-1.5 block text-sm font-medium">Mã loại *</label><input id="type-code" {...register('code')} className={`${inputClass} font-mono`} />{errors.code && <FieldError>{errors.code.message}</FieldError>}</div>}
        <div><label htmlFor="type-name" className="mb-1.5 block text-sm font-medium">Tên loại *</label><input id="type-name" {...register('name')} className={inputClass} />{errors.name && <FieldError>{errors.name.message}</FieldError>}</div>
        <div className="md:col-span-2"><label htmlFor="type-description" className="mb-1.5 block text-sm font-medium">Mô tả <span className="font-normal text-muted">(tùy chọn)</span></label><textarea id="type-description" rows={2} {...register('description')} className={`${inputClass} min-h-20 py-2`} /></div>
      </section>

      <section>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-lg font-semibold">Thông số phôi</h2></div><div className="relative sm:w-72"><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input aria-label="Tìm thuộc tính" type="search" placeholder="Tìm thuộc tính" value={metadataSearchDraft} onChange={(event) => setMetadataSearchDraft(event.target.value)} className={`${inputClass} pl-9`} /></div></div>
        <div className="mt-3 divide-y divide-line border-y border-line lg:hidden">
          {metadataLoading ? <p role="status" className="py-8 text-center text-sm text-muted">Đang tải thuộc tính…</p> : metadata.map((field) => {
            const rule = rules.find((entry) => entry.code === field.code);
            const stock = Boolean(rule?.roles.includes('stock_identity'));
            const customer = Boolean(rule?.roles.includes('customer_selectable'));
            return <article key={field.code} className="py-4">
              <h3 className="break-words text-sm font-semibold">{field.name}</h3>
              {field.config.unit && <p className="mt-1 text-xs text-muted">Đơn vị: {field.config.unit}</p>}
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="flex min-h-10 items-center gap-2 text-sm"><input aria-label={field.name + ' · thông số phôi'} type="checkbox" checked={stock} onChange={(event) => togglePhysical(field, event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" />Dùng trong kho</label>
                <label className="flex min-h-10 items-center gap-2 text-sm"><input aria-label={field.name + ' · khách chọn'} type="checkbox" checked={customer} onChange={(event) => toggleCustomerChoice(field, event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" />Cho phép chọn</label>
              </div>
            </article>;
          })}
          {!metadataLoading && metadata.length === 0 && <p className="py-8 text-center text-sm text-muted">Không tìm thấy thuộc tính đang hoạt động.</p>}
        </div>
        <div className="mt-3 hidden overflow-x-auto border-y border-line lg:block">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-line bg-ice-white/70"><tr><th scope="col" className="px-3 py-3 text-xs font-semibold text-muted">Thuộc tính</th><th scope="col" className="w-40 px-3 py-3 text-xs font-semibold text-muted">Thông số phôi</th><th scope="col" className="w-40 px-3 py-3 text-xs font-semibold text-muted">Khách chọn</th></tr></thead>
            <tbody className="divide-y divide-line">{metadataLoading ? <tr><td colSpan={3} className="px-3 py-8 text-center text-sm text-muted">Đang tải thuộc tính…</td></tr> : metadata.map((field) => {
              const rule = rules.find((entry) => entry.code === field.code);
              const stock = Boolean(rule?.roles.includes('stock_identity'));
              const customer = Boolean(rule?.roles.includes('customer_selectable'));
              return <tr key={field.code} className="hover:bg-ice-white/50"><th scope="row" className="px-3 py-3 text-left"><span className="block font-medium">{field.name}</span>{field.config.unit ? <span className="mt-1 block text-xs text-muted">Đơn vị: {field.config.unit}</span> : null}</th><td className="px-3 py-3"><label className="inline-flex min-h-10 items-center gap-2"><input aria-label={field.name + ' · thông số phôi'} type="checkbox" checked={stock} onChange={(event) => togglePhysical(field, event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" />Dùng trong kho</label></td><td className="px-3 py-3"><label className="inline-flex min-h-10 items-center gap-2"><input aria-label={field.name + ' · khách chọn'} type="checkbox" checked={customer} onChange={(event) => toggleCustomerChoice(field, event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" />Cho phép chọn</label></td></tr>;
            })}</tbody>
          </table>
          {!metadataLoading && metadata.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">Không tìm thấy thuộc tính đang hoạt động.</p>}
        </div>
        <div className="flex flex-col gap-2 py-2 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><span>Trang thuộc tính {metadataPage}/{metadataTotalPages}</span><div className="flex gap-2"><button type="button" disabled={metadataPage <= 1 || metadataLoading} onClick={() => setMetadataPage((current) => Math.max(1, current - 1))} className="min-h-9 border border-line px-3 disabled:opacity-40">Trước</button><button type="button" disabled={metadataPage >= metadataTotalPages || metadataLoading} onClick={() => setMetadataPage((current) => Math.min(metadataTotalPages, current + 1))} className="min-h-9 border border-line px-3 disabled:opacity-40">Sau</button></div></div>
      </section>

      <details className="border-y border-line py-3">
        <summary className="cursor-pointer list-none text-sm font-semibold">Thông tin riêng của sản phẩm <span className="ml-1 text-xs font-normal text-muted">{designRules.length}</span></summary>
        <p className="mt-2 max-w-3xl text-xs text-muted">Các thuộc tính mô tả mẫu thiết kế. Thông số phôi được lấy từ phôi đã chọn.</p>
        <div className="mt-3 divide-y divide-line border-y border-line">{metadata.filter((field) => !rules.some((rule) => rule.code === field.code && rule.roles.includes('stock_identity'))).map((field) => {
          const rule = rules.find((entry) => entry.code === field.code);
          const checked = Boolean(rule?.roles.includes('descriptive') && !rule.roles.includes('stock_identity'));
          return <div key={field.code} className="flex flex-wrap items-center justify-between gap-3 py-3"><label className="flex min-h-10 items-center gap-3 text-sm"><input aria-label={`${field.name} · mô tả sản phẩm`} type="checkbox" checked={checked} onChange={(event) => toggleDesign(field, event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" /><span><span className="block font-medium">{field.name}</span><span className="block text-xs text-muted">{field.code} · {field.dataType}</span></span></label>{checked && <label className="flex min-h-10 items-center gap-2 text-xs"><input type="checkbox" checked={Boolean(rule?.required)} onChange={(event) => toggleDesignRequired(field.code, event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" />Bắt buộc</label>}</div>;
        })}{metadata.filter((field) => !rules.some((rule) => rule.code === field.code && rule.roles.includes('stock_identity'))).length === 0 && <p className="py-4 text-sm text-muted">Không có thuộc tính phù hợp với nội dung sản phẩm.</p>}</div>
      </details>

      {selected?.defaultMetadata.schemaVersion === 1 && <p role="status" className="border-l-2 border-sunny-yellow bg-ice-white px-4 py-3 text-sm">Loại này dùng cấu hình cũ. Cấu hình cũ được giữ nếu bạn không thay đổi thuộc tính.</p>}
      {!hasIdentity && <p role="alert" className="border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm">Chọn ít nhất một thông số phôi trước khi lưu cấu hình.</p>}
      {error && <p role="alert" className="border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm">{error}</p>}
      <div className="-mx-4 flex flex-col-reverse gap-2 border-t border-line bg-white px-4 py-3 sm:-mx-6 sm:flex-row sm:justify-end sm:px-6 lg:-mx-8 lg:px-8"><button type="button" onClick={() => { setEditing(false); setSelected(null); setError(''); }} className="min-h-11 border border-line px-4 text-sm font-semibold">Hủy</button><button disabled={busy || (!hasIdentity && !(selected?.defaultMetadata.schemaVersion === 1 && !rulesDirty))} className="min-h-11 bg-vivid-cobalt px-5 text-sm font-semibold text-white active:opacity-90 disabled:opacity-50">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo loại sản phẩm'}</button></div>
    </form>
  </div>;

  return <div className="w-full">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-semibold">Loại sản phẩm</h1><p className="mt-1 text-sm text-muted">{items.length.toLocaleString('vi-VN')} loại</p></div><button type="button" onClick={beginCreate} className="inline-flex min-h-11 items-center justify-center gap-2 bg-vivid-cobalt px-4 text-sm font-semibold text-white active:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt"><Plus aria-hidden="true" className="h-4 w-4" />Tạo loại</button></div>
    <div className="mt-5 flex flex-col gap-2 border-y border-line py-3 sm:flex-row sm:items-center"><form className="relative min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchDraft.trim()); }}><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input type="search" aria-label="Tìm loại sản phẩm" placeholder="Tìm theo tên hoặc mã" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} className={`${inputClass} pl-9`} /></form></div>
    {error && <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm"><span>{error}</span><button type="button" onClick={() => void loadTypes()} className="min-h-9 font-semibold text-vivid-cobalt">Thử lại</button></div>}
    <div className="mt-4 space-y-3 lg:hidden">
      {loading ? <p role="status" className="py-10 text-center text-sm text-muted">Đang tải loại sản phẩm…</p> : pageItems.map((item) => <article key={item.id} className="border-b border-line py-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words font-semibold">{item.name}</h2><code className="mt-1 block break-all font-mono text-xs text-muted">{item.code}</code></div><span className="inline-flex shrink-0 items-center gap-2 text-xs"><span aria-hidden="true" className={'h-2 w-2 ' + (item.isActive ? 'bg-vivid-cobalt' : 'bg-deep-ink/30')} />{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></div>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs"><div><dt className="text-muted">Thuộc tính</dt><dd className="mt-0.5 font-semibold tabular-nums">{attributeCount(item.defaultMetadata)}</dd></div><div><dt className="text-muted">Phôi</dt><dd className="mt-0.5 font-semibold tabular-nums">{item.inventoryItemCount}</dd></div><div><dt className="text-muted">Sản phẩm</dt><dd className="mt-0.5 font-semibold tabular-nums">{item.productCount}</dd></div></dl>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => beginEdit(item)} className="min-h-10 border border-line px-3 text-sm font-semibold text-vivid-cobalt">Sửa</button><button type="button" onClick={() => void toggle(item)} className="min-h-10 px-3 text-sm font-semibold">{item.isActive ? 'Tạm dừng' : 'Kích hoạt'}</button></div>
      </article>)}
      {!loading && pageItems.length === 0 && <div className="py-10 text-center"><p className="font-semibold">Chưa có loại sản phẩm phù hợp</p><button type="button" onClick={beginCreate} className="mt-3 min-h-10 font-semibold text-vivid-cobalt">Tạo loại sản phẩm</button></div>}
    </div>
    <div className="mt-4 hidden overflow-x-auto border-y border-line lg:block"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="border-b border-line bg-ice-white/70"><tr>{['Loại sản phẩm', 'Thuộc tính', 'Phôi', 'Sản phẩm', 'Trạng thái', ''].map((label) => <th key={label} scope="col" className="px-3 py-3 text-xs font-semibold text-muted">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-line">{loading ? <tr><td colSpan={6} className="px-3 py-10 text-center text-sm text-muted">Đang tải loại sản phẩm…</td></tr> : pageItems.map((item) => <tr key={item.id} className="hover:bg-ice-white/50"><th scope="row" className="px-3 py-3 text-left"><span className="block font-semibold">{item.name}</span><span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><span className="font-mono">{item.code}</span>{(activeNameCounts.get(item.name) ?? 0) > 1 && <span className="text-deep-ink/70">· mã giúp phân biệt</span>}</span></th><td className="px-3 py-3 tabular-nums">{attributeCount(item.defaultMetadata)}</td><td className="px-3 py-3 tabular-nums">{item.inventoryItemCount}</td><td className="px-3 py-3 tabular-nums">{item.productCount}</td><td className="px-3 py-3"><span className="inline-flex items-center gap-2 text-xs"><span aria-hidden="true" className={'h-2 w-2 ' + (item.isActive ? 'bg-vivid-cobalt' : 'bg-deep-ink/30')} />{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></td><td className="px-3 py-3"><div className="flex items-center gap-3"><button type="button" onClick={() => beginEdit(item)} className="min-h-9 px-2 text-xs font-semibold text-vivid-cobalt hover:underline">Sửa</button><button type="button" onClick={() => void toggle(item)} className="min-h-9 px-2 text-xs font-semibold hover:underline">{item.isActive ? 'Tạm dừng' : 'Kích hoạt'}</button></div></td></tr>)}</tbody>
    </table>{!loading && pageItems.length === 0 && <div className="px-4 py-12 text-center"><p className="font-semibold">Chưa có loại sản phẩm phù hợp</p><button type="button" onClick={beginCreate} className="mt-3 min-h-10 font-semibold text-vivid-cobalt">Tạo loại sản phẩm</button></div>}</div>
    <div className="flex flex-col gap-2 py-3 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><span>{items.length.toLocaleString('vi-VN')} kết quả · Trang {page}/{totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex min-h-10 items-center gap-1 border border-line px-3 font-semibold disabled:opacity-40"><ChevronLeft aria-hidden="true" className="h-4 w-4" />Trước</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} className="inline-flex min-h-10 items-center gap-1 border border-line px-3 font-semibold disabled:opacity-40">Sau<ChevronRight aria-hidden="true" className="h-4 w-4" /></button></div></div>
  </div>;
}

function FieldError({ children }: { children?: React.ReactNode }) { return <p role="alert" className="mt-1 text-xs text-danger">{children}</p>; }
