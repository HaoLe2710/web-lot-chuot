'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ArrowLeft, ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import type { CategoryItem } from '@pod/global';
import { slugify } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  name: z.string().trim().min(1, 'Nhập tên danh mục.').max(160),
  slug: z.string().min(1, 'Nhập slug.').regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug chỉ gồm chữ thường, số và dấu gạch ngang.'),
  parentId: z.string(), description: z.string().max(4000), sortOrder: z.number().int().min(-100000).max(100000),
});
type FormValues = z.infer<typeof schema>;
const initial: FormValues = { name: '', slug: '', parentId: '', description: '', sortOrder: 0 };
const inputClass = 'min-h-11 w-full border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-2 focus:ring-vivid-cobalt/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt';

function descendantIds(items: CategoryItem[], startId: string): Set<string> {
  const descendants = new Set<string>([startId]);
  const pending = [startId];
  while (pending.length) {
    const parentId = pending.pop();
    if (!parentId) continue;
    for (const item of items) if (item.parentId === parentId && !descendants.has(item.id)) { descendants.add(item.id); pending.push(item.id); }
  }
  return descendants;
}

export default function CategoriesPage() {
  const [items, setItems] = useState<CategoryItem[]>([]);
  const [selected, setSelected] = useState<CategoryItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const [autoSlug, setAutoSlug] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: initial });
  const parentId = watch('parentId');

  const load = useCallback(async () => {
    setLoading(true);
    const all: CategoryItem[] = [];
    let page = 1;
    let totalPages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/categories', { params: { query: { page, pageSize: 100, includeInactive: true } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được danh mục.'); setLoading(false); return; }
      all.push(...result.data.data);
      totalPages = result.data.meta.totalPages;
      page += 1;
    } while (page <= totalPages);
    setItems(all); setError(''); setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    reset(selected ? { name: selected.name, slug: selected.slug, parentId: selected.parentId ?? '', description: selected.description ?? '', sortOrder: selected.sortOrder } : initial);
    setAutoSlug(!selected);
    setError('');
  }, [selected, editing, reset]);

  const blockedParentIds = useMemo(() => selected ? descendantIds(items, selected.id) : new Set<string>(), [items, selected]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, CategoryItem[]>();
    for (const item of items) { const list = map.get(item.parentId) ?? []; list.push(item); map.set(item.parentId, list); }
    for (const list of map.values()) list.sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'vi'));
    return map;
  }, [items]);
  const treeItems = useMemo(() => {
    const result: Array<{ item: CategoryItem; depth: number }> = [];
    const visit = (parent: string | null, depth: number, seen: Set<string>) => {
      for (const item of childrenByParent.get(parent) ?? []) {
        if (seen.has(item.id)) continue;
        result.push({ item, depth });
        const nextSeen = new Set(seen); nextSeen.add(item.id); visit(item.id, Math.min(depth + 1, 8), nextSeen);
      }
    };
    visit(null, 0, new Set());
    for (const item of items) if (!result.some(({ item: row }) => row.id === item.id)) result.push({ item, depth: 0 });
    return result;
  }, [childrenByParent, items]);
  const visibleIds = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return null;
    const included = new Set<string>();
    for (const item of items) {
      if (!`${item.name} ${item.slug}`.toLocaleLowerCase().includes(query)) continue;
      included.add(item.id);
      let parent = item.parentId;
      while (parent) { included.add(parent); parent = items.find((row) => row.id === parent)?.parentId ?? null; }
    }
    return included;
  }, [items, search]);
  const visibleTree = treeItems.filter(({ item }) => !visibleIds || visibleIds.has(item.id));

  function beginCreate() { setSelected(null); setEditing(true); setError(''); }
  function beginEdit(item: CategoryItem) { setSelected(item); setEditing(true); setError(''); }

  const submit = handleSubmit(async (values) => {
    setBusy(true); setError('');
    const result = selected
      ? await api.PATCH('/api/v1/admin/catalog/categories/{id}', { params: { path: { id: selected.id } }, body: { name: values.name, slug: values.slug, parentId: values.parentId || null, description: values.description || null, sortOrder: values.sortOrder } })
      : await api.POST('/api/v1/admin/catalog/categories', { body: { name: values.name, slug: values.slug, ...(values.parentId ? { parentId: values.parentId } : {}), description: values.description || null, sortOrder: values.sortOrder, status: 'ACTIVE' } });
    if (result.error) { setError(result.error.detail ?? 'Không lưu được danh mục.'); setBusy(false); return; }
    setBusy(false); setEditing(false); setSelected(null); reset(initial); await load();
  });

  async function toggle(item: CategoryItem) {
    const result = await api.PATCH('/api/v1/admin/catalog/categories/{id}', { params: { path: { id: item.id } }, body: { status: item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } });
    if (result.error) setError(result.error.detail ?? 'Không đổi được trạng thái danh mục.'); else await load();
  }

  if (editing) return <div className="mx-auto max-w-5xl">
    <button type="button" onClick={() => { setEditing(false); setSelected(null); setError(''); }} className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-vivid-cobalt focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt"><ArrowLeft aria-hidden="true" className="h-4 w-4" />Quay lại danh sách</button>
    <div className="border-b border-line pb-4"><h1 className="text-2xl font-semibold">{selected ? 'Sửa danh mục' : 'Tạo danh mục'}</h1></div>
    <form onSubmit={(event) => void submit(event)} className="mt-5 grid gap-4 md:grid-cols-2">
      <div><label htmlFor="category-name" className="mb-1.5 block text-sm font-medium">Tên danh mục *</label><input id="category-name" {...register('name', { onChange: (event) => { if (autoSlug) setValue('slug', slugify(event.target.value), { shouldDirty: true }); } })} className={inputClass} autoFocus />{errors.name && <FieldError>{errors.name.message}</FieldError>}</div>
      <div><label htmlFor="category-slug" className="mb-1.5 block text-sm font-medium">Slug *</label><input id="category-slug" {...register('slug', { onChange: () => setAutoSlug(false) })} className={`${inputClass} font-mono`} />{errors.slug && <FieldError>{errors.slug.message}</FieldError>}</div>
      <div><label htmlFor="category-parent" className="mb-1.5 block text-sm font-medium">Danh mục cha</label><select id="category-parent" {...register('parentId')} className={inputClass}><option value="">Không có</option>{treeItems.filter(({ item }) => item.status === 'ACTIVE' && !blockedParentIds.has(item.id)).map(({ item, depth }) => <option key={item.id} value={item.id}>{'　'.repeat(depth)}{item.name}</option>)}</select>{parentId && blockedParentIds.has(parentId) && <FieldError>Không thể chọn danh mục con làm cha.</FieldError>}</div>
      <div><label htmlFor="category-order" className="mb-1.5 block text-sm font-medium">Thứ tự</label><input id="category-order" type="number" {...register('sortOrder', { valueAsNumber: true })} className={`${inputClass} tabular-nums`} /></div>
      <div className="md:col-span-2"><label htmlFor="category-description" className="mb-1.5 block text-sm font-medium">Mô tả <span className="font-normal text-muted">(tùy chọn)</span></label><textarea id="category-description" rows={3} {...register('description')} className={`${inputClass} min-h-20 py-2`} /></div>
      {error && <p role="alert" className="border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm md:col-span-2">{error}</p>}
      <div className="sticky bottom-0 -mx-4 flex flex-col-reverse gap-2 border-t border-line bg-white/95 px-4 py-3 sm:-mx-6 sm:flex-row sm:justify-end sm:px-6 md:col-span-2 lg:-mx-8 lg:px-8"><button type="button" onClick={() => { setEditing(false); setSelected(null); }} className="min-h-11 border border-line px-4 text-sm font-semibold">Hủy</button><button disabled={busy} className="min-h-11 bg-vivid-cobalt px-5 text-sm font-semibold text-white active:opacity-90 disabled:opacity-50">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo danh mục'}</button></div>
    </form>
  </div>;

  return <div className="w-full">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-semibold">Danh mục</h1><p className="mt-1 text-sm text-muted">{items.length.toLocaleString('vi-VN')} danh mục</p></div><button type="button" onClick={beginCreate} className="inline-flex min-h-11 items-center justify-center gap-2 bg-vivid-cobalt px-4 text-sm font-semibold text-white"><Plus aria-hidden="true" className="h-4 w-4" />Tạo danh mục</button></div>
    <div className="mt-5 flex items-center gap-2 border-y border-line py-3"><div className="relative w-full max-w-xl"><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input aria-label="Tìm danh mục" type="search" placeholder="Tìm theo tên hoặc slug" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-9`} /></div></div>
    {error && <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm"><span>{error}</span><button type="button" onClick={() => void load()} className="min-h-9 font-semibold text-vivid-cobalt">Thử lại</button></div>}
    <div className="mt-4 space-y-3 lg:hidden">
      {loading ? <p role="status" className="py-10 text-center text-sm text-muted">Đang tải danh mục…</p> : visibleTree.map(({ item, depth }) => {
        const parent = item.parentId ? items.find((entry) => entry.id === item.parentId) : undefined;
        return <article key={item.id} className="border-b border-line py-4" style={{ marginInlineStart: Math.min(depth, 3) * 8 + 'px' }}>
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex items-start gap-2"><span aria-hidden="true" className="mt-0.5 text-muted">{depth ? '↳' : <ChevronDown className="h-4 w-4" />}</span><div className="min-w-0"><h2 className="break-words font-semibold">{item.name}</h2><span className="mt-1 block break-all font-mono text-xs text-muted">/{item.slug}</span></div></div></div><span className="inline-flex shrink-0 items-center gap-2 text-xs"><span aria-hidden="true" className={'h-2 w-2 ' + (item.status === 'ACTIVE' ? 'bg-success-strong' : 'bg-deep-ink/30')} />{item.status === 'ACTIVE' ? 'Hiển thị' : 'Ẩn'}</span></div>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-xs"><div><dt className="text-muted">Danh mục cha</dt><dd className="mt-0.5 break-words">{parent?.name ?? '—'}</dd></div><div><dt className="text-muted">Thứ tự</dt><dd className="mt-0.5 tabular-nums">{item.sortOrder}</dd></div></dl>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => beginEdit(item)} className="min-h-10 border border-line px-3 text-sm font-semibold text-vivid-cobalt">Sửa</button><button type="button" onClick={() => void toggle(item)} className="min-h-10 px-3 text-sm font-semibold">{item.status === 'ACTIVE' ? 'Ẩn' : 'Hiện'}</button></div>
        </article>;
      })}
      {!loading && visibleTree.length === 0 && <p className="py-10 text-center text-sm text-muted">Chưa có danh mục phù hợp.</p>}
    </div>
    <div className="mt-4 hidden overflow-x-auto border-y border-line lg:block"><table className="w-full min-w-[700px] text-left text-sm">
      <thead className="border-b border-line bg-ice-white/70"><tr>{['Danh mục', 'Danh mục cha', 'Thứ tự', 'Trạng thái', ''].map((label) => <th key={label} scope="col" className="px-3 py-3 text-xs font-semibold text-muted">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-line">{loading ? <tr><td colSpan={5} className="px-3 py-10 text-center text-sm text-muted">Đang tải danh mục…</td></tr> : visibleTree.map(({ item, depth }) => {
        const parent = item.parentId ? items.find((entry) => entry.id === item.parentId) : undefined;
        return <tr key={item.id} className="hover:bg-ice-white/50"><th scope="row" className="px-3 py-3 text-left"><div className="flex min-w-0 items-start gap-2" style={{ paddingInlineStart: Math.min(depth, 8) * 16 + 'px' }}><span aria-hidden="true" className="mt-0.5 text-muted">{depth ? '↳' : <ChevronDown className="h-4 w-4" />}</span><div className="min-w-0"><button type="button" onClick={() => beginEdit(item)} className="max-w-full break-words text-left font-semibold hover:text-vivid-cobalt">{item.name}</button><span className="mt-1 block font-mono text-xs text-muted">/{item.slug}</span></div></div></th><td className="px-3 py-3 text-sm">{parent?.name ?? '—'}</td><td className="px-3 py-3 tabular-nums">{item.sortOrder}</td><td className="px-3 py-3"><span className="inline-flex items-center gap-2 text-xs"><span aria-hidden="true" className={'h-2 w-2 ' + (item.status === 'ACTIVE' ? 'bg-success-strong' : 'bg-deep-ink/30')} />{item.status === 'ACTIVE' ? 'Hiển thị' : 'Ẩn'}</span></td><td className="px-3 py-3"><div className="flex items-center gap-3"><button type="button" onClick={() => beginEdit(item)} className="inline-flex min-h-9 items-center gap-1 px-2 text-xs font-semibold text-vivid-cobalt hover:underline"><ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />Sửa</button><button type="button" onClick={() => void toggle(item)} className="min-h-9 px-2 text-xs font-semibold hover:underline">{item.status === 'ACTIVE' ? 'Ẩn' : 'Hiện'}</button></div></td></tr>;
      })}</tbody>
    </table>{!loading && visibleTree.length === 0 && <p className="px-4 py-12 text-center text-sm text-muted">Chưa có danh mục phù hợp.</p>}</div>
  </div>;
}

function FieldError({ children }: { children?: React.ReactNode }) { return <p role="alert" className="mt-1 text-xs text-danger">{children}</p>; }
