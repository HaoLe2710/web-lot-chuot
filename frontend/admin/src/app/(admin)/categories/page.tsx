'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { CategoryItem } from '@pod/global';
import { slugify } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  name: z.string().trim().min(1, 'Nhập tên danh mục.').max(160),
  slug: z.string().min(1, 'Nhập slug.').regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug chỉ gồm chữ thường, số và dấu gạch ngang.'),
  parentId: z.string(),
  description: z.string().max(4000),
  sortOrder: z.number().int().min(-100000).max(100000),
});
type FormValues = z.infer<typeof schema>;
const initial: FormValues = { name: '', slug: '', parentId: '', description: '', sortOrder: 0 };

function descendantIds(items: CategoryItem[], startId: string): Set<string> {
  const descendants = new Set<string>([startId]);
  const pending = [startId];
  while (pending.length) {
    const parentId = pending.pop();
    if (!parentId) continue;
    for (const item of items) {
      if (item.parentId === parentId && !descendants.has(item.id)) {
        descendants.add(item.id);
        pending.push(item.id);
      }
    }
  }
  return descendants;
}

export default function CategoriesPage() {
  const [items, setItems] = useState<CategoryItem[]>([]);
  const [selected, setSelected] = useState<CategoryItem | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: initial });
  const currentName = watch('name');
  const parentId = watch('parentId');

  const load = useCallback(async () => {
    setLoading(true);
    const result = await api.GET('/api/v1/admin/catalog/categories', { params: { query: { page: 1, pageSize: 100, includeInactive: true, ...(search.trim() ? { search: search.trim() } : {}) } } });
    if (result.error) setError(result.error.detail ?? 'Không tải được danh mục.');
    else { setItems(result.data.data); setError(''); }
    setLoading(false);
  }, [search]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { reset(selected ? { name: selected.name, slug: selected.slug, parentId: selected.parentId ?? '', description: selected.description ?? '', sortOrder: selected.sortOrder } : initial); }, [selected, reset]);

  const blockedParentIds = useMemo(() => selected ? descendantIds(items, selected.id) : new Set<string>(), [items, selected]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, CategoryItem[]>();
    for (const item of items) {
      const list = map.get(item.parentId) ?? [];
      list.push(item);
      map.set(item.parentId, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));
    return map;
  }, [items]);
  const treeItems = useMemo(() => {
    const result: Array<{ item: CategoryItem; depth: number }> = [];
    const visit = (parent: string | null, depth: number, seen: Set<string>) => {
      for (const item of childrenByParent.get(parent) ?? []) {
        if (seen.has(item.id)) continue;
        result.push({ item, depth });
        const nextSeen = new Set(seen); nextSeen.add(item.id);
        visit(item.id, Math.min(depth + 1, 6), nextSeen);
      }
    };
    visit(null, 0, new Set());
    for (const item of items) if (!result.some((row) => row.item.id === item.id)) result.push({ item, depth: 0 });
    return result;
  }, [childrenByParent, items]);

  const submit = handleSubmit(async (values) => {
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/categories/{id}', { params: { path: { id: selected.id } }, body: { name: values.name, slug: values.slug, parentId: values.parentId || null, description: values.description || null, sortOrder: values.sortOrder } })
      : await api.POST('/api/v1/admin/catalog/categories', { body: { name: values.name, slug: values.slug, ...(values.parentId ? { parentId: values.parentId } : {}), description: values.description || null, sortOrder: values.sortOrder, status: 'ACTIVE' } });
    if (result.error) { setError(result.error.detail ?? 'Không lưu được danh mục.'); setBusy(false); return; }
    setSelected(null); reset(initial); setBusy(false); await load();
  });

  async function toggle(item: CategoryItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/categories/{id}', { params: { path: { id: item.id } }, body: { status: item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } });
    if (result.error) setError(result.error.detail ?? 'Không đổi được trạng thái danh mục.'); else await load();
  }

  return <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(19rem,.85fr)]">
    <section className="min-w-0"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Navigation</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Danh mục</h1><p className="mt-2 text-sm text-muted">Sắp xếp theo cây, thứ tự hiển thị và trạng thái.</p></div><input aria-label="Tìm danh mục" placeholder="Tìm danh mục…" value={search} onChange={(event) => setSearch(event.target.value)} className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt" /></div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0EB] p-3 text-sm text-[#9A3412]">{error}</p>}
      <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-white"><ul className="divide-y divide-line">{loading ? <li className="p-8 text-center text-sm text-muted">Đang tải…</li> : treeItems.map(({ item, depth }) => <li key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-[#FBFCFF]"><div className="flex min-w-0 items-center gap-2" style={{ paddingInlineStart: `${Math.min(depth, 5) * 18}px` }}><span aria-hidden="true" className="text-vivid-cobalt">{depth ? '↳' : '◇'}</span><div className="min-w-0"><button onClick={() => setSelected(item)} className="max-w-full truncate text-left font-semibold hover:text-vivid-cobalt">{item.name}</button><p className="mt-0.5 truncate text-xs text-muted">/{item.slug} · thứ tự {item.sortOrder}</p></div></div><div className="flex shrink-0 items-center gap-3 pl-5"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.status === 'ACTIVE' ? 'bg-[#E4F5EB] text-[#17643A]' : 'bg-[#F0F1F4] text-[#626B7A]'}`}>{item.status === 'ACTIVE' ? 'Hiển thị' : 'Ẩn'}</span><button onClick={() => setSelected(item)} className="text-xs font-semibold text-vivid-cobalt">Sửa</button><button onClick={() => void toggle(item)} className="text-xs font-semibold text-[#8F3220]">{item.status === 'ACTIVE' ? 'Ẩn' : 'Hiện'}</button></div></li>)}</ul>{!loading && items.length === 0 && <p className="px-5 py-12 text-center text-sm text-muted">Chưa có danh mục.</p>}</div>
    </section>
    <section className="h-fit rounded-2xl border border-line bg-white p-5 sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{selected ? 'Chỉnh sửa' : 'Thêm mới'}</p><h2 className="mt-1 text-xl font-semibold">{selected ? selected.name : 'Danh mục'}</h2></div>{selected && <button onClick={() => setSelected(null)} className="text-xs font-semibold text-vivid-cobalt">Thêm mới</button>}</div>
      <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
        <div><label htmlFor="category-name" className="mb-1.5 block text-sm font-medium">Tên danh mục</label><input id="category-name" {...register('name')} onChange={(event) => { setValue('name', event.target.value, { shouldDirty: true }); if (!selected) setValue('slug', slugify(event.target.value), { shouldDirty: true }); }} className="min-h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt" />{errors.name && <p className="mt-1 text-xs text-[#B42318]">{errors.name.message}</p>}</div>
        <div><label htmlFor="category-slug" className="mb-1.5 block text-sm font-medium">Slug</label><input id="category-slug" {...register('slug')} className="min-h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt" />{errors.slug && <p className="mt-1 text-xs text-[#B42318]">{errors.slug.message}</p>}<p className="mt-1 text-[11px] text-muted">Gợi ý từ tên: {slugify(currentName || '') || '—'}</p></div>
        <div><label htmlFor="category-parent" className="mb-1.5 block text-sm font-medium">Danh mục cha</label><select id="category-parent" {...register('parentId')} className="min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value="">Không có</option>{treeItems.filter(({ item }) => item.status === 'ACTIVE' && !blockedParentIds.has(item.id)).map(({ item, depth }) => <option key={item.id} value={item.id}>{'　'.repeat(depth)}{item.name}</option>)}</select>{parentId && blockedParentIds.has(parentId) && <p className="mt-1 text-xs text-[#B42318]">Không thể chọn danh mục con làm cha.</p>}</div>
        <div className="grid grid-cols-2 gap-3"><div><label htmlFor="category-order" className="mb-1.5 block text-sm font-medium">Thứ tự</label><input id="category-order" type="number" {...register('sortOrder', { valueAsNumber: true })} className="min-h-11 w-full rounded-xl border border-line px-3 text-sm" /></div><div><label htmlFor="category-description" className="mb-1.5 block text-sm font-medium">Mô tả</label><input id="category-description" {...register('description')} className="min-h-11 w-full rounded-xl border border-line px-3 text-sm" /></div></div>
        {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}<button disabled={busy} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo danh mục'}</button>
      </form>
    </section>
  </div>;
}
