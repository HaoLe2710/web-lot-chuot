'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { AdminProductDetail, CategoryItem, InventoryItem, MetadataItem, ProductInput, ProductTypeItem, VariantInput } from '@pod/global';
import { slugify } from '@pod/global';
import { api } from '@/lib/api';
import { ProductMediaManager } from '@/components/product-media-manager';
import { VariantInventorySelector } from '@/components/variant-inventory-selector';

const formSchema = z.object({
  productTypeId: z.string().min(1, 'Chọn loại sản phẩm.'),
  name: z.string().trim().min(1, 'Nhập tên sản phẩm.').max(240),
  slug: z.string().min(1, 'Nhập slug.').regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch ngang.'),
  description: z.string().max(10000),
});
type FormValues = z.infer<typeof formSchema>;
type OptionDraft = { code: string; label: string; valuesText: string; required: boolean };
type VariantDraft = { id?: string; sku: string; price: string; optionValues: Record<string, string>; inventoryItemId: string | null; isDefault: boolean; status: 'ACTIVE' | 'INACTIVE'; printNotes: string };
type MetadataValue = string | number | boolean | string[];
type MetadataValues = Record<string, MetadataValue>;

const defaultForm: FormValues = { productTypeId: '', name: '', slug: '', description: '' };
const emptyVariant = (isDefault: boolean): VariantDraft => ({ sku: '', price: '', optionValues: {}, inventoryItemId: null, isDefault, status: 'ACTIVE', printNotes: '' });
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function optionValuesOf(option: OptionDraft): string[] {
  return [...new Set(option.valuesText.split('\n').map((value) => value.trim()).filter(Boolean))];
}

export function ProductEditor({ productId }: Readonly<{ productId?: string }>) {
  const router = useRouter();
  const [types, setTypes] = useState<ProductTypeItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [metadataDefinitions, setMetadataDefinitions] = useState<MetadataItem[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryOptionsError, setInventoryOptionsError] = useState('');
  const [detail, setDetail] = useState<AdminProductDetail | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [primaryCategoryId, setPrimaryCategoryId] = useState('');
  const [metadataValues, setMetadataValues] = useState<MetadataValues>({});
  const [options, setOptions] = useState<OptionDraft[]>([]);
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [checklist, setChecklist] = useState<{ publishable: boolean; violations: string[] } | null>(null);
  const [dirtyExtra, setDirtyExtra] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<string[]>([]);
  const [confirmAction, setConfirmAction] = useState<'publish' | 'unpublish' | 'archive' | null>(null);
  const [autoSlug, setAutoSlug] = useState(!productId);
  const { register, handleSubmit, reset, setValue, watch, formState: { errors, isDirty } } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: defaultForm });
  const productTypeId = watch('productTypeId');
  const savedStatus = detail?.product.status ?? 'DRAFT';
  const hasUnsavedChanges = isDirty || dirtyExtra;

  const loadCatalogOptions = useCallback(async () => {
    const [typeResult, categoryResult, metadataResult, inventoryResult] = await Promise.all([
      api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page: 1, pageSize: 100, includeInactive: true } } }),
      api.GET('/api/v1/admin/catalog/categories', { params: { query: { page: 1, pageSize: 100, includeInactive: true } } }),
      api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page: 1, pageSize: 100, includeInactive: true } } }),
      api.GET('/api/v1/admin/inventory/items', { params: { query: { page: 1, pageSize: 100, status: 'ACTIVE', sort: 'code' } } }).catch(() => null),
    ]);
    if (typeResult.error || categoryResult.error || metadataResult.error) {
      setError(typeResult.error?.detail ?? categoryResult.error?.detail ?? metadataResult.error?.detail ?? 'Không tải được cấu hình catalog.');
      return false;
    }
    setTypes(typeResult.data.data);
    setCategories(categoryResult.data.data);
    setMetadataDefinitions(metadataResult.data.data);
    if (!inventoryResult || inventoryResult.error) {
      setInventoryOptionsError('Không có quyền hoặc chưa tải được danh sách vật tư; mapping hiện tại được giữ nguyên.');
    } else {
      setInventoryItems(inventoryResult.data.data);
      setInventoryOptionsError('');
    }
    return true;
  }, []);

  const loadProduct = useCallback(async () => {
    if (!productId) return true;
    const result = await api.GET('/api/v1/admin/catalog/products/{id}', { params: { path: { id: productId } } });
    if (result.error) { setError(result.error.detail ?? 'Không tải được sản phẩm.'); return false; }
    const value = result.data.data;
    setDetail(value);
    reset({ productTypeId: value.product.productTypeId, name: value.product.name, slug: value.product.slug, description: value.product.description ?? '' });
    setSelectedCategories(value.categories.map((category) => category.id));
    setPrimaryCategoryId(value.categories.find((category) => category.isPrimary)?.id ?? '');
    setMetadataValues(value.product.metadata);
    setOptions(value.product.optionConfig.options.map((option) => ({ code: option.code, label: option.label, valuesText: option.values.join('\n'), required: option.required ?? false })));
    setVariants(value.variants.map((variant) => ({ id: variant.id, sku: variant.sku, price: variant.price, optionValues: variant.optionValues, inventoryItemId: variant.inventoryItemId, isDefault: variant.isDefault, status: variant.status, printNotes: variant.printConfig?.notes ?? '' })));
    const checklistResult = await api.GET('/api/v1/admin/catalog/products/{id}/publish-checklist', { params: { path: { id: productId } } });
    if (checklistResult.data) setChecklist(checklistResult.data.data);
    return true;
  }, [productId, reset]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const catalogLoaded = await loadCatalogOptions();
    if (catalogLoaded && productId) await loadProduct();
    setLoading(false);
  }, [loadCatalogOptions, loadProduct, productId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  const activeType = useMemo(() => types.find((item) => item.id === productTypeId) ?? null, [types, productTypeId]);
  const metadataFields = useMemo(() => activeType ? activeType.defaultMetadata.fields.map((code) => metadataDefinitions.find((field) => field.code === code)).filter((field): field is MetadataItem => Boolean(field)) : [], [activeType, metadataDefinitions]);
  const missingMetadataCodes = activeType?.defaultMetadata.fields.filter((code) => !metadataDefinitions.some((field) => field.code === code)) ?? [];

  function setVariantField(index: number, patch: Partial<VariantDraft>) {
    if (patch.status === 'INACTIVE' && variants[index]?.isDefault) {
      setIssues(['Chọn một biến thể mặc định đang hoạt động trước khi tạm dừng biến thể hiện tại.']);
      return;
    }
    setVariants((current) => current.map((variant, row) => row === index ? { ...variant, ...patch } : row !== index && patch.isDefault ? { ...variant, isDefault: false } : variant));
    setDirtyExtra(true);
  }

  function setOptionField(index: number, patch: Partial<OptionDraft>) {
    setOptions((current) => current.map((option, row) => row === index ? { ...option, ...patch } : option));
    setDirtyExtra(true);
  }

  function toggleCategory(categoryId: string, checked: boolean) {
    setSelectedCategories((current) => {
      const next = checked ? [...current, categoryId] : current.filter((id) => id !== categoryId);
      if (!checked && primaryCategoryId === categoryId) setPrimaryCategoryId(next[0] ?? '');
      if (checked && !primaryCategoryId) setPrimaryCategoryId(categoryId);
      return next;
    });
    setDirtyExtra(true);
  }

  function metadataPayload(): Record<string, string | number | boolean | string[]> | null {
    const result: Record<string, string | number | boolean | string[]> = {};
    for (const definition of metadataFields) {
      const raw = metadataValues[definition.code];
      const config = definition.config;
      if (definition.dataType === 'boolean') {
        result[definition.code] = raw === true;
        continue;
      }
      if (definition.dataType === 'multi_select') {
        const values = Array.isArray(raw) ? raw : [];
        if (config.required && values.length === 0) { setIssues((current) => [...current, `${definition.name} là trường bắt buộc.`]); return null; }
        if (values.some((value) => !config.options?.some((option) => option.value === value))) { setIssues((current) => [...current, `${definition.name} chứa lựa chọn không hợp lệ.`]); return null; }
        if (values.length) result[definition.code] = values;
        continue;
      }
      if (typeof raw !== 'string' || raw.trim() === '') {
        if (config.required) { setIssues((current) => [...current, `${definition.name} là trường bắt buộc.`]); return null; }
        continue;
      }
      if (definition.dataType === 'number') {
        const numeric = Number(raw);
        if (!Number.isFinite(numeric)) { setIssues((current) => [...current, `${definition.name} phải là số hợp lệ.`]); return null; }
        if (config.min !== undefined && numeric < config.min || config.max !== undefined && numeric > config.max) { setIssues((current) => [...current, `${definition.name} nằm ngoài giới hạn cho phép.`]); return null; }
        result[definition.code] = numeric;
      } else {
        if (definition.dataType === 'select' && !config.options?.some((option) => option.value === raw)) { setIssues((current) => [...current, `Chọn giá trị hợp lệ cho ${definition.name}.`]); return null; }
        if (definition.dataType === 'text' && config.minLength !== undefined && raw.length < config.minLength) { setIssues((current) => [...current, `${definition.name} cần ít nhất ${config.minLength} ký tự.`]); return null; }
        if (definition.dataType === 'text' && config.maxLength !== undefined && raw.length > config.maxLength) { setIssues((current) => [...current, `${definition.name} không được vượt ${config.maxLength} ký tự.`]); return null; }
        result[definition.code] = raw.trim();
      }
    }
    return result;
  }

  function variantPayload(variant: VariantDraft): VariantInput | null {
    if (!variant.sku.trim()) { setIssues((current) => [...current, 'Mỗi biến thể cần có SKU.']); return null; }
    if (!/^(0|[1-9]\d{0,15})(?:\.0{1,2})?$/.test(variant.price)) { setIssues((current) => [...current, `Giá của ${variant.sku || 'biến thể'} phải là số VND nguyên không âm.`]); return null; }
    const optionValues = Object.fromEntries(options.map((option) => [option.code, variant.optionValues[option.code] ?? '']).filter((entry) => entry[1] !== ''));
    const printConfig = variant.printNotes.trim() ? { schemaVersion: 1 as const, notes: variant.printNotes.trim() } : null;
    return { sku: variant.sku.trim(), price: variant.price, currency: 'VND', optionValues, inventoryItemId: variant.inventoryItemId, isDefault: variant.isDefault, status: variant.status, printConfig };
  }

  async function save(values: FormValues) {
    setIssues([]); setError('');
    const metadata = metadataPayload();
    if (!metadata) return;
    const payloads = variants.map(variantPayload);
    if (payloads.some((variant) => variant === null)) return;
    const optionConfig = { schemaVersion: 1 as const, options: options.map((option) => ({ code: option.code.trim(), label: option.label.trim(), values: optionValuesOf(option), required: option.required })) };
    if (optionConfig.options.some((option) => !/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(option.code) || !option.label || option.values.length === 0)) {
      setIssues(['Mỗi tùy chọn cần mã hợp lệ, nhãn và ít nhất một giá trị.']); return;
    }
    if (new Set(optionConfig.options.map((option) => option.code)).size !== optionConfig.options.length) { setIssues(['Mã tùy chọn phải duy nhất.']); return; }
    if (primaryCategoryId && !selectedCategories.includes(primaryCategoryId)) { setIssues(['Danh mục chính phải nằm trong danh sách danh mục đã chọn.']); return; }
    setBusy(true);
    const assignments = selectedCategories.map((categoryId) => ({ categoryId, isPrimary: categoryId === primaryCategoryId }));
    if (!productId) {
      const createBody: ProductInput = {
        productTypeId: values.productTypeId, name: values.name.trim(), slug: values.slug,
        description: values.description.trim() || null, metadata, optionConfig, categories: assignments,
        variants: payloads.filter((value): value is VariantInput => value !== null),
      };
      const result = await api.POST('/api/v1/admin/catalog/products', { body: createBody });
      if (result.error) { setError(result.error.detail ?? 'Không thể tạo sản phẩm.'); setIssues(result.error.violations ?? []); setBusy(false); return; }
      const id = result.data.data.product.id;
      setDirtyExtra(false); router.replace(`/products/${id}/edit`); router.refresh(); return;
    }

    const productBody = { productTypeId: values.productTypeId, name: values.name.trim(), slug: values.slug, description: values.description.trim() || null, metadata, optionConfig };
    const productResult = await api.PATCH('/api/v1/admin/catalog/products/{id}', { params: { path: { id: productId } }, body: productBody });
    if (productResult.error) { setError(productResult.error.detail ?? 'Không cập nhật được sản phẩm.'); setIssues(productResult.error.violations ?? []); setBusy(false); return; }
    const categoryResult = await api.PUT('/api/v1/admin/catalog/products/{id}/categories', { params: { path: { id: productId } }, body: { assignments } });
    if (categoryResult.error) { setError(categoryResult.error.detail ?? 'Không cập nhật được danh mục sản phẩm.'); setBusy(false); return; }

    const persistedVariants: Array<{ id: string; isDefault: boolean; status: VariantDraft['status'] }> = [];
    for (let index = 0; index < variants.length; index += 1) {
      const draft = variants[index]; const payload = payloads[index];
      if (!draft || !payload) continue;
      if (draft.id) {
        const patchBody = { sku: payload.sku, optionValues: payload.optionValues, price: payload.price, inventoryItemId: draft.inventoryItemId, printConfig: payload.printConfig ?? null };
        const result = await api.PATCH('/api/v1/admin/catalog/products/{id}/variants/{variantId}', { params: { path: { id: productId, variantId: draft.id } }, body: patchBody });
        if (result.error) { setError(result.error.detail ?? `Không cập nhật được biến thể ${draft.sku}.`); setIssues(result.error.violations ?? []); setBusy(false); return; }
        persistedVariants.push({ id: draft.id, isDefault: draft.isDefault, status: draft.status });
      } else {
        const result = await api.POST('/api/v1/admin/catalog/products/{id}/variants', { params: { path: { id: productId } }, body: { ...payload, isDefault: false } });
        if (result.error) { setError(result.error.detail ?? `Không tạo được biến thể ${draft.sku}.`); setIssues(result.error.violations ?? []); setBusy(false); return; }
        persistedVariants.push({ id: result.data.data.id, isDefault: draft.isDefault, status: draft.status });
      }
    }
    const defaultVariant = persistedVariants.find((variant) => variant.isDefault);
    if (defaultVariant && !detail?.variants.find((variant) => variant.id === defaultVariant.id)?.isDefault) {
      const result = await api.POST('/api/v1/admin/catalog/products/{id}/variants/{variantId}/set-default', { params: { path: { id: productId, variantId: defaultVariant.id } } });
      if (result.error) { setError(result.error.detail ?? 'Không đổi được biến thể mặc định.'); setIssues(result.error.violations ?? []); setBusy(false); return; }
    }
    for (const variant of persistedVariants) {
      const current = detail?.variants.find((item) => item.id === variant.id);
      if (current && current.status !== variant.status) {
        const result = await api.PATCH('/api/v1/admin/catalog/products/{id}/variants/{variantId}', { params: { path: { id: productId, variantId: variant.id } }, body: { status: variant.status } });
        if (result.error) { setError(result.error.detail ?? 'Không cập nhật được trạng thái biến thể.'); setIssues(result.error.violations ?? []); setBusy(false); return; }
      }
    }
    setBusy(false); setDirtyExtra(false); reset(values); await loadProduct();
  }

  async function changeStatus(action: 'publish' | 'unpublish' | 'archive') {
    if (!productId) return;
    setBusy(true); setError(''); setIssues([]);
    const result = action === 'publish'
      ? await api.POST('/api/v1/admin/catalog/products/{id}/publish', { params: { path: { id: productId } } })
      : action === 'unpublish'
        ? await api.POST('/api/v1/admin/catalog/products/{id}/unpublish', { params: { path: { id: productId } } })
        : await api.POST('/api/v1/admin/catalog/products/{id}/archive', { params: { path: { id: productId } } });
    if (result.error) { setError(result.error.detail ?? 'Không thể đổi trạng thái sản phẩm.'); setIssues(result.error.violations ?? []); setBusy(false); return; }
    setConfirmAction(null);
    setDetail(result.data.data);
    const checklistResult = await api.GET('/api/v1/admin/catalog/products/{id}/publish-checklist', { params: { path: { id: productId } } });
    if (checklistResult.data) setChecklist(checklistResult.data.data);
    setBusy(false); window.dispatchEvent(new Event('catalog-refresh'));
  }

  if (loading) return <div role="status" className="mx-auto max-w-4xl animate-pulse rounded-3xl border border-line bg-white p-8 text-sm text-muted">Đang tải biểu mẫu catalog…</div>;
  if (error && productId && !detail) return <section className="mx-auto max-w-3xl rounded-2xl border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được sản phẩm</h1><p role="alert" className="mt-2 text-sm text-[#9A3412]">{error}</p><a href="/products" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Về danh sách sản phẩm</a></section>;

  const beforeSubmit = handleSubmit((values) => void save(values));
  return <div className="mx-auto max-w-5xl">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><a href="/products" className="text-xs font-semibold text-vivid-cobalt hover:underline">← Danh sách sản phẩm</a><p className="mt-4 text-xs font-bold uppercase tracking-[.16em] text-vivid-cobalt">Product catalog</p><h1 className="mt-1 text-3xl font-semibold tracking-[-.04em]">{productId ? detail?.product.name ?? 'Chỉnh sửa sản phẩm' : 'Tạo sản phẩm'}</h1><p className="mt-2 text-sm text-deep-ink/75">Sản phẩm được lưu thành bản nháp. Thông số in thật không được tự điền.</p></div><div className="flex flex-wrap items-center gap-2">{productId && <span className="rounded-full bg-[#FFF4D6] px-3 py-1.5 text-xs font-semibold text-[#7A5700]">{savedStatus === 'ACTIVE' ? 'Đang bán' : savedStatus === 'ARCHIVED' ? 'Đã lưu trữ' : 'Bản nháp'}</span>}<button disabled={busy} onClick={() => void beforeSubmit()} className="min-h-11 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : 'Lưu bản nháp'}</button></div></div>
    {(error || issues.length > 0) && <div role="alert" className="mt-5 rounded-2xl border border-[#F0C4B7] bg-[#FFF4F0] p-4"><p className="text-sm font-semibold text-[#8F3220]">{error || 'Cần xử lý một số mục trước khi tiếp tục.'}</p>{issues.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#8F3220]">{issues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul>}</div>}
    <form onSubmit={(event) => void beforeSubmit(event)} className="mt-6 space-y-5">
      {productId && detail && <ProductMediaManager productId={productId} variants={detail.variants.map((variant) => ({ id: variant.id, sku: variant.sku }))} />}
      {!productId && <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Ảnh cửa hàng" title="Thư viện ảnh sản phẩm" help="Lưu sản phẩm thành bản nháp trước khi tải ảnh lên." /><p className="mt-4 rounded-xl bg-ice-white p-4 text-sm text-muted">Ảnh gallery không được dùng tự động làm artwork sản xuất.</p></section>}
      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Thông tin chung" title="Nhận diện sản phẩm" help="Tên và slug được công khai sau khi xuất bản." /><div className="mt-5 grid gap-4 md:grid-cols-2"><div><label htmlFor="product-name" className="mb-1.5 block text-sm font-medium">Tên sản phẩm</label><input id="product-name" {...register('name', { onChange: (event) => { if (autoSlug) setValue('slug', slugify(event.target.value), { shouldDirty: true }); } })} className={inputClass} />{errors.name && <FieldError>{errors.name.message}</FieldError>}</div><div><label htmlFor="product-slug" className="mb-1.5 block text-sm font-medium">Slug</label><input id="product-slug" {...register('slug', { onChange: () => setAutoSlug(false) })} className={inputClass} />{errors.slug && <FieldError>{errors.slug.message}</FieldError>}<p className="mt-1 text-[11px] text-muted">URL: /products/{watch('slug') || 'ten-san-pham'}</p></div><div><label htmlFor="product-type" className="mb-1.5 block text-sm font-medium">Loại sản phẩm</label><select id="product-type" {...register('productTypeId', { onChange: () => { setMetadataValues({}); setDirtyExtra(true); } })} className={inputClass}><option value="">Chọn loại sản phẩm</option>{types.map((item) => <option key={item.id} value={item.id} disabled={!item.isActive}>{item.name}{!item.isActive ? ' · tạm dừng' : ''}</option>)}</select>{errors.productTypeId && <FieldError>{errors.productTypeId.message}</FieldError>}</div><div><label htmlFor="product-description" className="mb-1.5 block text-sm font-medium">Mô tả</label><textarea id="product-description" rows={3} {...register('description')} className="w-full rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-vivid-cobalt" /></div></div></section>

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Phân loại" title="Danh mục cửa hàng" help="Chọn một danh mục chính và tùy chọn thêm danh mục liên quan." /><div className="mt-4 grid gap-3 sm:grid-cols-2">{categories.filter((category) => category.status === 'ACTIVE').map((category) => <label key={category.id} className="flex min-h-12 items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm"><input type="checkbox" checked={selectedCategories.includes(category.id)} onChange={(event) => toggleCategory(category.id, event.target.checked)} className="h-4 w-4 accent-[#2359DE]" /><span className="min-w-0 flex-1 truncate">{category.name}</span><input aria-label={`Đặt ${category.name} làm danh mục chính`} type="radio" name="primaryCategory" checked={primaryCategoryId === category.id} disabled={!selectedCategories.includes(category.id)} onChange={() => { setPrimaryCategoryId(category.id); setDirtyExtra(true); }} className="h-4 w-4 accent-[#2359DE]" /></label>)}</div>{categories.length === 0 && <p className="mt-4 text-sm text-muted">Chưa có danh mục active. Có thể lưu sản phẩm và thêm danh mục sau.</p>}</section>

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Thông tin động" title="Thuộc tính sản phẩm" help="Các trường được lấy từ cấu hình metadata của loại sản phẩm đã chọn." />{missingMetadataCodes.length > 0 && <p className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#7A5700]">Không tìm thấy định nghĩa cho: {missingMetadataCodes.join(', ')}. Khôi phục metadata definition trước khi lưu.</p>}{!productTypeId ? <p className="mt-4 text-sm text-muted">Chọn loại sản phẩm để xem các thuộc tính.</p> : metadataFields.length === 0 ? <p className="mt-4 text-sm text-muted">Loại sản phẩm này chưa khai báo thuộc tính bắt buộc.</p> : <div className="mt-5 grid gap-4 md:grid-cols-2">{metadataFields.map((definition) => <MetadataField key={definition.id} definition={definition} value={metadataValues[definition.code]} onChange={(value) => { setMetadataValues((current) => ({ ...current, [definition.code]: value })); setDirtyExtra(true); }} />)}</div>}</section>

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><SectionTitle eyebrow="Tùy chọn" title="Cấu hình lựa chọn" help="Các mã biến thể được tạo ở backend từ tổ hợp lựa chọn chuẩn hóa." /><button type="button" onClick={() => { const code = `option_${options.length + 1}`; setOptions((current) => [...current, { code, label: '', valuesText: '', required: false }]); setDirtyExtra(true); }} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-ice-white">+ Thêm lựa chọn</button></div><div className="mt-4 space-y-3">{options.map((option, index) => <div key={`${option.code}-${index}`} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[.8fr_1fr_1.2fr_auto]"><div><label className="mb-1 block text-[11px] font-semibold" htmlFor={`option-code-${index}`}>Mã option</label><input id={`option-code-${index}`} aria-label={`Mã lựa chọn ${index + 1}`} value={option.code} onChange={(event) => setOptionField(index, { code: event.target.value })} className="min-h-10 w-full rounded-lg border border-line px-2 font-mono text-xs" /></div><div><label className="mb-1 block text-[11px] font-semibold" htmlFor={`option-label-${index}`}>Tên lựa chọn</label><input id={`option-label-${index}`} aria-label={`Tên lựa chọn ${index + 1}`} value={option.label} onChange={(event) => setOptionField(index, { label: event.target.value })} placeholder="Kích thước" className="min-h-10 w-full rounded-lg border border-line px-2 text-sm" /></div><div><label className="mb-1 block text-[11px] font-semibold" htmlFor={`option-values-${index}`}>Giá trị (mỗi dòng một giá trị)</label><textarea id={`option-values-${index}`} aria-label={`Giá trị lựa chọn ${index + 1}`} rows={2} value={option.valuesText} onChange={(event) => setOptionField(index, { valuesText: event.target.value })} placeholder={'300 × 250 mm\n800 × 300 mm'} className="w-full rounded-lg border border-line px-2 py-2 text-sm" /></div><div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={option.required} onChange={(event) => setOptionField(index, { required: event.target.checked })} className="accent-[#2359DE]" />Bắt buộc</label><button type="button" onClick={() => { setOptions((current) => current.filter((_, row) => row !== index)); setDirtyExtra(true); }} className="text-xs font-semibold text-[#A23D2A]">Gỡ</button></div>{optionValuesOf(option).length > 0 && <p className="text-[11px] text-muted sm:col-span-4">{optionValuesOf(option).length} giá trị · {option.required ? 'bắt buộc' : 'tùy chọn'}</p>}</div>)}{options.length === 0 && <p className="rounded-xl bg-ice-white p-4 text-sm text-muted">Sản phẩm không có tùy chọn sẽ dùng một biến thể mặc định.</p>}</div></section>

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><SectionTitle eyebrow="SKU và giá" title="Biến thể sản phẩm" help="Giá VND được nhập dưới dạng số nguyên chính xác. Không có dữ liệu tồn kho giả." /><button type="button" onClick={() => { setVariants((current) => [...current, emptyVariant(current.length === 0)]); setDirtyExtra(true); }} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-ice-white">+ Thêm biến thể</button></div>{inventoryOptionsError && <p role="status" className="mt-3 rounded-xl bg-[#FFF4D6] p-3 text-xs text-[#7A5700]">{inventoryOptionsError}</p>}<div className="mt-4 space-y-3">{variants.map((variant, index) => <div key={variant.id ?? `new-${index}`} className="rounded-2xl border border-line p-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]"><div><label className="mb-1 block text-[11px] font-semibold">SKU</label><input aria-label={`SKU biến thể ${index + 1}`} value={variant.sku} onChange={(event) => setVariantField(index, { sku: event.target.value })} className="min-h-10 w-full rounded-lg border border-line px-3 text-sm" /></div><div><label className="mb-1 block text-[11px] font-semibold">Giá VND</label><input aria-label={`Giá VND biến thể ${index + 1}`} inputMode="decimal" value={variant.price} onChange={(event) => setVariantField(index, { price: event.target.value })} placeholder="199000" className="min-h-10 w-full rounded-lg border border-line px-3 text-sm tabular-nums" /></div><div><label className="mb-1 block text-[11px] font-semibold">Trạng thái</label><select aria-label={`Trạng thái biến thể ${index + 1}`} value={variant.status} onChange={(event) => setVariantField(index, { status: event.target.value as VariantDraft['status'] })} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="ACTIVE">Đang hoạt động</option><option value="INACTIVE">Tạm dừng</option></select></div><div className="flex items-center gap-2 lg:pt-5"><label className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold"><input type="radio" name="defaultVariant" checked={variant.isDefault} disabled={variant.status !== 'ACTIVE'} onChange={() => { setVariants((current) => current.map((item, row) => ({ ...item, isDefault: row === index }))); setDirtyExtra(true); }} className="h-4 w-4 accent-[#2359DE]" />Mặc định</label>{!variant.id && <button type="button" onClick={() => { setVariants((current) => current.filter((_, row) => row !== index)); setDirtyExtra(true); }} className="text-xs font-semibold text-[#A23D2A]">Gỡ</button>}</div></div>
        <div className="mt-3"><VariantInventorySelector value={variant.inventoryItemId} items={inventoryItems} disabled={Boolean(inventoryOptionsError)} label={`Vật tư liên kết biến thể ${index + 1}`} onChange={(inventoryItemId) => setVariantField(index, { inventoryItemId })} /></div>
        {options.length > 0 && <div className="mt-3 grid gap-3 sm:grid-cols-2">{options.map((option) => <div key={option.code}><label className="mb-1 block text-[11px] font-semibold">{option.label || option.code}</label><select aria-label={`${option.label || option.code} biến thể ${index + 1}`} value={variant.optionValues[option.code] ?? ''} onChange={(event) => setVariantField(index, { optionValues: { ...variant.optionValues, [option.code]: event.target.value } })} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"><option value="">{option.required ? 'Chọn giá trị' : 'Không chọn'}</option>{optionValuesOf(option).map((value) => <option key={value} value={value}>{value}</option>)}</select></div>)}</div>}
        <div className="mt-3"><label className="mb-1 block text-[11px] font-semibold">Ghi chú cấu hình in (tùy chọn)</label><input aria-label={`Ghi chú in biến thể ${index + 1}`} value={variant.printNotes} onChange={(event) => setVariantField(index, { printNotes: event.target.value })} placeholder="Ghi chú nội bộ, không phải thông số sản xuất" className="min-h-10 w-full rounded-lg border border-line px-3 text-sm" /><p className="mt-1 text-[10px] text-muted">Không nhập DPI, bleed hoặc kích thước in chưa được nhà sản xuất xác nhận.</p></div></div>)}{variants.length === 0 && <div className="rounded-xl bg-ice-white p-4 text-sm text-muted">Có thể lưu bản nháp chưa có biến thể; sản phẩm chỉ xuất bản khi có biến thể hoạt động mặc định hợp lệ.</div>}</div></section>

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Xuất bản" title="Kiểm tra điều kiện công khai" help="Backend xác nhận lần cuối khi xuất bản." />{productId ? <div className="mt-4 rounded-xl border border-line bg-[#F8FAFF] p-4">{checklist ? checklist.publishable ? <p className="text-sm font-semibold text-[#17643A]">Sản phẩm đáp ứng điều kiện xuất bản.</p> : <><p className="text-sm font-semibold text-[#7A5700]">Còn {checklist.violations.length} mục cần hoàn tất.</p><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#715616]">{checklist.violations.map((issue) => <li key={issue}>{issue}</li>)}</ul></> : <p className="text-sm text-muted">Đang kiểm tra…</p>}</div> : <p className="mt-4 text-sm text-muted">Lưu bản nháp trước để xem checklist từ backend.</p>}
        {productId && savedStatus !== 'ARCHIVED' && <div className="mt-4 flex flex-wrap gap-2">{savedStatus === 'DRAFT' && <button type="button" disabled={busy || hasUnsavedChanges || !checklist?.publishable} onClick={() => setConfirmAction('publish')} className="min-h-10 rounded-xl bg-[#1F7A49] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{hasUnsavedChanges ? 'Lưu trước khi xuất bản' : 'Xuất bản'}</button>}{savedStatus === 'ACTIVE' && <button type="button" disabled={busy || hasUnsavedChanges} onClick={() => setConfirmAction('unpublish')} className="min-h-10 rounded-xl border border-[#D8B353] px-4 text-sm font-semibold text-[#7A5700] disabled:opacity-50">Gỡ khỏi cửa hàng</button>}<button type="button" disabled={busy || hasUnsavedChanges} onClick={() => setConfirmAction('archive')} className="min-h-10 rounded-xl border border-[#F0C4B7] px-4 text-sm font-semibold text-[#A23D2A] disabled:opacity-50">Lưu trữ</button><AlertDialog.Root open={confirmAction !== null} onOpenChange={(open) => { if (!open) setConfirmAction(null); }}><AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-40 bg-deep-ink/35" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-white p-6 shadow-xl"><AlertDialog.Title className="text-lg font-semibold">{confirmAction === 'publish' ? 'Xuất bản sản phẩm?' : confirmAction === 'unpublish' ? 'Gỡ sản phẩm khỏi cửa hàng?' : 'Lưu trữ sản phẩm?'}</AlertDialog.Title><AlertDialog.Description className="mt-2 text-sm leading-6 text-muted">{confirmAction === 'publish' ? 'Sản phẩm sẽ xuất hiện trong catalog công khai.' : confirmAction === 'unpublish' ? 'Sản phẩm sẽ chuyển về bản nháp và bị ẩn khỏi catalog công khai.' : 'Sản phẩm sẽ bị ẩn khỏi catalog công khai và được giữ trong quản trị.'}</AlertDialog.Description><div className="mt-5 flex justify-end gap-2"><AlertDialog.Cancel asChild><button className="min-h-10 rounded-xl border border-line px-3 text-sm font-medium">Hủy</button></AlertDialog.Cancel><AlertDialog.Action asChild><button onClick={(event) => { event.preventDefault(); if (confirmAction) void changeStatus(confirmAction); }} className="min-h-10 rounded-xl bg-vivid-cobalt px-3 text-sm font-semibold text-white">{confirmAction === 'publish' ? 'Xuất bản' : confirmAction === 'unpublish' ? 'Gỡ bán' : 'Lưu trữ'}</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root></div>}
      </section>
      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end border-t border-line bg-ice-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl"><button type="button" disabled={busy} onClick={() => void beforeSubmit()} className="min-h-11 rounded-xl bg-vivid-cobalt px-5 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button></div>
    </form>
  </div>;
}

function SectionTitle({ eyebrow, title, help }: { eyebrow: string; title: string; help: string }) {
  return <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-vivid-cobalt">{eyebrow}</p><h2 className="mt-1 text-lg font-semibold">{title}</h2><p className="mt-1 text-xs leading-5 text-muted">{help}</p></div>;
}

function FieldError({ children }: { children?: React.ReactNode }) {
  return <p className="mt-1 text-xs text-[#B42318]">{children}</p>;
}

function MetadataField({ definition, value, onChange }: { definition: MetadataItem; value: MetadataValue | undefined; onChange: (value: MetadataValue) => void }) {
  const config = definition.config;
  const label = `${definition.name}${config.required ? ' *' : ''}${config.unit ? ` (${config.unit})` : ''}`;
  const id = `metadata-${definition.code}`;
  if (definition.dataType === 'boolean') return <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm"><input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#2359DE]" />{label}</label>;
  if (definition.dataType === 'select') return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><select id={id} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)} className={inputClass}><option value="">Chọn…</option>{(config.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>;
  if (definition.dataType === 'multi_select') {
    const selected = Array.isArray(value) ? value : [];
    return <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 text-sm font-medium">{label}</legend><div className="space-y-2">{(config.options ?? []).map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(option.value)} onChange={(event) => onChange(event.target.checked ? [...selected, option.value] : selected.filter((item) => item !== option.value))} className="h-4 w-4 accent-[#2359DE]" />{option.label}</label>)}</div></fieldset>;
  }
  return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><input id={id} type={definition.dataType === 'number' ? 'number' : 'text'} step={definition.dataType === 'number' ? config.step ?? 'any' : undefined} min={definition.dataType === 'number' ? config.min : undefined} max={definition.dataType === 'number' ? config.max : undefined} minLength={definition.dataType === 'text' ? config.minLength : undefined} maxLength={definition.dataType === 'text' ? config.maxLength : undefined} value={typeof value === 'string' || typeof value === 'number' ? value : ''} onChange={(event) => onChange(event.target.value)} className={inputClass} /></div>;
}
