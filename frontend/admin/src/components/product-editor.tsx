'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { AdminProductDetail, CategoryItem, InventoryItem, MetadataItem, ProductAggregateSave, ProductInput, ProductTypeItem, VariantInput } from '@pod/global';
import { slugify } from '@pod/global';
import { api } from '@/lib/api';
import { ProductMediaManager } from '@/components/product-media-manager';
import { VariantInventorySelector } from '@/components/variant-inventory-selector';

const formSchema = z.object({
  productTypeId: z.string().min(1, 'Chọn Product Type.'),
  name: z.string().trim().min(1, 'Nhập tên sản phẩm.').max(240),
  slug: z.string().min(1, 'Nhập slug.').regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch ngang.'),
  description: z.string().max(10000),
});
type FormValues = z.infer<typeof formSchema>;
type MetadataValue = string | number | boolean | string[];
type MetadataValues = Record<string, MetadataValue>;
type Rule = { code: string; required: boolean; roles: string[] };
type VariantDraft = { id?: string; sku: string; price: string; inventoryItemId: string | null; blank: InventoryItem | null; optionValues: Record<string, string>; isDefault: boolean; status: 'ACTIVE' | 'INACTIVE'; printNotes: string };
type Step = 0 | 1 | 2 | 3 | 4 | 5;
const steps = [
  { title: 'Thông tin', description: 'Tên, loại và đặc điểm bán hàng' },
  { title: 'Danh mục', description: 'Vị trí trong cửa hàng' },
  { title: 'Chọn phôi', description: 'Phôi đang có và tồn chia sẻ' },
  { title: 'SKU và giá', description: 'Thông tin từng biến thể' },
  { title: 'Media', description: 'Gallery và artwork tham chiếu' },
  { title: 'Rà soát', description: 'Kiểm tra trước khi xuất bản' },
] as const;
const defaultForm: FormValues = { productTypeId: '', name: '', slug: '', description: '' };
const emptyVariant = (isDefault: boolean): VariantDraft => ({ sku: '', price: '', inventoryItemId: null, blank: null, optionValues: {}, isDefault, status: 'ACTIVE', printNotes: '' });
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function rulesFor(type: ProductTypeItem | null): Rule[] {
  if (!type) return [];
  return type.defaultMetadata.schemaVersion === 2
    ? type.defaultMetadata.attributes
    : type.defaultMetadata.fields.map((code) => ({ code, required: false, roles: ['descriptive'] }));
}

function valueLabel(definition: MetadataItem | undefined, value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => valueLabel(definition, entry)).join(', ');
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const option = definition?.config.options?.find((entry) => entry.value === String(value));
  return `${option?.label ?? String(value)}${definition?.config.unit ? ` ${definition.config.unit}` : ''}`;
}

function optionCombination(variant: Pick<VariantDraft, 'optionValues' | 'blank'>, type: ProductTypeItem | null, definitions: MetadataItem[]): string {
  if (type?.defaultMetadata.schemaVersion !== 2) return Object.entries(variant.optionValues).sort(([left], [right]) => left.localeCompare(right)).map(([code, value]) => `${code}:${value}`).join('|');
  const rules = rulesFor(type).filter((rule) => rule.roles.includes('customer_selectable'));
  const values = rules.map((rule) => {
    const definition = definitions.find((item) => item.code === rule.code);
    const value = variant.blank?.specifications[rule.code] ?? variant.optionValues[rule.code];
    return `${rule.code}:${String(value ?? '')}:${valueLabel(definition, value)}`;
  });
  return values.join('|');
}

function categoryDepth(item: CategoryItem, categories: CategoryItem[]): number {
  let depth = 0;
  let parentId = item.parentId;
  const visited = new Set<string>();
  while (parentId && depth < 8 && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = categories.find((entry) => entry.id === parentId);
    if (!parent) break;
    depth += 1;
    parentId = parent.parentId;
  }
  return depth;
}

export function ProductEditor({ productId }: Readonly<{ productId?: string }>) {
  const router = useRouter();
  const [types, setTypes] = useState<ProductTypeItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [definitions, setDefinitions] = useState<MetadataItem[]>([]);
  const [detail, setDetail] = useState<AdminProductDetail | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [primaryCategoryId, setPrimaryCategoryId] = useState('');
  const [metadataValues, setMetadataValues] = useState<MetadataValues>({});
  const [inventoryById, setInventoryById] = useState<Record<string, InventoryItem>>({});
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [step, setStep] = useState<Step>(0);
  const [categorySearch, setCategorySearch] = useState('');
  const [checklist, setChecklist] = useState<{ publishable: boolean; violations: string[] } | null>(null);
  const [dirtyExtra, setDirtyExtra] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<string[]>([]);
  const [confirmAction, setConfirmAction] = useState<'publish' | 'unpublish' | 'archive' | null>(null);
  const [autoSlug, setAutoSlug] = useState(!productId);
  const [stale, setStale] = useState(false);
  const { register, handleSubmit, reset, setValue, watch, trigger, formState: { errors, isDirty } } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: defaultForm });
  const productTypeId = watch('productTypeId');
  const savedStatus = detail?.product.status ?? 'DRAFT';
  const hasUnsavedChanges = isDirty || dirtyExtra;
  const activeType = useMemo(() => types.find((type) => type.id === productTypeId) ?? null, [productTypeId, types]);
  const allRules = useMemo(() => rulesFor(activeType), [activeType]);
  const descriptiveFields = useMemo(() => allRules.filter((rule) => rule.roles.includes('descriptive')).flatMap((rule) => {
    const definition = definitions.find((item) => item.code === rule.code);
    return definition ? [{ rule, definition }] : [];
  }), [allRules, definitions]);
  const inventoryAttributes = useMemo(() => allRules.flatMap((rule) => {
    const definition = definitions.find((item) => item.code === rule.code);
    return definition ? [definition] : [];
  }), [allRules, definitions]);
  const missingMetadataCodes = allRules.filter(({ code, roles }) => roles.includes('descriptive') && !definitions.some((item) => item.code === code)).map(({ code }) => code);
  const customerRules = allRules.filter((rule) => rule.roles.includes('customer_selectable'));
  const visibleCategories = useMemo(() => {
    const query = categorySearch.trim().toLocaleLowerCase();
    return categories.filter((category) => !query || `${category.name} ${category.slug}`.toLocaleLowerCase().includes(query))
      .sort((left, right) => categoryDepth(left, categories) - categoryDepth(right, categories) || left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  }, [categories, categorySearch]);

  const loadCatalogOptions = useCallback(async () => {
    const allTypes: ProductTypeItem[] = [];
    const allCategories: CategoryItem[] = [];
    const allDefinitions: MetadataItem[] = [];
    const loaders = [
      async () => { let page = 1; let pages: number; do { const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page, pageSize: 100, includeInactive: true } } }); if (result.error) throw new Error(result.error.detail ?? 'Không tải được Product Type.'); allTypes.push(...result.data.data); pages = result.data.meta.totalPages; page += 1; } while (page <= pages); },
      async () => { let page = 1; let pages: number; do { const result = await api.GET('/api/v1/admin/catalog/categories', { params: { query: { page, pageSize: 100, includeInactive: true } } }); if (result.error) throw new Error(result.error.detail ?? 'Không tải được danh mục.'); allCategories.push(...result.data.data); pages = result.data.meta.totalPages; page += 1; } while (page <= pages); },
      async () => { let page = 1; let pages: number; do { const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true } } }); if (result.error) throw new Error(result.error.detail ?? 'Không tải được Metadata.'); allDefinitions.push(...result.data.data); pages = result.data.meta.totalPages; page += 1; } while (page <= pages); },
    ];
    try { await Promise.all(loaders.map((load) => load())); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được cấu hình Catalog.'); return false; }
    setTypes(allTypes); setCategories(allCategories); setDefinitions(allDefinitions); return true;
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
    const drafts: VariantDraft[] = value.variants.map((variant) => ({
      id: variant.id, sku: variant.sku, price: variant.price, optionValues: variant.optionValues,
      inventoryItemId: variant.inventoryItemId, blank: null, isDefault: variant.isDefault,
      status: variant.status, printNotes: variant.printConfig?.notes ?? '',
    }));
    setVariants(drafts);
    const itemIds = [...new Set(drafts.flatMap((variant) => variant.inventoryItemId ? [variant.inventoryItemId] : []))];
    const itemResults = await Promise.all(itemIds.map(async (id) => {
      const itemResult = await api.GET('/api/v1/admin/inventory/items/{id}', { params: { path: { id } } });
      return itemResult.data ? itemResult.data.data.item : null;
    }));
    const inventory: Record<string, InventoryItem> = {};
    for (const item of itemResults) if (item) inventory[item.id] = item;
    setInventoryById(inventory);
    setVariants((current) => current.map((variant) => ({ ...variant, blank: variant.inventoryItemId ? inventory[variant.inventoryItemId] ?? null : null })));
    const checklistResult = await api.GET('/api/v1/admin/catalog/products/{id}/publish-checklist', { params: { path: { id: productId } } });
    if (checklistResult.data) setChecklist(checklistResult.data.data);
    setDirtyExtra(false);
    return true;
  }, [productId, reset]);

  const load = useCallback(async () => {
    setLoading(true); setError(''); setStale(false);
    const catalogLoaded = await loadCatalogOptions();
    if (catalogLoaded && productId) await loadProduct();
    setLoading(false);
  }, [loadCatalogOptions, loadProduct, productId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => { if (hasUnsavedChanges) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  function setVariantField(index: number, patch: Partial<VariantDraft>) {
    setVariants((current) => current.map((variant, row) => row === index ? { ...variant, ...patch } : variant));
    setDirtyExtra(true);
  }

  function addBlank() {
    setVariants((current) => [...current, emptyVariant(current.length === 0)]);
    setDirtyExtra(true);
  }

  function toggleCategory(categoryId: string, checked: boolean) {
    setSelectedCategories((current) => {
      const next = checked ? [...current, categoryId] : current.filter((id) => id !== categoryId);
      if (!checked && primaryCategoryId === categoryId) setPrimaryCategoryId(next.find((id) => categories.find((category) => category.id === id)?.status === 'ACTIVE') ?? '');
      if (checked && !primaryCategoryId) setPrimaryCategoryId(categoryId);
      return next;
    });
    setDirtyExtra(true);
  }

  function buildMetadata(): { values: MetadataValues; issues: string[] } {
    const result: MetadataValues = {};
    const problems: string[] = [];
    for (const { rule, definition } of descriptiveFields) {
      const raw = metadataValues[rule.code];
      const required = rule.required || Boolean(definition.config.required);
      const label = definition.name;
      if (definition.dataType === 'boolean') {
        if (typeof raw === 'boolean') result[rule.code] = raw;
        else if (required) problems.push(`${label} là trường bắt buộc.`);
        continue;
      }
      if (definition.dataType === 'multi_select') {
        const selected = Array.isArray(raw) ? raw : [];
        if (required && selected.length === 0) problems.push(`${label} là trường bắt buộc.`);
        if (selected.some((value) => !definition.config.options?.some((option) => option.value === value))) problems.push(`${label} chứa lựa chọn không hợp lệ.`);
        if (selected.length) result[rule.code] = selected;
        continue;
      }
      if (raw === undefined || raw === '') { if (required) problems.push(`${label} là trường bắt buộc.`); continue; }
      if (definition.dataType === 'number') {
        const numeric = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(numeric)) { problems.push(`${label} phải là số hợp lệ.`); continue; }
        if ((definition.config.min !== undefined && numeric < definition.config.min) || (definition.config.max !== undefined && numeric > definition.config.max)) { problems.push(`${label} nằm ngoài giới hạn cho phép.`); continue; }
        if (definition.config.step !== undefined && Math.abs(numeric / definition.config.step - Math.round(numeric / definition.config.step)) > 1e-8) { problems.push(`${label} phải theo bước ${definition.config.step}.`); continue; }
        if (definition.config.precision !== undefined) {
          const factor = 10 ** definition.config.precision;
          const rounded = Math.round(numeric * factor) / factor;
          if (Math.abs(numeric - rounded) > Number.EPSILON * Math.max(1, Math.abs(numeric)) * 8) { problems.push(`${label} chỉ được có tối đa ${definition.config.precision} chữ số thập phân.`); continue; }
        }
        result[rule.code] = numeric;
      } else if (typeof raw === 'string') {
        if (definition.dataType === 'select' && !definition.config.options?.some((option) => option.value === raw)) problems.push(`Chọn giá trị hợp lệ cho ${label}.`);
        else if (definition.config.minLength !== undefined && raw.length < definition.config.minLength) problems.push(`${label} cần ít nhất ${definition.config.minLength} ký tự.`);
        else if (definition.config.maxLength !== undefined && raw.length > definition.config.maxLength) problems.push(`${label} không được vượt ${definition.config.maxLength} ký tự.`);
        else result[rule.code] = raw.trim();
      } else problems.push(`${label} không đúng kiểu dữ liệu.`);
    }
    return { values: result, issues: problems };
  }

  function payloadForVariant(variant: VariantDraft): VariantInput | null {
    if (!variant.sku.trim()) { setIssues((current) => [...current, 'Mỗi biến thể cần có SKU.']); return null; }
    if (!/^(0|[1-9]\d{0,15})(?:\.0{1,2})?$/.test(variant.price)) { setIssues((current) => [...current, `Giá của ${variant.sku || 'biến thể'} phải là số VND không âm.`]); return null; }
    if (activeType?.defaultMetadata.schemaVersion === 2 && !variant.inventoryItemId) { setIssues((current) => [...current, `Chọn phôi cho biến thể ${variant.sku}.`]); return null; }
    if (activeType?.defaultMetadata.schemaVersion === 2 && variant.inventoryItemId && !variant.blank) { setIssues((current) => [...current, `Đợi tải thông tin phôi của ${variant.sku} rồi lưu.`]); return null; }
    if (variant.status === 'ACTIVE' && variant.blank && variant.blank.status !== 'ACTIVE') { setIssues((current) => [...current, `Phôi của ${variant.sku} đã tạm dừng. Tạm dừng Variant hoặc chọn phôi đang dùng.`]); return null; }
    const notes = variant.printNotes.trim();
    return {
      sku: variant.sku.trim(), price: variant.price, currency: 'VND',
      inventoryItemId: variant.inventoryItemId,
      isDefault: variant.isDefault, status: variant.status,
      printConfig: notes ? { schemaVersion: 1, notes } : null,
      ...(activeType?.defaultMetadata.schemaVersion === 1 ? { optionValues: variant.optionValues } : {}),
    };
  }

  function validateVariantRows(): VariantInput[] | null {
    const prepared = variants.map((variant) => payloadForVariant(variant));
    if (prepared.some((item) => item === null)) return null;
    const result = prepared as VariantInput[];
    const skuKeys = result.map((variant) => variant.sku.trim().toLocaleUpperCase());
    if (new Set(skuKeys).size !== skuKeys.length) { setIssues(['Mỗi SKU cần duy nhất trong sản phẩm.']); return null; }
    const combos = variants.map((variant) => optionCombination(variant, activeType, definitions));
    if (new Set(combos).size !== combos.length) { setIssues(['Hai Variant có cùng tổ hợp thuộc tính khách chọn. Chọn phôi khác hoặc giữ một Variant.']); return null; }
    if (variants.filter((variant) => variant.isDefault && variant.status === 'ACTIVE').length > 1) { setIssues(['Chỉ có thể chọn một Variant mặc định đang hoạt động.']); return null; }
    if (activeType?.defaultMetadata.schemaVersion === 1 && variants.some((variant) => !variant.id)) { setIssues(['Product Type cũ chưa thể tạo Variant mới. Hãy chuyển Type sang V2 sau khi rà soát ánh xạ phôi.']); return null; }
    return result;
  }

  async function save(values: FormValues) {
    setIssues([]); setError('');
    const fieldIssues = buildMetadata();
    if (fieldIssues.issues.length > 0) { setIssues(fieldIssues.issues); setStep(0); return; }
    if (missingMetadataCodes.length > 0) { setIssues([`Thiếu định nghĩa Metadata: ${missingMetadataCodes.join(', ')}.`]); setStep(0); return; }
    if (activeType?.defaultMetadata.schemaVersion !== 2 && !productId) { setIssues(['Sản phẩm mới cần Product Type V2 để lấy lựa chọn từ phôi. Tạo hoặc nâng cấp loại sản phẩm trước.']); setStep(0); return; }
    if (primaryCategoryId && !selectedCategories.includes(primaryCategoryId)) { setIssues(['Danh mục chính phải nằm trong danh sách danh mục đã chọn.']); setStep(1); return; }
    if (primaryCategoryId && categories.find((category) => category.id === primaryCategoryId)?.status === 'INACTIVE') { setIssues(['Chọn danh mục đang hoạt động làm danh mục chính.']); setStep(1); return; }
    const variantsPayload = validateVariantRows();
    if (!variantsPayload) { if (variants.length) setStep(3); return; }
    setBusy(true);
    const assignments = selectedCategories.map((categoryId) => ({ categoryId, isPrimary: categoryId === primaryCategoryId }));
    if (!productId) {
      const body: ProductInput = {
        productTypeId: values.productTypeId, name: values.name.trim(), slug: values.slug,
        description: values.description.trim() || null,
        metadata: fieldIssues.values,
        categories: assignments,
        variants: variantsPayload,
      };
      const result = await api.POST('/api/v1/admin/catalog/products', { body });
      if (result.error) { setError(result.error.detail ?? 'Không tạo được bản nháp.'); setIssues(result.error.violations ?? []); setBusy(false); return; }
      const newId = result.data.data.product.id;
      setBusy(false); router.push(`/products/${newId}/edit`); router.refresh(); return;
    }
    if (!detail) { setError('Chưa tải được phiên bản sản phẩm để lưu.'); setBusy(false); return; }
    const aggregate: ProductAggregateSave = {
      expectedUpdatedAt: detail.product.updatedAt,
      productTypeId: values.productTypeId,
      name: values.name.trim(), slug: values.slug,
      description: values.description.trim() || null,
      metadata: fieldIssues.values,
      categories: assignments,
      variants: variants.map((draft, index) => {
        const payload = variantsPayload[index]!;
        return {
          ...(draft.id ? { id: draft.id } : {}),
          sku: payload.sku,
          price: payload.price,
          currency: 'VND',
          inventoryItemId: draft.inventoryItemId,
          isDefault: draft.isDefault,
          status: draft.status,
          printConfig: payload.printConfig ?? null,
          ...(activeType?.defaultMetadata.schemaVersion === 1 ? { optionValues: draft.optionValues } : {}),
        };
      }),
    };
    const result = await api.PUT('/api/v1/admin/catalog/products/{id}/aggregate', { params: { path: { id: productId } }, body: aggregate });
    if (result.error) {
      setError(result.error.detail ?? 'Không lưu được sản phẩm.');
      setIssues(result.error.violations ?? []);
      setStale(result.error.code === 'STALE_PRODUCT_EDIT');
      setBusy(false);
      return;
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
    setConfirmAction(null); setBusy(false); await loadProduct();
  }

  async function nextStep() {
    if (step === 0 && !(await trigger(['productTypeId', 'name', 'slug', 'description']))) return;
    if (step === 2 && variants.length > 0 && variants.some((variant) => !variant.inventoryItemId)) { setIssues(['Chọn phôi cho từng Variant trước khi tiếp tục.']); return; }
    setIssues([]); setStep((current) => Math.min(5, current + 1) as Step);
  }

  if (loading) return <div role="status" className="mx-auto max-w-6xl animate-pulse rounded-2xl border border-line bg-white p-7 text-sm text-muted">Đang tải Catalog và sản phẩm…</div>;
  if (productId && error && !detail) return <section className="mx-auto max-w-6xl rounded-2xl border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được sản phẩm</h1><p role="alert" className="mt-2 text-sm text-[#9A3412]">{error}</p><Link href="/products" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Về danh sách sản phẩm</Link></section>;
  const beforeSubmit = handleSubmit((values) => void save(values));
  const currentCategoryNames = selectedCategories.map((id) => categories.find((category) => category.id === id)?.name ?? id);
  const duplicateSku = variants.some((variant, index) => variants.slice(index + 1).some((other) => other.sku.trim() && other.sku.trim().toLocaleUpperCase() === variant.sku.trim().toLocaleUpperCase()));

  return <div className="mx-auto max-w-6xl">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><Link href="/products" className="text-xs font-semibold text-vivid-cobalt hover:underline">← Danh sách sản phẩm</Link><p className="mt-4 text-xs font-bold uppercase tracking-[.16em] text-vivid-cobalt">Product catalog</p><h1 className="mt-1 text-3xl font-semibold tracking-[-.04em]">{productId ? detail?.product.name ?? 'Chỉnh sửa sản phẩm' : 'Tạo sản phẩm'}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-deep-ink/75">Một sản phẩm có thể bán nhiều cấu hình phôi. Các sản phẩm dùng chung một phôi cũng dùng chung số lượng tồn kho.</p></div><div className="flex flex-wrap items-center gap-2">{productId && <span className="rounded-full bg-[#FFF4D6] px-3 py-1.5 text-xs font-semibold text-[#7A5700]">{savedStatus === 'ACTIVE' ? 'Đang bán' : savedStatus === 'ARCHIVED' ? 'Đã lưu trữ' : 'Bản nháp'}</span>}<button type="button" disabled={busy} onClick={() => void beforeSubmit()} className="min-h-11 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : 'Lưu bản nháp'}</button></div></div>
    {error && <div role="alert" className="mt-5 rounded-2xl border border-[#F0C4B7] bg-[#FFF4F0] p-4"><p className="text-sm font-semibold text-[#8F3220]">{error}</p>{stale && <button type="button" onClick={() => void load()} className="mt-2 text-xs font-semibold text-vivid-cobalt underline">Tải phiên bản mới nhất để rà soát</button>}</div>}
    {issues.length > 0 && <div role="alert" className="mt-4 rounded-2xl border border-[#E9B44C] bg-[#FFF8E5] p-4"><p className="text-sm font-semibold text-[#715616]">Cần xử lý các mục sau</p><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#715616]">{issues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul></div>}

    <nav aria-label="Các bước tạo sản phẩm" className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{steps.map((item, index) => <button key={item.title} type="button" onClick={() => setStep(index as Step)} aria-current={step === index ? 'step' : undefined} className={`min-h-16 rounded-xl border px-3 py-2 text-left ${step === index ? 'border-vivid-cobalt bg-[#EAF0FF] ring-2 ring-vivid-cobalt/15' : 'border-line bg-white hover:border-vivid-cobalt/40'}`}><span className="block text-[10px] font-bold uppercase tracking-wide text-muted">Bước {index + 1}</span><span className={`mt-1 block text-xs font-semibold ${step === index ? 'text-vivid-cobalt' : ''}`}>{item.title}</span></button>)}</nav>

    <form onSubmit={(event) => void beforeSubmit(event)} className="mt-5 space-y-5">
      {step === 0 && <>
        <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Bước 1 · Thông tin sản phẩm" title="Nhận diện mẫu thiết kế" help="Tên và slug được hiển thị công khai khi xuất bản. Product Type xác định cấu hình phôi và những lựa chọn mua hàng." />
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div><label htmlFor="product-name" className="mb-1.5 block text-sm font-medium">Tên sản phẩm *</label><input id="product-name" {...register('name', { onChange: (event) => { if (autoSlug) setValue('slug', slugify(event.target.value), { shouldDirty: true }); } })} className={inputClass} placeholder="Ánh trăng trên biển" aria-invalid={Boolean(errors.name)} />{errors.name && <FieldError>{errors.name.message}</FieldError>}</div>
            <div><label htmlFor="product-slug" className="mb-1.5 block text-sm font-medium">Đường dẫn *</label><input id="product-slug" {...register('slug', { onChange: () => setAutoSlug(false) })} className={inputClass} placeholder="anh-trang-tren-bien" aria-invalid={Boolean(errors.slug)} /><p className="mt-1 text-[11px] text-muted">URL: /products/{watch('slug') || 'ten-san-pham'}</p>{errors.slug && <FieldError>{errors.slug.message}</FieldError>}</div>
            <div><label htmlFor="product-type" className="mb-1.5 block text-sm font-medium">Product Type *</label><select id="product-type" disabled={Boolean(productId)} {...register('productTypeId')} className={inputClass} aria-invalid={Boolean(errors.productTypeId)}><option value="">Chọn loại sản phẩm</option>{types.map((type) => <option key={type.id} value={type.id} disabled={!type.isActive}>{type.name}{!type.isActive ? ' · tạm dừng' : ''}{type.defaultMetadata.schemaVersion !== 2 ? ' · cấu hình cũ' : ''}</option>)}</select>{errors.productTypeId && <FieldError>{errors.productTypeId.message}</FieldError>}{productId && <p className="mt-1 text-[11px] text-muted">Product Type của sản phẩm hiện hữu được giữ nguyên.</p>}</div>
            <div><label htmlFor="product-description" className="mb-1.5 block text-sm font-medium">Mô tả</label><textarea id="product-description" rows={4} {...register('description')} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-vivid-cobalt" placeholder="Mô tả ngắn về thiết kế và sản phẩm." /></div>
          </div>
          {activeType?.defaultMetadata.schemaVersion === 1 && <p className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#715616]">Product Type này còn cấu hình V1. Bạn có thể chỉnh sửa sản phẩm hiện hữu; sản phẩm mới và Variant mới cần cấu hình Product Type V2.</p>}
        </section>
        <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Thông tin mô tả" title="Đặc điểm sản phẩm" help="Các trường ở đây được lấy từ Product Metadata đã gắn vai trò mô tả trong Product Type." />
          {!activeType ? <p className="mt-4 rounded-xl bg-ice-white p-4 text-sm text-muted">Chọn Product Type để xem thuộc tính mô tả.</p> : missingMetadataCodes.length > 0 ? <p role="alert" className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#7A5700]">Thiếu Metadata definition: {missingMetadataCodes.join(', ')}.</p> : descriptiveFields.length === 0 ? <p className="mt-4 rounded-xl bg-ice-white p-4 text-sm text-muted">Product Type chưa khai báo thuộc tính mô tả. Có thể tiếp tục mà không thêm metadata.</p> : <div className="mt-5 grid gap-4 md:grid-cols-2">{descriptiveFields.map(({ rule, definition }) => <MetadataField key={definition.id} definition={definition} required={rule.required || Boolean(definition.config.required)} value={metadataValues[rule.code]} onChange={(value) => { setMetadataValues((current) => { const next = { ...current }; if (value === undefined) delete next[rule.code]; else next[rule.code] = value; return next; }); setDirtyExtra(true); }} />)}</div>}
        </section>
      </>}

      {step === 1 && <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Bước 2 · Danh mục" title="Đưa sản phẩm vào cửa hàng" help="Category phục vụ điều hướng và merchandising. Category không quyết định thông số phôi." />
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><label className="sr-only" htmlFor="category-search">Tìm danh mục</label><input id="category-search" type="search" value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} className={`${inputClass} sm:max-w-sm`} placeholder="Tìm danh mục…" /><p className="text-xs text-muted">Đã chọn {selectedCategories.length} danh mục</p></div>
        {categories.length === 0 ? <div className="mt-4 rounded-xl border border-dashed border-line p-5"><p className="text-sm font-semibold">Chưa có danh mục</p><p className="mt-1 text-xs text-muted">Có thể lưu bản nháp trước và tiếp tục sau khi danh mục được tạo.</p><Link href="/categories" className="mt-3 inline-flex text-xs font-semibold text-vivid-cobalt underline">Mở quản lý danh mục</Link></div> : <div className="mt-4 max-h-[34rem] space-y-2 overflow-y-auto rounded-xl border border-line p-3">{visibleCategories.map((category) => {
          const selected = selectedCategories.includes(category.id);
          return <div key={category.id} style={{ paddingLeft: `${categoryDepth(category, categories) * 16}px` }} className={`flex flex-wrap items-center gap-3 rounded-lg border p-3 ${selected ? 'border-vivid-cobalt/30 bg-[#F7F9FF]' : 'border-line'}`}><label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={selected} disabled={category.status === 'INACTIVE' && !selected} onChange={(event) => toggleCategory(category.id, event.target.checked)} className="h-4 w-4 accent-[#2359DE]" /><span className="truncate font-medium">{category.name}</span><span className="text-[10px] text-muted">{category.status === 'ACTIVE' ? '' : 'Tạm dừng'}</span></label><label className="flex items-center gap-2 text-xs"><input type="radio" name="primaryCategory" checked={primaryCategoryId === category.id} disabled={!selected || category.status !== 'ACTIVE'} onChange={() => { setPrimaryCategoryId(category.id); setDirtyExtra(true); }} className="h-4 w-4 accent-[#2359DE]" />Danh mục chính</label></div>;
        })}{visibleCategories.length === 0 && <p className="p-5 text-center text-sm text-muted">Không tìm thấy danh mục phù hợp.</p>}</div>}
        {selectedCategories.length > 0 && <p className="mt-3 text-xs text-muted">Danh mục chính: {categories.find((category) => category.id === primaryCategoryId)?.name ?? 'Chưa chọn'}</p>}
      </section>}

      {step === 2 && <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><SectionTitle eyebrow="Bước 3 · Chọn phôi để bán" title="Phôi vật lý dùng chung" help="Chọn từng phôi sẽ bán. Mỗi lựa chọn tạo một dòng Variant; có thể để trống và hoàn thiện sau." /><button type="button" onClick={addBlank} disabled={activeType?.defaultMetadata.schemaVersion !== 2} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-ice-white disabled:opacity-50">+ Thêm phôi</button></div>
        {activeType?.defaultMetadata.schemaVersion !== 2 ? <div className="mt-4 rounded-xl bg-[#FFF4D6] p-4 text-sm leading-6 text-[#715616]">Chọn Product Type V2 để tạo Variant từ phôi. <Link href="/product-types" className="font-semibold underline">Mở cấu hình Product Type</Link></div> : <><p className="mt-4 rounded-xl bg-[#EAF0FF] p-3 text-xs leading-5 text-deep-ink">Các sản phẩm sử dụng cùng phôi sẽ chia sẻ cùng số lượng tồn kho. Sản phẩm không tạo tồn kho riêng.</p><div className="mt-4 space-y-4">{variants.map((variant, index) => <div key={variant.id ?? `new-${index}`} className="rounded-2xl border border-line p-4"><div className="mb-3 flex items-center justify-between gap-2"><p className="text-sm font-semibold">Phôi cho Variant {index + 1}</p>{!variant.id && <button type="button" onClick={() => { setVariants((current) => current.filter((_, row) => row !== index)); setDirtyExtra(true); }} className="text-xs font-semibold text-[#A23D2A]">Gỡ dòng</button>}</div><VariantInventorySelector value={variant.inventoryItemId} productTypeId={productTypeId || null} attributes={inventoryAttributes} selectedItem={variant.blank ?? (variant.inventoryItemId ? inventoryById[variant.inventoryItemId] ?? null : null)} {...(productId ? { currentProductId: productId } : {})} label={`Tìm phôi cho Variant ${index + 1}`} onChange={(item) => { if (item) setInventoryById((current) => ({ ...current, [item.id]: item })); setVariantField(index, { inventoryItemId: item?.id ?? null, blank: item }); }} />
          {variant.blank && <div className="mt-3 rounded-xl border border-line bg-white p-3"><p className="text-xs font-bold uppercase tracking-wide text-muted">Thuộc tính sẽ hiển thị cho khách</p>{customerRules.length === 0 ? <p className="mt-1 text-xs text-muted">Product Type chưa có thuộc tính khách chọn.</p> : <div className="mt-2 flex flex-wrap gap-2">{customerRules.map((rule) => { const definition = definitions.find((item) => item.code === rule.code); return <span key={rule.code} className="rounded-full bg-ice-white px-3 py-1.5 text-xs"><span className="text-muted">{definition?.name ?? rule.code}: </span><span className="font-semibold">{valueLabel(definition, variant.blank?.specifications[rule.code]) || 'Chưa có giá trị'}</span></span>; })}</div>}</div>}
        </div>)}{variants.length === 0 && <div className="mt-4 rounded-xl border border-dashed border-line p-6 text-center"><p className="text-sm font-semibold">Chưa chọn phôi</p><p className="mt-1 text-xs text-muted">Có thể lưu sản phẩm nháp trước và thêm phôi sau.</p></div>}</div></>}
      </section>}

      {step === 3 && <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><SectionTitle eyebrow="Bước 4 · SKU và giá" title="Thông tin biến thể" help="SKU và giá thuộc Product Variant. Option vật lý được suy ra từ phôi và không chỉnh riêng ở đây." />{activeType?.defaultMetadata.schemaVersion === 2 && <button type="button" onClick={addBlank} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-ice-white">+ Thêm Variant</button>}</div>
        {activeType?.defaultMetadata.schemaVersion === 1 && <p className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#715616]">Đang chỉnh sửa Product Type cũ. Tổ hợp lựa chọn hiện tại được giữ nguyên; tạo Variant mới sẽ khả dụng sau khi Type được rà soát và chuyển sang V2.</p>}
        {duplicateSku && <p role="alert" className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#715616]">Có SKU trùng trong biểu mẫu. Mỗi SKU phải duy nhất.</p>}
        <div className="mt-4 space-y-3">{variants.map((variant, index) => <article key={variant.id ?? `new-${index}`} className="rounded-2xl border border-line p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-semibold">{variant.blank?.name ?? (variant.inventoryItemId ? 'Đang tải thông tin phôi…' : 'Chưa gắn phôi')} · Variant {index + 1}</h3><p className="mt-1 text-xs text-muted">{variant.blank ? `${variant.blank.code} · Còn ${variant.blank.availableQty} ${variant.blank.unit}` : 'Quay lại bước Chọn phôi để liên kết phôi.'}</p></div>{!variant.id && <button type="button" onClick={() => { setVariants((current) => current.filter((_, row) => row !== index)); setDirtyExtra(true); }} className="text-xs font-semibold text-[#A23D2A]">Gỡ Variant</button>}</div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto]"><div><label className="mb-1 block text-xs font-semibold" htmlFor={`variant-sku-${index}`}>SKU *</label><input id={`variant-sku-${index}`} value={variant.sku} onChange={(event) => setVariantField(index, { sku: event.target.value })} placeholder="MAT-GALAXY-9040-BLK" className={inputClass} /></div><div><label className="mb-1 block text-xs font-semibold" htmlFor={`variant-price-${index}`}>Giá bán · VND *</label><input id={`variant-price-${index}`} inputMode="decimal" value={variant.price} onChange={(event) => setVariantField(index, { price: event.target.value })} placeholder="199000" className={`${inputClass} tabular-nums`} /></div><div><label className="mb-1 block text-xs font-semibold" htmlFor={`variant-status-${index}`}>Trạng thái</label><select id={`variant-status-${index}`} value={variant.status} onChange={(event) => setVariantField(index, { status: event.target.value as VariantDraft['status'], ...(event.target.value === 'INACTIVE' ? { isDefault: false } : {}) })} className={inputClass}><option value="ACTIVE">Đang hoạt động</option><option value="INACTIVE">Tạm dừng</option></select></div><div className="flex items-end"><label className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-xs font-semibold"><input type="radio" name="defaultVariant" checked={variant.isDefault} disabled={variant.status !== 'ACTIVE'} onChange={() => setVariants((current) => current.map((item, row) => ({ ...item, isDefault: row === index })))} className="h-4 w-4 accent-[#2359DE]" />Mặc định</label></div></div>
          <div className="mt-3"><label className="mb-1 block text-xs font-semibold" htmlFor={`variant-notes-${index}`}>Ghi chú cấu hình in (tùy chọn)</label><textarea id={`variant-notes-${index}`} rows={2} value={variant.printNotes} onChange={(event) => setVariantField(index, { printNotes: event.target.value })} placeholder="Ghi chú nội bộ, không phải thông số sản xuất" className="w-full rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-vivid-cobalt" /><p className="mt-1 text-[10px] text-muted">Không nhập DPI, bleed hoặc kích thước in chưa được xác nhận.</p></div>
          {activeType?.defaultMetadata.schemaVersion === 1 && <div className="mt-3 rounded-xl bg-ice-white p-3 text-xs text-muted">Lựa chọn hiện tại: {Object.entries(variant.optionValues).map(([code, value]) => `${definitions.find((item) => item.code === code)?.name ?? code}: ${value}`).join(' · ') || 'Không có thuộc tính'}</div>}
        </article>)}{variants.length === 0 && <div className="rounded-xl bg-ice-white p-4 text-sm text-muted">Sản phẩm có thể lưu dạng nháp chưa có Variant. Để xuất bản cần ít nhất một Variant hoạt động, có phôi và được chọn làm mặc định.</div>}</div>
      </section>}

      {step === 4 && <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Bước 5 · Media" title="Thư viện ảnh và artwork tham chiếu" help="Gallery phục vụ trang sản phẩm. Ảnh gallery không phải file in sản xuất và không được đưa vào tồn kho." />{productId && detail ? <div className="mt-5"><ProductMediaManager productId={productId} variants={detail.variants.map((variant) => ({ id: variant.id, sku: variant.sku }))} /></div> : <div className="mt-5 rounded-xl border border-dashed border-line bg-ice-white p-5"><p className="text-sm font-semibold">Lưu bản nháp trước khi tải ảnh</p><p className="mt-1 text-xs leading-5 text-muted">Sau khi lưu, mở lại bước này để quản lý gallery và artwork references hiện có. Bản nháp vẫn được giữ khi thiếu ảnh.</p></div>}</section>}

      {step === 5 && <section className="space-y-5"><section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Bước 6 · Rà soát" title="Kiểm tra sản phẩm trước khi xuất bản" help="Lưu nháp trước; backend kiểm tra điều kiện xuất bản và xác nhận mọi ánh xạ phôi." />
          <dl className="mt-5 grid gap-4 sm:grid-cols-2"><ReviewItem label="Tên sản phẩm" value={watch('name') || 'Chưa nhập'} /><ReviewItem label="Đường dẫn" value={`/products/${watch('slug') || 'ten-san-pham'}`} /><ReviewItem label="Product Type" value={activeType?.name ?? 'Chưa chọn'} /><ReviewItem label="Danh mục" value={currentCategoryNames.join(', ') || 'Chưa chọn'} /><ReviewItem label="Thuộc tính khách chọn" value={customerRules.map((rule) => definitions.find((item) => item.code === rule.code)?.name ?? rule.code).join(' · ') || 'Không có'} /></dl>
          <div className="mt-5"><h3 className="text-sm font-semibold">Variants ({variants.length})</h3>{variants.length > 0 ? <ul className="mt-2 divide-y divide-line rounded-xl border border-line">{variants.map((variant, index) => <li key={variant.id ?? `review-${index}`} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm"><div><p className="font-semibold">{variant.sku || 'Thiếu SKU'} · {variant.blank?.name ?? (variant.inventoryItemId ? 'Đang tải phôi…' : 'Chưa gắn phôi')}</p><p className="mt-1 text-xs text-muted">{variant.blank ? `${variant.blank.code} · Còn ${variant.blank.availableQty} ${variant.blank.unit}` : 'Phôi sẽ được kiểm tra trước khi lưu'}</p></div><div className="text-right"><p className="font-semibold tabular-nums">{variant.price ? `${Number(variant.price).toLocaleString('vi-VN')} ₫` : 'Chưa nhập giá'}</p><p className="mt-1 text-xs text-muted">{variant.status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm dừng'}{variant.isDefault ? ' · Mặc định' : ''}</p></div></li>)}</ul> : <p className="mt-2 rounded-xl bg-ice-white p-3 text-sm text-muted">Chưa có Variant. Bản nháp vẫn lưu được.</p>}</div>
          <p className="mt-4 rounded-xl bg-[#EAF0FF] p-3 text-xs leading-5">Các sản phẩm dùng chung cùng một phôi sẽ chia sẻ số lượng tồn. Tạo hoặc xuất bản sản phẩm không tự trừ tồn kho.</p>
        </section>
        {productId ? <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="Điều kiện từ Backend" title="Checklist xuất bản" help="Backend xác nhận lần cuối khi xuất bản." />{checklist ? checklist.publishable ? <p className="mt-4 rounded-xl bg-[#EAF7EE] p-3 text-sm font-semibold text-[#17643A]">Sản phẩm đáp ứng điều kiện xuất bản.</p> : <><p className="mt-4 text-sm font-semibold text-[#7A5700]">Còn {checklist.violations.length} mục cần hoàn tất.</p><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#715616]">{checklist.violations.map((issue) => <li key={issue}>{issue}</li>)}</ul></> : <p className="mt-4 text-sm text-muted">Đang kiểm tra…</p>}
          {savedStatus !== 'ARCHIVED' && <div className="mt-4 flex flex-wrap gap-2">{savedStatus === 'DRAFT' && <button type="button" disabled={busy || hasUnsavedChanges || !checklist?.publishable} onClick={() => setConfirmAction('publish')} className="min-h-10 rounded-xl bg-[#1F7A49] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{hasUnsavedChanges ? 'Lưu trước khi xuất bản' : 'Xuất bản'}</button>}{savedStatus === 'ACTIVE' && <button type="button" disabled={busy || hasUnsavedChanges} onClick={() => setConfirmAction('unpublish')} className="min-h-10 rounded-xl border border-[#D8B353] px-4 text-sm font-semibold text-[#7A5700] disabled:opacity-50">Gỡ khỏi cửa hàng</button>}<button type="button" disabled={busy || hasUnsavedChanges} onClick={() => setConfirmAction('archive')} className="min-h-10 rounded-xl border border-[#F0C4B7] px-4 text-sm font-semibold text-[#A23D2A] disabled:opacity-50">Lưu trữ</button><AlertDialog.Root open={confirmAction !== null} onOpenChange={(open) => { if (!open) setConfirmAction(null); }}><AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-40 bg-deep-ink/35" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-white p-6 shadow-xl"><AlertDialog.Title className="text-lg font-semibold">{confirmAction === 'publish' ? 'Xuất bản sản phẩm?' : confirmAction === 'unpublish' ? 'Gỡ sản phẩm khỏi cửa hàng?' : 'Lưu trữ sản phẩm?'}</AlertDialog.Title><AlertDialog.Description className="mt-2 text-sm leading-6 text-muted">{confirmAction === 'publish' ? 'Sản phẩm sẽ xuất hiện trong catalog công khai.' : confirmAction === 'unpublish' ? 'Sản phẩm sẽ chuyển về bản nháp và bị ẩn khỏi catalog công khai.' : 'Sản phẩm sẽ bị ẩn khỏi catalog công khai và được giữ trong quản trị.'}</AlertDialog.Description><div className="mt-5 flex justify-end gap-2"><AlertDialog.Cancel asChild><button className="min-h-10 rounded-xl border border-line px-3 text-sm font-medium">Hủy</button></AlertDialog.Cancel><AlertDialog.Action asChild><button onClick={(event) => { event.preventDefault(); if (confirmAction) void changeStatus(confirmAction); }} className="min-h-10 rounded-xl bg-vivid-cobalt px-3 text-sm font-semibold text-white">{confirmAction === 'publish' ? 'Xuất bản' : confirmAction === 'unpublish' ? 'Gỡ bán' : 'Lưu trữ'}</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root></div>}
        </section> : <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><p className="text-sm font-semibold">Sản phẩm mới sẽ được tạo ở trạng thái nháp.</p><p className="mt-1 text-xs leading-5 text-muted">Lưu bản nháp trước để tải gallery và nhận checklist xuất bản từ backend.</p></section>}</section>}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-ice-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl"><div className="flex gap-2"><button type="button" disabled={step === 0} onClick={() => { setIssues([]); setStep((current) => Math.max(0, current - 1) as Step); }} className="min-h-10 rounded-xl border border-line bg-white px-3 text-xs font-semibold disabled:opacity-40">← Trước</button><button type="button" disabled={step === 5} onClick={() => void nextStep()} className="min-h-10 rounded-xl border border-line bg-white px-3 text-xs font-semibold disabled:opacity-40">Tiếp theo →</button></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void beforeSubmit()} className="min-h-11 rounded-xl bg-vivid-cobalt px-5 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : productId ? 'Lưu thay đổi' : 'Lưu bản nháp'}</button></div></div>
    </form>
  </div>;
}

function SectionTitle({ eyebrow, title, help }: { eyebrow: string; title: string; help: string }) { return <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-vivid-cobalt">{eyebrow}</p><h2 className="mt-1 text-lg font-semibold">{title}</h2><p className="mt-1 text-xs leading-5 text-muted">{help}</p></div>; }
function FieldError({ children }: { children?: React.ReactNode }) { return <p className="mt-1 text-xs text-[#B42318]">{children}</p>; }
function ReviewItem({ label, value }: { label: string; value: string }) { return <div className="rounded-xl bg-ice-white p-3"><dt className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</dt><dd className="mt-1 text-sm font-semibold">{value}</dd></div>; }

function MetadataField({ definition, value, required, onChange }: { definition: MetadataItem; value: MetadataValue | undefined; required: boolean; onChange: (value: MetadataValue | undefined) => void }) {
  const config = definition.config;
  const label = `${definition.name}${required ? ' *' : ''}${config.unit ? ` (${config.unit})` : ''}`;
  const id = `product-metadata-${definition.code}`;
  if (definition.dataType === 'boolean') return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><select id={id} value={typeof value === 'boolean' ? String(value) : ''} onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value === 'true')} className={inputClass}><option value="">Chọn…</option><option value="true">Có</option><option value="false">Không</option></select></div>;
  if (definition.dataType === 'select') return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><select id={id} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value || undefined)} className={inputClass}><option value="">Chọn…</option>{(config.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>;
  if (definition.dataType === 'multi_select') { const selected = Array.isArray(value) ? value : []; return <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 text-sm font-medium">{label}</legend><div className="space-y-2">{(config.options ?? []).map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(option.value)} onChange={(event) => { const next = event.target.checked ? [...selected, option.value] : selected.filter((entry) => entry !== option.value); onChange(next.length ? next : undefined); }} className="h-4 w-4 accent-[#2359DE]" />{option.label}</label>)}</div></fieldset>; }
  const inputValue = typeof value === 'string' || typeof value === 'number' ? value : '';
  return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><input id={id} type={definition.dataType === 'number' ? 'number' : 'text'} step={definition.dataType === 'number' ? config.step ?? (config.precision !== undefined ? 1 / 10 ** config.precision : 'any') : undefined} min={definition.dataType === 'number' ? config.min : undefined} max={definition.dataType === 'number' ? config.max : undefined} minLength={definition.dataType === 'text' ? config.minLength : undefined} maxLength={definition.dataType === 'text' ? config.maxLength : undefined} value={inputValue} onChange={(event) => { const raw = event.target.value; onChange(raw === '' ? undefined : definition.dataType === 'number' ? Number(raw) : raw); }} className={inputClass} /></div>;
}
