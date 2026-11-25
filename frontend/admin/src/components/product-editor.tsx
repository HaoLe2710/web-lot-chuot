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
import { InventoryPicker } from '@/components/inventory-picker';

const formSchema = z.object({
  productTypeId: z.string().min(1, 'Chọn loại sản phẩm.'),
  name: z.string().trim().min(1, 'Nhập tên sản phẩm.').max(240),
  slug: z.string().min(1, 'Nhập slug.').regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Dùng chữ thường, số và dấu gạch ngang.'),
  description: z.string().max(10000),
});
type FormValues = z.infer<typeof formSchema>;
type MetadataValue = string | number | boolean | string[];
type MetadataValues = Record<string, MetadataValue>;
type Rule = { code: string; required: boolean; roles: string[] };
type VariantDraft = { key: string; id?: string; sku: string; price: string; inventoryItemId: string | null; blank: InventoryItem | null; optionValues: Record<string, string>; isDefault: boolean; status: 'ACTIVE' | 'INACTIVE'; printNotes: string };
type ProductTab = 'info' | 'variants' | 'media';
const tabs: ReadonlyArray<{ id: ProductTab; title: string; description: string }> = [
  { id: 'info', title: 'Thông tin', description: 'Mẫu thiết kế, mô tả và danh mục' },
  { id: 'variants', title: 'Biến thể và giá', description: 'Phôi, SKU, giá và trạng thái' },
  { id: 'media', title: 'Ảnh', description: 'Ảnh sản phẩm và hình tham khảo' },
];
const validTabs = new Set<ProductTab>(tabs.map(({ id }) => id));
const defaultForm: FormValues = { productTypeId: '', name: '', slug: '', description: '' };
const numberFormat = new Intl.NumberFormat('vi-VN');
const emptyVariant = (isDefault: boolean, key: string): VariantDraft => ({ key, sku: '', price: '', inventoryItemId: null, blank: null, optionValues: {}, isDefault, status: 'ACTIVE', printNotes: '' });
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

export function suggestVariantSku(productSlug: string, inventoryCode: string): string {
  const clean = (value: string) => value.replace(/[đĐ]/g, 'D').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const productPart = clean(productSlug).slice(0, 32).replace(/-+$/g, '') || 'PRODUCT';
  const inventoryPart = clean(inventoryCode).slice(0, 48).replace(/-+$/g, '') || 'VARIANT';
  return `${productPart}-${inventoryPart}`.slice(0, 100).replace(/-+$/g, '');
}

function uniqueSkuSuggestion(base: string, used: Set<string>): string {
  let suggestion = base;
  let suffix = 2;
  while (used.has(suggestion.toLocaleUpperCase())) {
    const suffixText = `-${suffix++}`;
    suggestion = `${base.slice(0, 100 - suffixText.length).replace(/-+$/g, '')}${suffixText}`;
  }
  return suggestion;
}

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

export function ProductEditor({ productId, initialTab = 'info' }: Readonly<{ productId?: string; initialTab?: ProductTab }>) {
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
  const [activeTab, setActiveTab] = useState<ProductTab>(validTabs.has(initialTab) ? initialTab : 'info');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [replacementIndex, setReplacementIndex] = useState<number | null>(null);
  const [selectedVariantKeys, setSelectedVariantKeys] = useState<string[]>([]);
  const [bulkPrice, setBulkPrice] = useState('');
  const [bulkStatus, setBulkStatus] = useState<'UNCHANGED' | VariantDraft['status']>('UNCHANGED');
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
  const { register, handleSubmit, reset, setValue, watch, formState: { errors, isDirty } } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: defaultForm });
  const productTypeId = watch('productTypeId');
  const savedStatus = detail?.product.status ?? 'DRAFT';
  const hasUnsavedChanges = isDirty || dirtyExtra;
  const activeType = useMemo(() => types.find((type) => type.id === productTypeId) ?? null, [productTypeId, types]);
  const allRules = useMemo(() => rulesFor(activeType), [activeType]);
  const descriptiveFields = useMemo(() => allRules.filter((rule) => rule.roles.includes('descriptive') && !rule.roles.includes('stock_identity')).flatMap((rule) => {
    const definition = definitions.find((item) => item.code === rule.code);
    return definition ? [{ rule, definition }] : [];
  }), [allRules, definitions]);
  const inventoryAttributes = useMemo(() => allRules.filter((rule) => rule.roles.includes('stock_identity')).flatMap((rule) => {
    const definition = definitions.find((item) => item.code === rule.code);
    return definition ? [definition] : [];
  }), [allRules, definitions]);
  const missingMetadataCodes = allRules.filter(({ code, roles }) => roles.includes('descriptive') && !roles.includes('stock_identity') && !definitions.some((item) => item.code === code)).map(({ code }) => code);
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
      async () => { let page = 1; let pages: number; do { const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page, pageSize: 100, includeInactive: true } } }); if (result.error) throw new Error(result.error.detail ?? 'Không tải được loại sản phẩm.'); allTypes.push(...result.data.data); pages = result.data.meta.totalPages; page += 1; } while (page <= pages); },
      async () => { let page = 1; let pages: number; do { const result = await api.GET('/api/v1/admin/catalog/categories', { params: { query: { page, pageSize: 100, includeInactive: true } } }); if (result.error) throw new Error(result.error.detail ?? 'Không tải được danh mục.'); allCategories.push(...result.data.data); pages = result.data.meta.totalPages; page += 1; } while (page <= pages); },
      async () => { let page = 1; let pages: number; do { const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true } } }); if (result.error) throw new Error(result.error.detail ?? 'Không tải được thuộc tính.'); allDefinitions.push(...result.data.data); pages = result.data.meta.totalPages; page += 1; } while (page <= pages); },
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
      key: variant.id, id: variant.id, sku: variant.sku, price: variant.price, optionValues: variant.optionValues,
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
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const editorPath = window.location.pathname;
    const guardToken = `${editorPath}:${Date.now()}:${Math.random()}`;
    const guardState = () => ({
      ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}),
      __podProductEditorGuard: guardToken,
    });
    window.history.pushState(guardState(), '', window.location.href);
    let allowPopstate = false;
    const onPopState = () => {
      if (allowPopstate) return;
      if (!window.confirm('Có thay đổi chưa lưu. Rời trang và bỏ các thay đổi?')) {
        window.history.pushState(guardState(), '', window.location.href);
        return;
      }
      allowPopstate = true;
      window.history.back();
    };
    window.addEventListener('popstate', onPopState, true);
    return () => {
      window.removeEventListener('popstate', onPopState, true);
      const currentState = window.history.state as { __podProductEditorGuard?: string } | null;
      if (!allowPopstate && window.location.pathname === editorPath && currentState?.__podProductEditorGuard === guardToken) {
        window.history.back();
      }
    };
  }, [hasUnsavedChanges]);
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onInternalNavigation = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
      if (!window.confirm('Có thay đổi chưa lưu. Rời trang và bỏ các thay đổi?')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener('click', onInternalNavigation, true);
    return () => document.removeEventListener('click', onInternalNavigation, true);
  }, [hasUnsavedChanges]);

  function setVariantField(index: number, patch: Partial<VariantDraft>) {
    setVariants((current) => current.map((variant, row) => row === index ? { ...variant, ...patch } : variant));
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
    if (variant.status === 'ACTIVE' && variant.blank && variant.blank.status !== 'ACTIVE') { setIssues((current) => [...current, `Phôi của ${variant.sku} đã tạm dừng. Tạm dừng biến thể hoặc chọn phôi đang dùng.`]); return null; }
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
    if (new Set(combos).size !== combos.length) { setIssues(['Hai biến thể có cùng tổ hợp thuộc tính khách chọn. Chọn phôi khác hoặc giữ một biến thể.']); return null; }
    if (variants.filter((variant) => variant.isDefault && variant.status === 'ACTIVE').length > 1) { setIssues(['Chỉ có thể chọn một biến thể mặc định đang hoạt động.']); return null; }
    if (activeType?.defaultMetadata.schemaVersion === 1 && variants.some((variant) => !variant.id)) { setIssues(['Cấu hình cũ chưa hỗ trợ thêm biến thể. Hãy rà soát và nâng cấp cấu hình trước.']); return null; }
    return result;
  }

  async function save(values: FormValues) {
    setIssues([]); setError('');
    const fieldIssues = buildMetadata();
    if (fieldIssues.issues.length > 0) { setIssues(fieldIssues.issues); setActiveTab('info'); return; }
    if (missingMetadataCodes.length > 0) { setIssues([`Thiếu định nghĩa Metadata: ${missingMetadataCodes.join(', ')}.`]); setActiveTab('info'); return; }
    if (activeType?.defaultMetadata.schemaVersion !== 2 && !productId) { setIssues(['Sản phẩm mới cần loại sản phẩm có cấu hình phôi mới. Hãy cấu hình loại trước.']); setActiveTab('info'); return; }
    if (primaryCategoryId && !selectedCategories.includes(primaryCategoryId)) { setIssues(['Danh mục chính phải nằm trong danh sách danh mục đã chọn.']); setActiveTab('info'); return; }
    if (primaryCategoryId && categories.find((category) => category.id === primaryCategoryId)?.status === 'INACTIVE') { setIssues(['Chọn danh mục đang hoạt động làm danh mục chính.']); setActiveTab('info'); return; }
    const variantsPayload = validateVariantRows();
    if (!variantsPayload) { if (variants.length) setActiveTab('variants'); return; }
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
      setBusy(false); router.push(`/products/${newId}/edit?tab=${activeTab}`); router.refresh(); return;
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

  if (loading) return <div role="status" className="mx-auto max-w-6xl animate-pulse rounded-2xl border border-line bg-white p-7 text-sm text-muted">Đang tải Catalog và sản phẩm…</div>;
  if (productId && error && !detail) return <section className="mx-auto max-w-6xl rounded-2xl border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được sản phẩm</h1><p role="alert" className="mt-2 text-sm text-danger-secondary">{error}</p><Link href="/products" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Về danh sách sản phẩm</Link></section>;
  const beforeSubmit = handleSubmit((values) => void save(values));
  const duplicateSku = variants.some((variant,index) => variants.slice(index+1).some((other) => other.sku.trim() && other.sku.trim().toUpperCase() === variant.sku.trim().toUpperCase()));
  const pickerInitialSelection = replacementIndex === null ? [] : [variants[replacementIndex]?.blank ?? (variants[replacementIndex]?.inventoryItemId ? inventoryById[variants[replacementIndex].inventoryItemId!] ?? null : null)].filter((item): item is InventoryItem => Boolean(item));
  const pickerExcludedIds = variants.flatMap((variant,index) => index !== replacementIndex && variant.inventoryItemId ? [variant.inventoryItemId] : []);
  const allKeys = variants.map((variant) => variant.key);
  const allSelected = allKeys.length > 0 && allKeys.every((key) => selectedVariantKeys.includes(key));

  function openPicker(index: number | null) { setReplacementIndex(index); setPickerOpen(true); }
  function applyPickedItems(items: InventoryItem[]) {
    if (replacementIndex !== null) {
      const item = items[0];
      if (item) { setInventoryById((current) => ({ ...current,[item.id]:item })); setVariantField(replacementIndex,{inventoryItemId:item.id,blank:item}); }
      setReplacementIndex(null); return;
    }
    setInventoryById((current) => ({...current,...Object.fromEntries(items.map((item) => [item.id,item]))}));
    setVariants((current) => {
      const existing = new Set(current.flatMap((variant) => variant.inventoryItemId ? [variant.inventoryItemId] : []));
      let hasDefault = current.some((variant) => variant.isDefault && variant.status === 'ACTIVE');
      const additions = items.filter((item) => !existing.has(item.id)).map((item) => {
        const next = {...emptyVariant(!hasDefault,'draft:'+item.id),inventoryItemId:item.id,blank:item};
        if (next.isDefault) hasDefault = true;
        return next;
      });
      return [...current,...additions];
    });
    setDirtyExtra(true);
  }
  function applyBulkChanges() {
    const price = bulkPrice.trim();
    if (price && !/^(0|[1-9]\\d{0,15})(?:\\.0{1,2})?$/.test(price)) { setIssues(['Giá áp dụng hàng loạt phải là số VND không âm.']); return; }
    if (!price && bulkStatus === 'UNCHANGED') { setIssues(['Nhập giá mới hoặc chọn trạng thái cần áp dụng.']); return; }
    const selected = new Set(selectedVariantKeys);
    setVariants((current) => current.map((variant) => {
      if (!selected.has(variant.key)) return variant;
      const status = bulkStatus === 'UNCHANGED' ? variant.status : bulkStatus;
      return {...variant,...(price ? {price} : {}),...(bulkStatus !== 'UNCHANGED' ? {status} : {}),...(status === 'INACTIVE' ? {isDefault:false} : {})};
    }));
    setSelectedVariantKeys([]); setBulkPrice(''); setBulkStatus('UNCHANGED'); setDirtyExtra(true); setIssues([]);
  }

  function skuSuggestionFor(variant: VariantDraft, index: number): string {
    const item = variant.blank ?? (variant.inventoryItemId ? inventoryById[variant.inventoryItemId] : null);
    const base = suggestVariantSku(watch('slug') || watch('name'), item?.code ?? `variant-${index + 1}`);
    const used = new Set(variants.filter((entry) => entry.key !== variant.key && entry.sku.trim()).map((entry) => entry.sku.trim().toLocaleUpperCase()));
    return uniqueSkuSuggestion(base, used);
  }

  function applyBulkSkuSuggestions() {
    const selected = new Set(selectedVariantKeys);
    if (selected.size === 0) return;
    const productName = watch('slug') || watch('name');
    const used = new Set(variants.filter((variant) => !selected.has(variant.key) && variant.sku.trim()).map((variant) => variant.sku.trim().toLocaleUpperCase()));
    setVariants((current) => current.map((variant, index) => {
      if (!selected.has(variant.key)) return variant;
      const item = variant.blank ?? (variant.inventoryItemId ? inventoryById[variant.inventoryItemId] : null);
      const base = suggestVariantSku(productName, item?.code ?? `variant-${index + 1}`);
      const sku = uniqueSkuSuggestion(base, used);
      used.add(sku.toLocaleUpperCase());
      return { ...variant, sku };
    }));
    setDirtyExtra(true);
  }

  function requestLeaveEditor() {
    if (hasUnsavedChanges && !window.confirm('Có thay đổi chưa lưu. Rời trang và bỏ các thay đổi?')) return;
    router.push('/products');
  }

  if (loading) return <div role="status" className="border border-line bg-white p-7 text-sm text-muted">Đang tải Catalog và sản phẩm…</div>;
  if (productId && error && !detail) return <section className="border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được sản phẩm</h1><p role="alert" className="mt-2 text-sm">{error}</p><Link href="/products" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Về danh sách sản phẩm</Link></section>;

  return <div className="w-full">
    <header className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between"><div><button type="button" onClick={requestLeaveEditor} className="min-h-8 text-xs font-semibold text-vivid-cobalt">← Danh sách sản phẩm</button><h1 className="mt-3 text-2xl font-semibold">{productId ? detail?.product.name ?? 'Chỉnh sửa sản phẩm' : 'Tạo sản phẩm'}</h1></div>{productId && <span className="border border-line bg-white px-3 py-2 text-xs font-semibold">{savedStatus === 'ACTIVE' ? 'Đang bán' : savedStatus === 'ARCHIVED' ? 'Đã lưu trữ' : 'Bản nháp'}</span>}</header>
    {error && <div role="alert" className="mt-4 border-l-2 border-vibrant-coral bg-ice-white px-4 py-3 text-sm">{error}{stale && <button type="button" onClick={() => void load()} className="ml-3 font-semibold text-vivid-cobalt underline">Tải phiên bản mới</button>}</div>}
    {issues.length > 0 && <div role="alert" className="mt-3 border-l-2 border-warning-strong-line bg-warning-soft px-4 py-3"><p className="text-sm font-semibold">Cần xử lý các mục sau</p><ul className="mt-2 list-disc pl-5 text-sm">{issues.map((issue,index) => <li key={String(index)+issue}>{issue}</li>)}</ul></div>}
    <nav aria-label="Khu vực chỉnh sửa sản phẩm" className="mt-5 flex overflow-x-auto border-b border-line">{tabs.map((tab) => <button key={tab.id} type="button" aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => {setActiveTab(tab.id);setIssues([]);}} className={'min-h-12 shrink-0 border-b-2 px-4 text-sm font-semibold '+(activeTab===tab.id?'border-vivid-cobalt text-vivid-cobalt':'border-transparent text-muted hover:text-deep-ink')}>{tab.title}</button>)}</nav>
    <form onSubmit={(event) => void beforeSubmit(event)} className="mt-5">
      {activeTab === 'info' && <div className="space-y-6">
        <section className="border-b border-line bg-white pb-6"><SectionTitle title="Mẫu thiết kế" />
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div><label htmlFor="product-name" className="mb-1 block text-sm font-medium">Tên sản phẩm *</label><input id="product-name" {...register('name',{onChange:(event)=>{if(autoSlug)setValue('slug',slugify(event.target.value),{shouldDirty:true});}})} className={inputClass} aria-invalid={Boolean(errors.name)} />{errors.name&&<FieldError>{errors.name.message}</FieldError>}</div>
            <div><label htmlFor="product-slug" className="mb-1 block text-sm font-medium">Slug *</label><input id="product-slug" {...register('slug',{onChange:()=>setAutoSlug(false)})} className={inputClass+' font-mono'} aria-invalid={Boolean(errors.slug)} />{errors.slug&&<FieldError>{errors.slug.message}</FieldError>}</div>
            <div><label htmlFor="product-type" className="mb-1 block text-sm font-medium">Loại sản phẩm *</label><select id="product-type" disabled={Boolean(productId)} {...register('productTypeId')} className={inputClass}><option value="">Chọn loại sản phẩm</option>{types.map((type)=><option key={type.id} value={type.id} disabled={!type.isActive}>{type.name}{!type.isActive?' · tạm dừng':''}{type.defaultMetadata.schemaVersion!==2?' · cấu hình cũ':''}</option>)}</select>{errors.productTypeId&&<FieldError>{errors.productTypeId.message}</FieldError>}{activeType?.defaultMetadata.schemaVersion===1&&<p className="mt-2 bg-warning-soft p-3 text-xs">Cấu hình cũ được giữ nguyên; chưa thể thêm biến thể cho đến khi rà soát xong.</p>}</div>
            <div><label htmlFor="product-description" className="mb-1 block text-sm font-medium">Mô tả</label><textarea id="product-description" rows={4} {...register('description')} className={inputClass+' min-h-28 py-2'} /></div>
          </div>
          <div className="mt-6 border-t border-line pt-5"><SectionTitle title="Đặc điểm thiết kế" />
            {!activeType?<p className="mt-4 text-sm text-muted">Chọn loại sản phẩm để xem thuộc tính mô tả.</p>:missingMetadataCodes.length>0?<p role="alert" className="mt-4 bg-warning-soft p-3 text-sm">Thiếu thuộc tính: {missingMetadataCodes.join(', ')}.</p>:descriptiveFields.length===0?<p className="mt-4 text-sm text-muted">Chưa có thuộc tính mô tả.</p>:<div className="mt-4 grid gap-4 md:grid-cols-2">{descriptiveFields.map(({rule,definition})=><MetadataField key={definition.id} definition={definition} required={rule.required||Boolean(definition.config.required)} value={metadataValues[rule.code]} onChange={(value)=>{setMetadataValues((current)=>{const next={...current};if(value===undefined)delete next[rule.code];else next[rule.code]=value;return next;});setDirtyExtra(true);}} />)}</div>}
          </div>
        </section>
        <section className="border-b border-line bg-white pb-6"><SectionTitle title="Danh mục" />
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center"><label className="sr-only" htmlFor="category-search">Tìm danh mục</label><input id="category-search" type="search" value={categorySearch} onChange={(event)=>setCategorySearch(event.target.value)} className={inputClass+' sm:max-w-sm'} placeholder="Tìm danh mục" /><p className="text-xs text-muted">Đã chọn {selectedCategories.length} · Chính: {categories.find((category)=>category.id===primaryCategoryId)?.name??'Chưa chọn'}</p></div>
          {categories.length===0?<Link href="/categories" className="mt-4 inline-flex text-sm font-semibold text-vivid-cobalt underline">Mở quản lý danh mục</Link>:<>
            <ul className="mt-4 divide-y divide-line border-y border-line xl:hidden" aria-label="Danh mục sản phẩm">{visibleCategories.map((category)=>{const checked=selectedCategories.includes(category.id);return <li key={category.id} className="py-3" style={{marginInlineStart:Math.min(categoryDepth(category,categories),3)*8+'px'}}><div className="flex items-start justify-between gap-3"><label className="flex min-h-10 min-w-0 items-start gap-2"><input type="checkbox" checked={checked} disabled={category.status==='INACTIVE'&&!checked} onChange={(event)=>toggleCategory(category.id,event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-vivid-cobalt" /><span className="min-w-0"><span className="block break-words text-sm font-medium">{category.name}</span><span className="mt-1 block text-xs text-muted">{category.status==='ACTIVE'?'Hiển thị':'Ẩn'}</span></span></label><label className="flex min-h-10 shrink-0 items-center gap-2 text-xs text-muted"><input type="radio" name="primaryCategoryMobile" aria-label={'Chọn '+category.name+' làm chính'} checked={primaryCategoryId===category.id} disabled={!checked||category.status!=='ACTIVE'} onChange={()=>{setPrimaryCategoryId(category.id);setDirtyExtra(true);}} className="h-4 w-4 accent-vivid-cobalt" />Chính</label></div></li>;})}{visibleCategories.length===0&&<li className="py-8 text-center text-sm text-muted">Không tìm thấy danh mục phù hợp.</li>}</ul>
            <div className="mt-4 hidden overflow-x-auto border-y border-line xl:block"><table className="w-full min-w-[500px] text-left text-sm"><thead className="bg-ice-white"><tr><th className="px-3 py-2 text-xs text-muted">Danh mục</th><th className="px-3 py-2 text-xs text-muted">Trạng thái</th><th className="px-3 py-2 text-xs text-muted">Chính</th></tr></thead><tbody className="divide-y divide-line">{visibleCategories.map((category)=>{const checked=selectedCategories.includes(category.id);return <tr key={category.id}><th scope="row" className="px-3 py-3 text-left"><label className="flex items-center gap-2" style={{paddingInlineStart:(categoryDepth(category,categories)*14)+'px'}}><input type="checkbox" checked={checked} disabled={category.status==='INACTIVE'&&!checked} onChange={(event)=>toggleCategory(category.id,event.target.checked)} className="h-4 w-4 accent-vivid-cobalt" />{category.name}</label></th><td className="px-3 py-3 text-xs text-muted">{category.status==='ACTIVE'?'Hiển thị':'Ẩn'}</td><td className="px-3 py-3"><input type="radio" name="primaryCategoryDesktop" aria-label={'Chọn '+category.name+' làm chính'} checked={primaryCategoryId===category.id} disabled={!checked||category.status!=='ACTIVE'} onChange={()=>{setPrimaryCategoryId(category.id);setDirtyExtra(true);}} className="h-4 w-4 accent-vivid-cobalt" /></td></tr>;})}{visibleCategories.length===0&&<tr><td colSpan={3} className="px-3 py-8 text-center text-sm text-muted">Không tìm thấy danh mục phù hợp.</td></tr>}</tbody></table></div>
          </>}
        </section>
        {productId&&<section className="border-b border-line bg-white pb-6"><SectionTitle title="Checklist sản phẩm" />
          {checklist?checklist.publishable?<p className="mt-4 bg-success-tint p-3 text-sm">Sản phẩm đáp ứng điều kiện xuất bản.</p>:<ul className="mt-4 list-disc space-y-1 pl-5 text-sm">{checklist.violations.map((issue)=><li key={issue}>{issue}</li>)}</ul>:<p className="mt-4 text-sm text-muted">Đang kiểm tra…</p>}
          {savedStatus!=='ARCHIVED'&&<div className="mt-4 flex flex-wrap gap-2">{savedStatus==='DRAFT'&&<button type="button" disabled={busy||hasUnsavedChanges||!checklist?.publishable} onClick={()=>setConfirmAction('publish')} className="min-h-10 bg-success-strong px-4 text-sm font-semibold text-white disabled:opacity-45">Xuất bản</button>}{savedStatus==='ACTIVE'&&<button type="button" disabled={busy||hasUnsavedChanges} onClick={()=>setConfirmAction('unpublish')} className="min-h-10 border border-line px-4 text-sm font-semibold">Gỡ bán</button>}<button type="button" disabled={busy||hasUnsavedChanges} onClick={()=>setConfirmAction('archive')} className="min-h-10 border border-line px-4 text-sm font-semibold text-danger">Lưu trữ</button></div>}
          <AlertDialog.Root open={confirmAction!==null} onOpenChange={(open)=>{if(!open)setConfirmAction(null);}}><AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-40 bg-deep-ink/35" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 border border-line bg-white p-6 shadow-lg"><AlertDialog.Title className="text-lg font-semibold">{confirmAction==='publish'?'Xuất bản sản phẩm?':confirmAction==='unpublish'?'Gỡ sản phẩm khỏi cửa hàng?':'Lưu trữ sản phẩm?'}</AlertDialog.Title><AlertDialog.Description className="mt-2 text-sm text-muted">{confirmAction==='publish'?'Sản phẩm sẽ xuất hiện trong catalog công khai.':confirmAction==='unpublish'?'Sản phẩm sẽ chuyển về bản nháp.':'Sản phẩm sẽ bị ẩn khỏi catalog nhưng vẫn được giữ trong quản trị.'}</AlertDialog.Description><div className="mt-5 flex justify-end gap-2"><AlertDialog.Cancel asChild><button className="min-h-10 border border-line px-3 text-sm">Hủy</button></AlertDialog.Cancel><AlertDialog.Action asChild><button type="button" onClick={(event)=>{event.preventDefault();if(confirmAction)void changeStatus(confirmAction);}} className="min-h-10 bg-vivid-cobalt px-3 text-sm font-semibold text-white">{confirmAction==='publish'?'Xuất bản':confirmAction==='unpublish'?'Gỡ bán':'Lưu trữ'}</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
        </section>}
      </div>}
      {activeTab==='variants'&&<section className="bg-white pb-6">
        <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between"><SectionTitle title="Biến thể và giá" />{activeType?.defaultMetadata.schemaVersion===2&&<button type="button" onClick={()=>openPicker(null)} className="min-h-10 bg-vivid-cobalt px-4 text-sm font-semibold text-white">+ Thêm biến thể</button>}</div>
        {activeType?.defaultMetadata.schemaVersion===1&&<p className="mt-4 bg-warning-soft p-3 text-sm">Cấu hình cũ: giữ nguyên biến thể hiện tại cho đến khi thông số phôi được rà soát.</p>}
        {duplicateSku&&<p role="alert" className="mt-4 bg-warning-soft p-3 text-sm">SKU bị trùng trong danh sách.</p>}
        {selectedVariantKeys.length>0&&<section aria-label="Cập nhật hàng loạt" className="mt-4 border-y border-line bg-ice-white py-3"><div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><p className="self-center text-sm font-semibold">Đã chọn {selectedVariantKeys.length} biến thể</p><div><label htmlFor="bulk-price" className="mb-1 block text-xs font-semibold">Giá mới · VND</label><input id="bulk-price" value={bulkPrice} onChange={(event)=>setBulkPrice(event.target.value)} className={inputClass} placeholder="Để trống để giữ giá" /></div><div className="flex flex-wrap gap-2"><select aria-label="Trạng thái hàng loạt" value={bulkStatus} onChange={(event)=>setBulkStatus(event.target.value as typeof bulkStatus)} className={inputClass+' min-w-0 flex-1 self-end'}><option value="UNCHANGED">Giữ trạng thái</option><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Tạm dừng</option></select><button type="button" onClick={applyBulkSkuSuggestions} className="min-h-11 self-end border border-line px-3 text-xs font-semibold">Gợi ý SKU</button><button type="button" onClick={applyBulkChanges} className="min-h-11 self-end bg-deep-ink px-4 text-sm font-semibold text-white">Áp dụng</button></div></div></section>}

        <div className="mt-3 space-y-3 xl:hidden" aria-label="Danh sách biến thể">
          {variants.map((variant, index) => <article key={variant.key} className="border-b border-line py-4">
            <div className="flex items-start gap-3">
              <input type="checkbox" aria-label={'Chọn biến thể ' + String(index + 1)} checked={selectedVariantKeys.includes(variant.key)} onChange={(event) => setSelectedVariantKeys((current) => event.target.checked ? [...current, variant.key] : current.filter((key) => key !== variant.key))} className="mt-1 h-4 w-4 accent-vivid-cobalt" />
              <div className="min-w-0 flex-1"><h3 className="break-words font-semibold">{variant.blank?.name ?? (variant.inventoryItemId ? 'Đang tải thông tin phôi…' : 'Chưa liên kết phôi')}</h3><p className="mt-1 break-all font-mono text-xs text-muted">{variant.blank?.code ?? '—'}{variant.blank ? ' · ' + numberFormat.format(variant.blank.availableQty) + ' ' + (variant.blank.unit === 'piece' ? 'cái' : variant.blank.unit) + ' khả dụng' : ''}</p>
                {variant.blank && customerRules.length > 0 && <p className="mt-2 text-xs"><span className="text-muted">Khách chọn: </span>{customerRules.map((rule) => (definitions.find((item) => item.code === rule.code)?.name ?? rule.code) + ': ' + valueLabel(definitions.find((item) => item.code === rule.code), variant.blank?.specifications[rule.code])).join(' · ')}</p>}
                {activeType?.defaultMetadata.schemaVersion === 1 && <p className="mt-1 text-xs text-muted">{Object.entries(variant.optionValues).map(([code, value]) => (definitions.find((item) => item.code === code)?.name ?? code) + ': ' + value).join(' · ')}</p>}
              </div>
            </div>
            {inventoryAttributes.length > 0 && <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-y border-line py-3 text-xs">{inventoryAttributes.map((attribute) => <div key={attribute.id}><dt className="text-muted">{attribute.name}</dt><dd className="mt-0.5 break-words font-medium">{variant.blank ? valueLabel(attribute, variant.blank.specifications[attribute.code]) || '—' : '—'}</dd></div>)}</dl>}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><div className="mb-1 flex items-center justify-between gap-2"><label className="block text-xs font-semibold" htmlFor={'variant-sku-mobile-' + String(index)}>SKU</label><button type="button" onClick={() => setVariantField(index, { sku: skuSuggestionFor(variant, index) })} aria-label={'Gợi ý SKU cho biến thể ' + String(index + 1)} className="min-h-8 px-2 text-xs font-semibold text-vivid-cobalt">Gợi ý</button></div><input id={'variant-sku-mobile-' + String(index)} value={variant.sku} onChange={(event) => setVariantField(index, { sku: event.target.value })} className={inputClass + ' font-mono'} autoComplete="off" /></div>
              <div><label className="mb-1 block text-xs font-semibold" htmlFor={'variant-price-mobile-' + String(index)}>Giá · VND</label><input id={'variant-price-mobile-' + String(index)} value={variant.price} onChange={(event) => setVariantField(index, { price: event.target.value })} className={inputClass + ' tabular-nums'} inputMode="decimal" /></div>
              <div><label className="mb-1 block text-xs font-semibold" htmlFor={'variant-status-mobile-' + String(index)}>Trạng thái</label><select id={'variant-status-mobile-' + String(index)} value={variant.status} onChange={(event) => setVariantField(index, { status: event.target.value as VariantDraft['status'], ...(event.target.value === 'INACTIVE' ? { isDefault: false } : {}) })} className={inputClass}><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Tạm dừng</option></select></div>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="defaultVariantMobile" checked={variant.isDefault} disabled={variant.status !== 'ACTIVE'} onChange={() => { setVariants((current) => current.map((item) => ({ ...item, isDefault: item.key === variant.key }))); setDirtyExtra(true); }} className="h-4 w-4 accent-vivid-cobalt" />Biến thể mặc định</label>
            </div>
            <details className="mt-3"><summary className="min-h-9 cursor-pointer text-xs font-semibold text-vivid-cobalt">Ghi chú nội bộ</summary><label className="sr-only" htmlFor={'variant-note-mobile-' + String(index)}>Ghi chú nội bộ</label><textarea id={'variant-note-mobile-' + String(index)} rows={2} value={variant.printNotes} onChange={(event) => setVariantField(index, { printNotes: event.target.value })} className={inputClass + ' mt-2 py-2'} /></details>
            <div className="mt-2 flex flex-wrap gap-2">{activeType?.defaultMetadata.schemaVersion === 2 && <button type="button" onClick={() => openPicker(index)} className="min-h-10 px-2 text-sm font-semibold text-vivid-cobalt">{variant.inventoryItemId ? 'Thay phôi' : 'Chọn phôi'}</button>}{!variant.id && <button type="button" onClick={() => { setVariants((current) => current.filter((item) => item.key !== variant.key)); setSelectedVariantKeys((current) => current.filter((key) => key !== variant.key)); setDirtyExtra(true); }} className="min-h-10 px-2 text-sm font-semibold text-danger">Xóa dòng</button>}</div>
          </article>)}
          {variants.length === 0 && <div className="py-10 text-center"><p className="font-semibold">Chưa có biến thể</p><p className="mt-1 text-sm text-muted">Chọn phôi đang sử dụng.</p></div>}
        </div>
        <div className="mt-3 hidden overflow-x-auto border-y border-line xl:block"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-ice-white text-xs text-muted"><tr><th className="px-3 py-3"><input type="checkbox" aria-label="Chọn tất cả biến thể" checked={allSelected} onChange={(event) => setSelectedVariantKeys(event.target.checked ? allKeys : [])} className="h-4 w-4 accent-vivid-cobalt" /></th><th className="px-3 py-3">Phôi</th>{inventoryAttributes.map((attribute) => <th key={attribute.id} className="px-3 py-3">{attribute.name}</th>)}<th className="px-3 py-3">SKU</th><th className="px-3 py-3">Giá · VND</th><th className="px-3 py-3">Trạng thái</th><th className="px-3 py-3">Mặc định</th><th className="px-3 py-3">Ghi chú nội bộ</th><th className="px-3 py-3">Thao tác</th></tr></thead><tbody className="divide-y divide-line">
        {variants.map((variant, index) => <tr key={variant.key} className="align-top hover:bg-ice-white/40"><td className="px-3 py-3"><input type="checkbox" aria-label={'Chọn biến thể ' + String(index + 1)} checked={selectedVariantKeys.includes(variant.key)} onChange={(event) => setSelectedVariantKeys((current) => event.target.checked ? [...current, variant.key] : current.filter((key) => key !== variant.key))} className="mt-2 h-4 w-4 accent-vivid-cobalt" /></td><th scope="row" className="min-w-44 px-3 py-3 text-left"><p className="font-semibold">{variant.blank?.name ?? (variant.inventoryItemId ? 'Đang tải thông tin phôi…' : 'Chưa liên kết phôi')}</p><p className="font-mono text-xs text-muted">{variant.blank?.code ?? '—'}{variant.blank ? ' · ' + numberFormat.format(variant.blank.availableQty) + ' ' + (variant.blank.unit === 'piece' ? 'cái' : variant.blank.unit) + ' khả dụng' : ''}</p>{variant.blank && customerRules.length > 0 && <p className="mt-1 text-xs"><span className="text-muted">Khách chọn: </span>{customerRules.map((rule) => (definitions.find((item) => item.code === rule.code)?.name ?? rule.code) + ': ' + valueLabel(definitions.find((item) => item.code === rule.code), variant.blank?.specifications[rule.code])).join(' · ')}</p>}{activeType?.defaultMetadata.schemaVersion === 1 && <p className="text-xs text-muted">{Object.entries(variant.optionValues).map(([code, value]) => (definitions.find((item) => item.code === code)?.name ?? code) + ': ' + value).join(' · ')}</p>}</th>
        {inventoryAttributes.map((attribute) => <td key={attribute.id} className="px-3 py-3">{variant.blank ? valueLabel(attribute, variant.blank.specifications[attribute.code]) || '—' : '—'}</td>)}
        <td className="px-3 py-3"><label className="sr-only" htmlFor={'variant-sku-' + String(index)}>SKU biến thể</label><div className="flex min-w-44 items-center gap-1"><input id={'variant-sku-' + String(index)} value={variant.sku} onChange={(event) => setVariantField(index, { sku: event.target.value })} className={inputClass + ' min-w-28 font-mono'} autoComplete="off" /><button type="button" onClick={() => setVariantField(index, { sku: skuSuggestionFor(variant, index) })} aria-label={'Gợi ý SKU cho biến thể ' + String(index + 1)} className="min-h-11 px-2 text-xs font-semibold text-vivid-cobalt">Gợi ý</button></div></td><td className="px-3 py-3"><label className="sr-only" htmlFor={'variant-price-' + String(index)}>Giá biến thể bằng VND</label><input id={'variant-price-' + String(index)} value={variant.price} onChange={(event) => setVariantField(index, { price: event.target.value })} className={inputClass + ' min-w-24 tabular-nums'} inputMode="decimal" /></td>
        <td className="px-3 py-3"><label className="sr-only" htmlFor={'variant-status-' + String(index)}>Trạng thái biến thể</label><select id={'variant-status-' + String(index)} value={variant.status} onChange={(event) => setVariantField(index, { status: event.target.value as VariantDraft['status'], ...(event.target.value === 'INACTIVE' ? { isDefault: false } : {}) })} className={inputClass + ' min-w-28'}><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Tạm dừng</option></select></td>
        <td className="px-3 py-3"><label className="flex min-h-11 items-center gap-2 text-xs"><input type="radio" name="defaultVariantDesktop" checked={variant.isDefault} disabled={variant.status !== 'ACTIVE'} onChange={() => { setVariants((current) => current.map((item) => ({ ...item, isDefault: item.key === variant.key }))); setDirtyExtra(true); }} className="h-4 w-4 accent-vivid-cobalt" />Mặc định</label></td><td className="px-3 py-3"><label className="sr-only" htmlFor={'variant-note-' + String(index)}>Ghi chú nội bộ</label><textarea id={'variant-note-' + String(index)} rows={2} value={variant.printNotes} onChange={(event) => setVariantField(index, { printNotes: event.target.value })} className={inputClass + ' min-w-32 py-2'} /></td>
        <td className="px-3 py-3"><div className="flex flex-col items-start">{activeType?.defaultMetadata.schemaVersion === 2 && <button type="button" onClick={() => openPicker(index)} className="min-h-9 px-2 text-xs font-semibold text-vivid-cobalt">{variant.inventoryItemId ? 'Thay phôi' : 'Chọn phôi'}</button>}{!variant.id && <button type="button" onClick={() => { setVariants((current) => current.filter((item) => item.key !== variant.key)); setSelectedVariantKeys((current) => current.filter((key) => key !== variant.key)); setDirtyExtra(true); }} className="min-h-9 px-2 text-xs font-semibold text-danger">Xóa dòng</button>}</div></td></tr>)}
        {variants.length === 0 && <tr><td colSpan={inventoryAttributes.length + 9} className="px-4 py-12 text-center"><p className="font-semibold">Chưa có biến thể</p><p className="mt-1 text-sm text-muted">Chọn phôi đang sử dụng.</p></td></tr>}</tbody></table></div>

      </section>}
      {activeTab==='media'&&<section className="bg-white pb-6"><SectionTitle title="Ảnh và hình tham khảo" />{productId&&detail?<div className="mt-5"><ProductMediaManager productId={productId} variants={detail.variants.map((variant)=>({id:variant.id,sku:variant.sku}))} /></div>:<div className="mt-5 border border-dashed border-line bg-ice-white p-5"><p className="font-semibold">Lưu bản nháp để quản lý ảnh</p><p className="mt-1 text-sm text-muted">Mã sản phẩm chỉ được tạo khi bạn lưu lần đầu.</p></div>}</section>}
      <div className="mt-6 flex flex-col gap-3 border-t border-line bg-white py-3 sm:flex-row sm:items-center sm:justify-between">{hasUnsavedChanges&&<p className="text-xs text-muted">Có thay đổi chưa lưu.</p>}<div className="flex justify-end gap-2"><button type="button" onClick={requestLeaveEditor} className="inline-flex min-h-10 items-center border border-line px-4 text-sm font-semibold">Hủy</button><button type="submit" disabled={busy} className="min-h-11 bg-vivid-cobalt px-5 text-sm font-semibold text-white disabled:opacity-50">{busy?'Đang lưu…':productId?'Lưu thay đổi':'Tạo bản nháp'}</button></div></div>
    </form>
    <InventoryPicker open={pickerOpen} productTypeId={productTypeId||''} productTypeName={activeType?.name??'Chưa chọn'} attributes={inventoryAttributes} initialSelected={pickerInitialSelection} excludedIds={pickerExcludedIds} mode={replacementIndex===null?'multiple':'single'} onClose={()=>setPickerOpen(false)} onConfirm={applyPickedItems} />
  </div>;
}

function SectionTitle({ title }: { title: string }) { return <h2 className="text-lg font-semibold">{title}</h2>; }
function FieldError({ children }: { children?: React.ReactNode }) { return <p className="mt-1 text-xs text-danger">{children}</p>; }
function MetadataField({ definition, value, required, onChange }: { definition: MetadataItem; value: MetadataValue | undefined; required: boolean; onChange: (value: MetadataValue | undefined) => void }) {
  const config = definition.config;
  const label = `${definition.name}${required ? ' *' : ''}${config.unit ? ` (${config.unit})` : ''}`;
  const id = `product-metadata-${definition.code}`;
  if (definition.dataType === 'boolean') return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><select id={id} value={typeof value === 'boolean' ? String(value) : ''} onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value === 'true')} className={inputClass}><option value="">Chọn…</option><option value="true">Có</option><option value="false">Không</option></select></div>;
  if (definition.dataType === 'select') return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><select id={id} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value || undefined)} className={inputClass}><option value="">Chọn…</option>{(config.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>;
  if (definition.dataType === 'multi_select') { const selected = Array.isArray(value) ? value : []; return <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 text-sm font-medium">{label}</legend><div className="space-y-2">{(config.options ?? []).map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(option.value)} onChange={(event) => { const next = event.target.checked ? [...selected, option.value] : selected.filter((entry) => entry !== option.value); onChange(next.length ? next : undefined); }} className="h-4 w-4 accent-vivid-cobalt" />{option.label}</label>)}</div></fieldset>; }
  const inputValue = typeof value === 'string' || typeof value === 'number' ? value : '';
  return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><input id={id} type={definition.dataType === 'number' ? 'number' : 'text'} step={definition.dataType === 'number' ? config.step ?? (config.precision !== undefined ? 1 / 10 ** config.precision : 'any') : undefined} min={definition.dataType === 'number' ? config.min : undefined} max={definition.dataType === 'number' ? config.max : undefined} minLength={definition.dataType === 'text' ? config.minLength : undefined} maxLength={definition.dataType === 'text' ? config.maxLength : undefined} value={inputValue} onChange={(event) => { const raw = event.target.value; onChange(raw === '' ? undefined : definition.dataType === 'number' ? Number(raw) : raw); }} className={inputClass} /></div>;
}
