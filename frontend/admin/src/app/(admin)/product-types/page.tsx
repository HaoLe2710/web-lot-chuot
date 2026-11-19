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
const roleOptions: ReadonlyArray<{ role: RuleRole; label: string; description: string }> = [
  { role: 'descriptive', label: 'Ghi vào thông tin sản phẩm', description: 'Quản trị viên nhập giá trị này khi tạo hoặc sửa sản phẩm bán.' },
  { role: 'stock_identity', label: 'Dùng để phân biệt phôi trong kho', description: 'Giúp kho nhận ra hai cấu hình phôi khác nhau và phát hiện phôi bị tạo trùng.' },
  { role: 'customer_selectable', label: 'Cho khách chọn khi mua', description: 'Hiện thành lựa chọn trên trang sản phẩm, ví dụ khách chọn kích cỡ hoặc màu.' },
];
const roleLabels: Record<RuleRole, string> = {
  descriptive: 'Thông tin sản phẩm',
  stock_identity: 'Phân biệt phôi trong kho',
  customer_selectable: 'Khách chọn khi mua',
};
const inputClass = 'min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function inputTypeLabel(dataType: MetadataItem['dataType']): string {
  switch (dataType) {
    case 'text': return 'Nhập văn bản';
    case 'number': return 'Nhập số';
    case 'boolean': return 'Chọn Có hoặc Không';
    case 'select': return 'Chọn một giá trị';
    case 'multi_select': return 'Chọn nhiều giá trị';
  }
}

function friendlyProductTypeError(error: { code?: string; detail?: string } | undefined, fallback: string): string {
  switch (error?.code) {
    case 'PRODUCT_TYPE_IN_USE':
      return 'Không thể tạm dừng loại sản phẩm này vì sản phẩm đang hoạt động vẫn đang dùng nó.';
    case 'PRODUCT_TYPE_SCHEMA_IN_USE':
      return 'Không thể lưu thay đổi này vì một phôi hiện có sẽ thiếu thông tin bắt buộc hoặc không còn khớp với loại sản phẩm.';
    case 'PRODUCT_TYPE_IDENTITY_IN_USE':
      return 'Không thể đổi cách phân biệt phôi khi đã có phôi dùng cấu hình hiện tại. Hãy tạo loại sản phẩm mới để chuyển đổi riêng.';
    case 'PRODUCT_TYPE_OPTIONS_IN_USE':
      return 'Không thể đổi lựa chọn này vì một biến thể hiện có sẽ không còn khớp với phôi đang dùng.';
    case 'PRODUCT_TYPE_VARIANT_IN_USE':
      return 'Mỗi biến thể của loại sản phẩm này cần được gắn với một phôi cùng loại.';
    default:
      return error?.detail ?? fallback;
  }
}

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
    if (!legacyUnchanged && !hasIdentity) { setError('Chọn ít nhất một thuộc tính dùng để phân biệt phôi trong kho trước khi lưu.'); return; }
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
    if (result.error) { setError(friendlyProductTypeError(result.error, 'Không lưu được loại sản phẩm.')); setBusy(false); return; }
    setSelected(null); reset({ code: '', name: '', description: '' }); setRules([]); setRulesDirty(false); setBusy(false); await load();
  });

  async function toggle(item: ProductTypeItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: item.id } }, body: { isActive: !item.isActive } });
    if (result.error) setError(friendlyProductTypeError(result.error, 'Không đổi được trạng thái.')); else await load();
  }

  return <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(22rem,.95fr)]">
    <section className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Cấu hình sản phẩm</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Loại sản phẩm</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Chọn thông tin cần nhập cho phôi và sản phẩm, rồi quyết định mục nào dùng trong kho hoặc khách sẽ chọn khi mua.</p></div><input aria-label="Tìm loại sản phẩm" placeholder="Tìm loại…" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} sm:max-w-64`} /></div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0EB] p-3 text-sm text-[#9A3412]">{error}</p>}
      <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left"><thead className="bg-[#F8FAFF]"><tr>{['Loại sản phẩm', 'Sản phẩm', 'Vật tư', 'Thuộc tính', 'Trạng thái', ''].map((label) => <th key={label} className="px-4 py-3 text-[10px] font-bold uppercase tracking-[.12em] text-muted">{label}</th>)}</tr></thead><tbody className="divide-y divide-line">{loading ? <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">Đang tải…</td></tr> : items.map((item) => <tr key={item.id} className="hover:bg-[#FBFCFF]"><td className="px-4 py-4"><button onClick={() => setSelected(item)} className="text-left font-semibold hover:text-vivid-cobalt">{item.name}</button><p className="mt-1 text-[11px] text-muted">{item.code}</p></td><td className="px-4 py-4 text-sm tabular-nums">{item.productCount}</td><td className="px-4 py-4 text-sm tabular-nums">{item.inventoryItemCount}</td><td className="px-4 py-4 text-sm">{metadataCount(item.defaultMetadata)}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.isActive ? 'bg-[#E4F5EB] text-[#17643A]' : 'bg-[#F0F1F4] text-[#626B7A]'}`}>{item.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></td><td className="px-4 py-4"><div className="flex gap-3"><button onClick={() => setSelected(item)} className="text-xs font-semibold text-vivid-cobalt">Sửa</button><button onClick={() => void toggle(item)} className="text-xs font-semibold text-[#8F3220]">{item.isActive ? 'Tắt' : 'Bật'}</button></div></td></tr>)}</tbody></table></div>{!loading && items.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted">Chưa có loại sản phẩm phù hợp.</p>}</div>
    </section>
    <section className="h-fit rounded-2xl border border-line bg-white p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{selected ? 'Chỉnh sửa' : 'Thêm mới'}</p><h2 className="mt-1 text-xl font-semibold">{selected ? selected.name : 'Cấu hình loại sản phẩm'}</h2></div>{selected && <button type="button" onClick={() => setSelected(null)} className="text-xs font-semibold text-vivid-cobalt">Tạo mới</button>}</div>
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
        <div><label htmlFor="type-code" className="mb-1.5 block text-sm font-medium">Mã loại</label><input id="type-code" disabled={!!selected} {...register('code')} placeholder="desk_mat" className={inputClass} />{errors.code && <p className="mt-1 text-xs text-[#B42318]">{errors.code.message}</p>}</div>
        <div><label htmlFor="type-name" className="mb-1.5 block text-sm font-medium">Tên hiển thị</label><input id="type-name" {...register('name')} className={inputClass} />{errors.name && <p className="mt-1 text-xs text-[#B42318]">{errors.name.message}</p>}</div>
        <div><label htmlFor="type-description" className="mb-1.5 block text-sm font-medium">Mô tả</label><textarea id="type-description" rows={2} {...register('description')} className="w-full rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-vivid-cobalt" /></div>
        <fieldset><legend className="text-sm font-semibold">Thông tin cần dùng cho loại sản phẩm này</legend><p className="mt-1 text-xs leading-5 text-muted">Chọn các mục lấy từ Thư viện thuộc tính. Sau đó chọn nơi cần dùng: phần mô tả sản phẩm, quản lý phôi trong kho, hoặc lựa chọn mua hàng.</p><div className="mt-3 rounded-xl border border-vivid-cobalt/15 bg-[#F7F9FF] p-3"><p className="text-xs font-semibold text-deep-ink">Ví dụ dễ hình dung</p><p className="mt-1 text-xs leading-5 text-muted">Kích cỡ và màu sắc có thể vừa phân biệt phôi trong kho, vừa cho khách chọn khi mua. Độ dày có thể chỉ dùng làm thông tin mô tả.</p></div><label htmlFor="type-metadata-search" className="sr-only">Tìm thuộc tính</label><input id="type-metadata-search" type="search" value={metadataSearch} onChange={(event) => setMetadataSearch(event.target.value)} placeholder="Tìm thuộc tính…" className={`${inputClass} mt-3`} />
          <div className="mt-2 space-y-2 rounded-xl border border-line p-3">{visibleMetadata.length ? visibleMetadata.map((field) => {
            const rule = rules.find((item) => item.code === field.code);
            const roles = rule?.roles ?? [];
            const requiredByIdentity = roles.includes('stock_identity');
            const requiredByMetadata = Boolean(field.config.required);
            return <div key={field.id} className={`rounded-xl border p-3 ${rule ? 'border-vivid-cobalt/30 bg-[#F7F9FF]' : 'border-line'}`}>
              <label className="flex cursor-pointer items-start gap-2"><input type="checkbox" checked={Boolean(rule)} onChange={(event) => toggleMetadata(field, event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2359DE]" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{field.name}</span><span className="mt-0.5 block text-[11px] text-muted">{field.dataType}{field.config.unit ? ` · ${field.config.unit}` : ''}{field.config.options?.length ? ` · ${field.config.options.length} lựa chọn` : ''}</span></span></label>
              {rule && <div className="mt-3 space-y-3 border-t border-line pt-3">
                <p className="text-xs font-semibold">Chọn cách dùng</p>
                <div className="space-y-2">{roleOptions.map(({ role, label, description }) => {
                  const automaticallySelected = role === 'stock_identity' && roles.includes('customer_selectable');
                  return <div key={role} className="rounded-lg border border-line bg-white p-2.5">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input type="checkbox" checked={roles.includes(role)} disabled={automaticallySelected} onChange={(event) => toggleRole(field.code, role, event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#2359DE]" />
                      <span><span className="block text-xs font-semibold">{label}</span><span className="mt-1 block text-[11px] leading-4 text-muted">{description}</span></span>
                    </label>
                    {automaticallySelected && <p className="ml-6 mt-1.5 text-[11px] font-medium leading-4 text-vivid-cobalt">Tự bật vì khách cần nhận đúng phôi theo lựa chọn này.</p>}
                  </div>;
                })}</div>
                <div className="rounded-lg bg-ice-white p-3">
                  {requiredByMetadata || requiredByIdentity ? <><p className="text-xs font-semibold">Bắt buộc nhập</p><p className="mt-1 text-[11px] leading-4 text-muted">{requiredByMetadata ? 'Được đặt bắt buộc trong Thư viện thuộc tính.' : 'Luôn phải nhập để kho phân biệt đúng cấu hình phôi.'}</p></> : <><label className="flex items-start gap-2 text-xs font-semibold"><input type="checkbox" checked={Boolean(rule.required)} onChange={(event) => toggleRequired(field.code, event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2359DE]" />Bắt buộc nhập khi tạo phôi và sản phẩm</label><p className="ml-6 mt-1 text-[11px] leading-4 text-muted">Bật mục này nếu không được phép để trống giá trị.</p></>}
                </div>
              </div>}
            </div>;
          }) : <p className="p-2 text-xs text-muted">Không tìm thấy thuộc tính đang hoạt động.</p>}</div>
        </fieldset>
        <section className="rounded-xl border border-line bg-ice-white p-4"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-vivid-cobalt">Xem trước kết quả</p><h3 className="mt-1 text-sm font-semibold">Khi tạo phôi, quản trị viên sẽ nhập</h3>{rules.length === 0 ? <p className="mt-2 text-xs leading-5 text-muted">Chọn ít nhất một thông tin bên trên. Mỗi thông tin đã chọn sẽ thành một trường nhập trong biểu mẫu tạo phôi.</p> : <div className="mt-3 grid gap-2 sm:grid-cols-2">{rules.map((rule) => {
            const field = metadata.find((item) => item.code === rule.code);
            if (!field) return null;
            const required = Boolean(field.config.required || rule.required || rule.roles.includes('stock_identity'));
            const options = field.config.options?.map((option) => option.label) ?? [];
            return <div key={rule.code} className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-start justify-between gap-2"><p className="text-xs font-semibold">{field.name}{field.config.unit ? ` (${field.config.unit})` : ''}</p><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${required ? 'bg-[#EAF7EE] text-[#17643A]' : 'bg-[#F0F1F4] text-[#626B7A]'}`}>{required ? 'Bắt buộc nhập' : 'Có thể bỏ trống'}</span></div><p className="mt-1 text-[11px] text-muted">{inputTypeLabel(field.dataType)}</p>{options.length > 0 && <p className="mt-1 text-[11px] leading-4 text-muted">Lựa chọn: {options.join(', ')}</p>}<div className="mt-2 flex flex-wrap gap-1.5">{rule.roles.map((role) => <span key={role} className="rounded-full bg-[#F1F4FA] px-2 py-1 text-[10px] font-medium text-deep-ink">{roleLabels[role]}</span>)}</div></div>;
          })}</div>}<p className="mt-3 text-[11px] leading-5 text-muted">Thông tin định danh vật lý được kiểm tra trước khi lưu. Sửa thay đổi có thể bị chặn khi phôi đã có tồn kho hoặc liên kết.</p></section>
        {error && <p role="alert" className="text-sm leading-5 text-[#B42318]">{error}</p>}
        <button disabled={busy || (!selected && !hasIdentity) || (rulesDirty && !hasIdentity)} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo loại sản phẩm'}</button>
      </form>
    </section>
  </div>;
}
