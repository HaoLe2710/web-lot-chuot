'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { InventoryDetail, InventoryIdentityCheck, InventoryIdentityCheckResult, InventoryItemInput, InventoryItemPatch, MetadataItem, ProductTypeItem } from '@pod/global';
import { api } from '@/lib/api';

const schema = z.object({
  code: z.string().trim().min(2, 'Nhập mã phôi.').max(120).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/, 'Dùng chữ cái, số và dấu gạch nối.'),
  name: z.string().trim().min(1, 'Nhập tên phôi.').max(240),
  productTypeId: z.string(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});
type FormValues = z.infer<typeof schema>;
type MetadataValue = string | number | boolean | string[];
type MetadataValues = Record<string, MetadataValue>;
type TypeRule = { code: string; required: boolean; roles: string[] };
const defaults: FormValues = { code: '', name: '', productTypeId: '', status: 'ACTIVE' };
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function rulesFor(type: ProductTypeItem | null): TypeRule[] {
  if (!type) return [];
  return type.defaultMetadata.schemaVersion === 2
    ? type.defaultMetadata.attributes
    : type.defaultMetadata.fields.map((code) => ({ code, required: false, roles: ['descriptive'] }));
}

function displayValue(value: unknown): string {
  if (value === null) return 'Không có giá trị';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value) && value.every((entry) => ['string', 'number', 'boolean'].includes(typeof entry))) return value.join(', ');
  return 'Giá trị phức tạp — cần xem xét thủ công';
}

function validValue(value: MetadataValue | undefined): boolean {
  return value !== undefined && value !== '' && (!Array.isArray(value) || value.length > 0);
}

function formatMetadataValue(definition: MetadataItem, value: MetadataValue | undefined): string {
  if (!validValue(value)) return 'Chưa chọn';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (Array.isArray(value)) return value.join(', ');
  if (definition.dataType === 'select') return definition.config.options?.find((option) => option.value === value)?.label ?? String(value);
  return String(value);
}

export function InventoryItemForm({ itemId }: Readonly<{ itemId?: string }>) {
  const router = useRouter();
  const [types, setTypes] = useState<ProductTypeItem[]>([]);
  const [metadata, setMetadata] = useState<MetadataItem[]>([]);
  const [detail, setDetail] = useState<InventoryDetail | null>(null);
  const [specifications, setSpecifications] = useState<MetadataValues>({});
  const [legacyMappings, setLegacyMappings] = useState<Record<string, string>>({});
  const [legacyReviewed, setLegacyReviewed] = useState(false);
  const [identity, setIdentity] = useState<InventoryIdentityCheckResult | null>(null);
  const [identityLoading, setIdentityLoading] = useState(false);
  const [loading, setLoading] = useState(Boolean(itemId));
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults });
  const selectedTypeId = watch('productTypeId');
  const selectedType = useMemo(() => types.find((type) => type.id === selectedTypeId) ?? null, [selectedTypeId, types]);
  const typeRules = useMemo(() => rulesFor(selectedType), [selectedType]);
  const fields = useMemo(() => typeRules.flatMap((rule) => {
    const definition = metadata.find((item) => item.code === rule.code);
    return definition ? [{ rule, definition }] : [];
  }), [metadata, typeRules]);
  const missingDefinitions = typeRules.filter((rule) => !metadata.some((item) => item.code === rule.code)).map((rule) => rule.code);
  const legacySource = detail?.item.configurationStatus === 'READY' ? null : detail?.item.legacySpecifications ?? (detail?.item.productTypeId ? null : detail?.item.specifications);
  const legacyKeys = legacySource ? Object.keys(legacySource) : [];
  const isV2 = selectedType?.defaultMetadata.schemaVersion === 2;
  const identityRules = typeRules.filter((rule) => rule.roles.includes('stock_identity'));
  const identityFields = fields.filter(({ rule }) => rule.roles.includes('stock_identity'));
  const completedIdentityCount = identityFields.filter(({ rule }) => validValue(specifications[rule.code])).length;
  const allRequiredProvided = fields.every(({ rule, definition }) => {
    const required = rule.required || definition.config.required;
    return !required || (definition.dataType === 'boolean' ? typeof specifications[rule.code] === 'boolean' : validValue(specifications[rule.code]));
  });
  const identityReady = Boolean(isV2 && identityRules.length > 0 && allRequiredProvided && identityRules.every(({ code }) => validValue(specifications[code])));
  const linkedVariants = detail?.variants ?? [];

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    const allTypes: ProductTypeItem[] = [];
    const allMetadata: MetadataItem[] = [];
    let page = 1;
    let pages: number;
    do {
      const result = await api.GET('/api/v1/admin/catalog/product-types', { params: { query: { page, pageSize: 100, includeInactive: true } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được Product Type.'); setCatalogLoading(false); return false; }
      allTypes.push(...result.data.data); pages = result.data.meta.totalPages; page += 1;
    } while (page <= pages);
    page = 1;
    do {
      const result = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true } } });
      if (result.error) { setError(result.error.detail ?? 'Không tải được định nghĩa thuộc tính.'); setCatalogLoading(false); return false; }
      allMetadata.push(...result.data.data); pages = result.data.meta.totalPages; page += 1;
    } while (page <= pages);
    setTypes(allTypes); setMetadata(allMetadata); setCatalogLoading(false); return true;
  }, []);

  useEffect(() => {
    let active = true;
    void loadCatalog().then(async (ok) => {
      if (!active || !ok || !itemId) { if (active && !itemId) setLoading(false); return; }
      const result = await api.GET('/api/v1/admin/inventory/items/{id}', { params: { path: { id: itemId } } });
      if (!active) return;
      if (result.error) setError(result.error.detail ?? 'Không tải được phôi.');
      else {
        const data = result.data.data;
        setDetail(data);
        reset({ code: data.item.code, name: data.item.name, productTypeId: data.item.productTypeId ?? '', status: data.item.status });
        setSpecifications(data.item.productTypeId ? data.item.specifications as MetadataValues : {});
      }
      setLoading(false);
    }).catch(() => { if (active) { setError('Không kết nối được Catalog hoặc Inventory API.'); setCatalogLoading(false); setLoading(false); } });
    return () => { active = false; };
  }, [itemId, loadCatalog, reset]);

  useEffect(() => {
    setIdentity(null);
    if (!identityReady || !selectedTypeId) return;
    let active = true;
    const timer = setTimeout(() => {
      setIdentityLoading(true);
      const body = { productTypeId: selectedTypeId, specifications, ...(itemId ? { excludeItemId: itemId } : {}) } as unknown as InventoryIdentityCheck;
      void api.POST('/api/v1/admin/inventory/identity-check', { body }).then((result) => {
        if (!active) return;
        if (result.error) setError(result.error.detail ?? 'Không thể kiểm tra cấu hình trùng.');
        else { setIdentity(result.data.data); setError(''); }
        setIdentityLoading(false);
      }).catch(() => { if (active) { setError('Không thể kiểm tra cấu hình trùng lúc này.'); setIdentityLoading(false); } });
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [identityReady, itemId, selectedTypeId, specifications]);

  function updateField(code: string, value: MetadataValue | undefined) {
    setSpecifications((current) => {
      const next = { ...current };
      if (value === undefined) delete next[code]; else next[code] = value;
      return next;
    });
  }

  function changeProductType(nextId: string) {
    setValue('productTypeId', nextId, { shouldDirty: true });
    if (nextId !== detail?.item.productTypeId) setSpecifications({});
    setIdentity(null);
  }

  function mapLegacyField(sourceCode: string, targetCode: string) {
    setLegacyMappings((current) => {
      const next = { ...current };
      if (!targetCode) delete next[sourceCode]; else next[sourceCode] = targetCode;
      return next;
    });
    setLegacyReviewed(true);
    if (!targetCode || !legacySource || !(sourceCode in legacySource)) return;
    const definition = metadata.find((item) => item.code === targetCode);
    const value = legacySource[sourceCode];
    if (!definition || !(typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || (Array.isArray(value) && value.every((entry) => typeof entry === 'string')))) return;
    updateField(targetCode, value as MetadataValue);
  }

  async function save(values: FormValues) {
    setError('');
    const preserveUnmappedLegacy = Boolean(itemId && legacyKeys.length > 0 && !selectedTypeId && detail?.item.configurationStatus !== 'READY');
    const configurationChanged = !itemId || Boolean(selectedTypeId && (
      selectedTypeId !== detail?.item.productTypeId ||
      JSON.stringify(specifications) !== JSON.stringify(detail?.item.specifications) ||
      Object.keys(legacyMappings).length > 0
    ));
    if (!itemId && !selectedTypeId) { setError('Chọn loại sản phẩm trước khi tạo mã phôi.'); return; }
    if (!preserveUnmappedLegacy && !selectedType) { setError('Chọn loại sản phẩm trước khi lưu thông tin phôi.'); return; }
    if (configurationChanged && selectedType?.defaultMetadata.schemaVersion !== 2) { setError('Loại sản phẩm này chưa có cấu hình thông số phôi. Hãy cập nhật trong mục Loại sản phẩm.'); return; }
    if (missingDefinitions.length) { setError(`Thiếu định nghĩa thuộc tính: ${missingDefinitions.join(', ')}. Khôi phục Metadata trước khi lưu.`); return; }
    if (configurationChanged && !identityReady) { setError('Chọn đủ các thông số bắt buộc để nhận diện phôi trước khi lưu.'); return; }
    if (configurationChanged && identityLoading) { setError('Đang kiểm tra phôi trùng thông số; đợi kiểm tra hoàn tất rồi lưu.'); return; }
    if (configurationChanged && identity?.exactMatches?.length) { setError(`Đã có mã phôi cho tổ hợp này (${identity.exactMatches[0]?.code}). Mở phôi đó để dùng chung tồn kho.`); return; }
    if (legacyKeys.length > 0 && !preserveUnmappedLegacy && !legacyReviewed) { setError('Rà soát dữ liệu cũ trước khi lưu. Hãy ánh xạ các trường cần thiết hoặc xác nhận giữ nguyên dữ liệu cũ.'); return; }
    if (Object.values(legacyMappings).some((code) => !code)) { setError('Hoàn tất hoặc bỏ ánh xạ còn dang dở.'); return; }
    setBusy(true);
    const preparedSpecifications = specifications as NonNullable<InventoryItemInput['specifications']>;
    const body = {
      code: values.code.toUpperCase(), name: values.name.trim(), productTypeId: values.productTypeId,
      specifications: preparedSpecifications, unit: 'piece' as const,
    };
    if (itemId) {
      const patch: InventoryItemPatch = {
        code: body.code, name: body.name,
        status: values.status,
        ...(!preserveUnmappedLegacy && configurationChanged ? { productTypeId: body.productTypeId, specifications: preparedSpecifications } : {}),
        ...(Object.keys(legacyMappings).length > 0 ? { legacyFieldMappings: legacyMappings } : {}),
      };
      const result = await api.PATCH('/api/v1/admin/inventory/items/{id}', { params: { path: { id: itemId } }, body: patch });
      if (result.error) { setError(result.error.detail ?? 'Không cập nhật được phôi.'); setBusy(false); return; }
      router.push(`/inventory/${itemId}`); router.refresh(); return;
    }
    const result = await api.POST('/api/v1/admin/inventory/items', { body });
    if (result.error) { setError(result.error.detail ?? 'Không tạo được phôi.'); setBusy(false); return; }
    router.push(`/inventory/${result.data.data.id}`); router.refresh();
  }

  if (loading || catalogLoading) return <div role="status" className="mx-auto max-w-4xl animate-pulse rounded-2xl border border-line bg-white p-7 text-sm text-muted">Đang tải cấu hình phôi…</div>;
  if (itemId && !detail && error) return <section className="mx-auto max-w-4xl rounded-2xl border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được phôi</h1><p role="alert" className="mt-2 text-sm text-[#9A3412]">{error}</p><Link href="/inventory" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Về kho hàng</Link></section>;
  const identityNames = new Map(fields.map(({ rule, definition }) => [rule.code, definition.name]));
  const identityTargetCodes = new Set(Object.values(legacyMappings));

  return <div className="mx-auto max-w-5xl">
    <Link href={itemId ? `/inventory/${itemId}` : '/inventory'} className="text-xs font-semibold text-vivid-cobalt hover:underline">← {itemId ? 'Chi tiết phôi' : 'Kho hàng'}</Link>
    <div className="mt-4"><p className="text-xs font-bold uppercase tracking-[.16em] text-vivid-cobalt">Kho hàng · Phôi chưa in</p><h1 className="mt-1 text-3xl font-semibold tracking-[-.04em]">{itemId ? 'Chỉnh sửa mã phôi' : 'Tạo mã phôi'}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-deep-ink/75"><strong>Phôi là vật liệu chưa in.</strong> Ví dụ: lót chuột dày 3 mm, khổ 90 × 40 cm, màu đen. Mỗi tổ hợp vật liệu có một mã để theo dõi tồn riêng. Tạo mã xong, vào trang chi tiết để ghi nhận số lượng nhập kho.</p></div>
    {error && <div role="alert" className="mt-5 rounded-xl border border-[#F0C4B7] bg-[#FFF4F0] p-4 text-sm text-[#8F3220]">{error}</div>}
    <form onSubmit={(event) => void handleSubmit(save)(event)} className="mt-5 space-y-5">
      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="A · Thông tin phôi" title="Đặt mã và tên để dễ tìm" help="Mã và tên là cách nhân viên kho nhận ra phôi này trong danh sách." />
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div><label htmlFor="inventory-code" className="mb-1.5 block text-sm font-medium">Mã phôi *</label><input id="inventory-code" autoComplete="off" {...register('code')} className={inputClass} placeholder="MAT-DESK-MAT-9040-BLK" aria-invalid={Boolean(errors.code)} />{errors.code && <FieldError>{errors.code.message}</FieldError>}</div>
          <div><label htmlFor="inventory-name" className="mb-1.5 block text-sm font-medium">Tên phôi *</label><input id="inventory-name" {...register('name')} className={inputClass} placeholder="Phôi desk mat 90 × 40 cm · đen" aria-invalid={Boolean(errors.name)} />{errors.name && <FieldError>{errors.name.message}</FieldError>}</div>
          <div><label htmlFor="inventory-product-type" className="mb-1.5 block text-sm font-medium">Loại sản phẩm{!itemId ? ' *' : ''}</label><select id="inventory-product-type" value={selectedTypeId} onChange={(event) => changeProductType(event.target.value)} className={inputClass} aria-invalid={Boolean(errors.productTypeId)}><option value="">{itemId ? 'Giữ nguyên loại sản phẩm / dữ liệu cũ' : 'Chọn loại sản phẩm'}</option>{types.map((type) => <option key={type.id} value={type.id}>{type.name}{!type.isActive ? ' · tạm dừng' : ''}{type.defaultMetadata.schemaVersion !== 2 ? ' · cần cấu hình' : ''}</option>)}</select>{errors.productTypeId && <FieldError>{errors.productTypeId.message}</FieldError>}<p className="mt-1 text-[11px] text-muted">Ví dụ: Lót chuột. Lựa chọn này quyết định những thông số cần điền bên dưới.</p></div>
          <div><span className="mb-1.5 block text-sm font-medium">Đơn vị theo dõi</span><div className={`${inputClass} flex items-center bg-ice-white text-deep-ink/75`}>cái (piece)</div><p className="mt-1 text-[11px] text-muted">Mỗi sản phẩm bán được trừ 1 cái khỏi tồn phôi đã liên kết.</p></div>
          {itemId && <div><label htmlFor="inventory-status" className="mb-1.5 block text-sm font-medium">Trạng thái phôi</label><select id="inventory-status" {...register('status')} className={inputClass}><option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Tạm dừng</option></select><p className="mt-1 text-[11px] text-muted">Không thể tạm dừng phôi đang có Variant liên kết hoặc reservation.</p></div>}
        </div>
        {selectedType && !isV2 && <p className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#7A5700]">Loại sản phẩm này chưa có quy tắc thông số phôi. Hãy cấu hình trong mục <Link href="/product-types" className="font-semibold underline">Loại sản phẩm</Link> trước khi tạo hoặc sửa mã phôi.</p>}
      </section>

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="B · Thông số của vật liệu chưa in" title="Chọn đúng đặc điểm của phôi" help="Chọn thông số của vật liệu thực tế sẽ nhập kho. Khác kích cỡ, màu hoặc độ dày thì phải theo dõi ở mã phôi riêng." />
        {!selectedType ? <p className="mt-4 rounded-xl bg-ice-white p-4 text-sm text-muted">Chọn loại sản phẩm ở mục A để xem các thông số cần điền.</p> : isV2 && fields.length > 0 ? <>
          <div className="mt-5 grid gap-4 md:grid-cols-2">{fields.map(({ rule, definition }) => <MetadataField key={definition.id} definition={definition} required={rule.required || Boolean(definition.config.required)} identity={rule.roles.includes('stock_identity')} value={specifications[rule.code]} onChange={(value) => updateField(rule.code, value)} />)}</div>
          {identityFields.length > 0 && <div className="mt-5 rounded-xl border border-vivid-cobalt/20 bg-ice-white p-4" aria-live="polite">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">Mã phôi đang mô tả</h3><span className="text-xs font-medium text-muted">Đã chọn {completedIdentityCount}/{identityFields.length} thông số phân biệt</span></div>
            <p className="mt-2 text-sm">{selectedType.name}{identityFields.filter(({ rule }) => validValue(specifications[rule.code])).map(({ rule, definition }) => ` · ${definition.name}: ${formatMetadataValue(definition, specifications[rule.code])}`).join('') || ' · Chưa chọn thông số'}</p>
            <p className="mt-1 text-xs leading-5 text-muted">{completedIdentityCount < identityFields.length ? `Còn thiếu: ${identityFields.filter(({ rule }) => !validValue(specifications[rule.code])).map(({ definition }) => definition.name).join(', ')}. Chọn đủ để kiểm tra xem kho đã có mã phôi này chưa.` : 'Bộ thông số này dùng để tìm phôi trùng. Nếu đã có, hãy dùng mã đang có để tồn kho không bị chia ra.'}</p>
          </div>}
        </> : isV2 ? <p className="mt-4 rounded-xl bg-[#FFF4D6] p-4 text-sm text-[#7A5700]">Loại sản phẩm này chưa có thông số được thiết lập. Hãy thêm thuộc tính trong mục <Link href="/product-types" className="font-semibold underline">Loại sản phẩm</Link>.</p> : null}
        {missingDefinitions.length > 0 && <p role="alert" className="mt-4 rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#7A5700]">Không tìm thấy Metadata: {missingDefinitions.join(', ')}. Dữ liệu cũ được giữ nguyên; khôi phục các định nghĩa trước khi lưu.</p>}
      </section>

      {legacyKeys.length > 0 && <section className="rounded-2xl border border-[#E9B44C] bg-white p-5 sm:p-7"><SectionTitle eyebrow="D · Rà soát dữ liệu cũ" title="Thông số cần kiểm tra" help="Giá trị gốc được giữ nguyên. Chỉ ánh xạ những trường đã xác nhận; không tự ghép theo tên gần giống." />
        <div className="mt-4 space-y-3">{legacyKeys.map((sourceCode) => {
          const rawValue = legacySource?.[sourceCode];
          const targetCode = legacyMappings[sourceCode] ?? '';
          return <div key={sourceCode} className="grid gap-3 rounded-xl border border-line p-3 md:grid-cols-[minmax(0,1fr)_minmax(12rem,.8fr)]"><div><p className="text-xs font-semibold">{sourceCode}</p><p className="mt-1 break-words text-xs text-muted">Giá trị cũ: {displayValue(rawValue)}</p></div><div><label className="mb-1 block text-xs font-semibold" htmlFor={`legacy-map-${sourceCode}`}>Ánh xạ tới thuộc tính chuẩn</label><select id={`legacy-map-${sourceCode}`} value={targetCode} onChange={(event) => mapLegacyField(sourceCode, event.target.value)} className={inputClass}><option value="">Giữ ở dữ liệu legacy</option>{fields.map(({ rule, definition }) => <option key={rule.code} value={rule.code} disabled={identityTargetCodes.has(rule.code) && targetCode !== rule.code}>{definition.name} · {definition.dataType}</option>)}</select></div></div>;
        })}</div>
        <label className="mt-4 flex items-start gap-2 rounded-xl bg-ice-white p-3 text-xs leading-5"><input type="checkbox" checked={legacyReviewed} onChange={(event) => setLegacyReviewed(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2359DE]" /><span>Đã rà soát. Giữ nguyên mọi trường chưa ánh xạ trong dữ liệu legacy của phôi.</span></label>
      </section>}

      <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="C · Kiểm tra trong kho" title="Đã có mã phôi này chưa?" help="Nếu tất cả thông số phân biệt ở mục B giống nhau, hãy dùng lại mã phôi hiện có để cộng tồn vào cùng một nơi." />
        {!isV2 || !identityReady ? <p className="mt-4 rounded-xl bg-ice-white p-3 text-sm text-muted">Chọn đủ các thông số phân biệt phôi ở mục B để kiểm tra kho.</p> : identityLoading ? <p role="status" className="mt-4 text-sm text-muted">Đang tìm phôi có cùng thông số…</p> : identity ? <div className="mt-4 space-y-3">{(identity.exactMatches ?? []).map((match) => <div key={match.id} className="rounded-xl border border-[#F0C4B7] bg-[#FFF4F0] p-4"><p className="text-sm font-semibold text-[#8F3220]">Đã có mã phôi cho đúng tổ hợp này</p><p className="mt-1 text-sm">{match.name} · <span className="font-mono">{match.code}</span></p><p className="mt-1 text-xs text-muted">Khả dụng: {match.availableQty} cái · Tổng trong kho: {match.onHandQty} cái</p><Link href={`/inventory/${match.id}`} className="mt-2 inline-flex text-xs font-semibold text-vivid-cobalt underline">Mở mã phôi này để dùng chung tồn</Link></div>)}{(identity.similarMatches ?? []).map(({ item: match, matchingAttributes, differingAttributes }) => <div key={match.id} className="rounded-xl border border-line p-3"><p className="text-sm font-semibold">Một số thông số giống nhau · {match.code}</p><p className="mt-1 text-xs text-muted">Giống: {matchingAttributes.map((code) => identityNames.get(code) ?? code).join(', ') || 'không có'}{differingAttributes.length ? ` · Khác: ${differingAttributes.map((code) => identityNames.get(code) ?? code).join(', ')}` : ''}</p><Link href={`/inventory/${match.id}`} className="mt-1 inline-flex text-xs font-semibold text-vivid-cobalt hover:underline">Xem mã phôi này</Link></div>)}{(identity.exactMatches ?? []).length === 0 && (identity.similarMatches ?? []).length === 0 && <p className="rounded-xl bg-[#EAF7EE] p-3 text-sm text-[#17643A]">Kho chưa có mã phôi cho tổ hợp này. Bạn có thể tạo mã mới.</p>}</div> : null}
      </section>

      {itemId && <section className="rounded-2xl border border-line bg-white p-5 sm:p-7"><SectionTitle eyebrow="E · Tồn và liên kết" title="Sử dụng phôi hiện tại" help="Tồn kho chỉ thay đổi qua chứng từ nhập, điều chỉnh và các giao dịch kho có ghi lịch sử." />
        <div className="mt-4 grid gap-3 sm:grid-cols-3">{[['Tồn hiện có', detail?.item.onHandQty ?? 0], ['Đã giữ', detail?.item.reservedQty ?? 0], ['Khả dụng', detail?.item.availableQty ?? 0]].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-ice-white p-4"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value} <span className="text-xs font-medium">piece</span></p></div>)}</div>
        {linkedVariants.length > 0 ? <div className="mt-4"><h3 className="text-sm font-semibold">Variants đang dùng chung phôi này</h3><ul className="mt-2 divide-y divide-line rounded-xl border border-line">{linkedVariants.map((variant) => <li key={variant.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><Link href={`/products/${variant.productId}/edit`} className="font-semibold text-vivid-cobalt hover:underline">{variant.productName}</Link><span className="text-muted"> · {variant.sku}</span></div><span className="text-xs text-muted">{variant.status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm dừng'}</span></li>)}</ul></div> : <p className="mt-4 text-sm text-muted">Chưa có Variant nào tham chiếu phôi này.</p>}
        <Link href={`/inventory/${itemId}`} className="mt-4 inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-xs font-semibold text-vivid-cobalt">Mở nhập kho, điều chỉnh và lịch sử biến động →</Link>
      </section>}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col-reverse justify-between gap-2 border-t border-line bg-ice-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:items-center sm:rounded-xl"><p className="text-[11px] text-muted">{itemId ? 'Sửa số lượng qua Nhập kho hoặc Điều chỉnh để lưu lịch sử.' : 'Tạo mã mới chưa cộng số lượng. Sau đó vào chi tiết và chọn Nhập kho.'}</p><div className="flex justify-end gap-2"><Link href={itemId ? `/inventory/${itemId}` : '/inventory'} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold">Hủy</Link><button type="submit" disabled={busy || identityLoading || Boolean(identity?.exactMatches?.length)} className="min-h-11 rounded-xl bg-vivid-cobalt px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Đang lưu…' : itemId ? 'Lưu thay đổi' : 'Tạo mã phôi'}</button></div></div>
    </form>
  </div>;
}

function SectionTitle({ eyebrow, title, help }: { eyebrow: string; title: string; help: string }) {
  return <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-vivid-cobalt">{eyebrow}</p><h2 className="mt-1 text-lg font-semibold">{title}</h2><p className="mt-1 max-w-3xl text-xs leading-5 text-muted">{help}</p></div>;
}

function FieldError({ children }: { children?: React.ReactNode }) { return <p className="mt-1 text-xs text-[#B42318]">{children}</p>; }

function MetadataField({ definition, value, required, identity, onChange }: { definition: MetadataItem; value: MetadataValue | undefined; required: boolean; identity: boolean; onChange: (value: MetadataValue | undefined) => void }) {
  const config = definition.config;
  const label = `${definition.name}${required ? ' *' : ''}${config.unit ? ` (${config.unit})` : ''}`;
  const id = `inventory-attribute-${definition.code}`;
  const help = identity ? 'Phân biệt mã phôi: giá trị khác sẽ được theo dõi tồn kho riêng.' : 'Thông tin mô tả phôi; giá trị này không tách tồn kho.';
  if (definition.dataType === 'boolean') return <div><label className="mb-1.5 block text-sm font-medium" htmlFor={id}>{label}</label><select id={id} value={typeof value === 'boolean' ? String(value) : ''} onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value === 'true')} className={inputClass}><option value="">Chọn…</option><option value="true">Có</option><option value="false">Không</option></select><p className="mt-1 text-[10px] text-muted">{help}</p></div>;
  if (definition.dataType === 'select') return <div><label className="mb-1.5 block text-sm font-medium" htmlFor={id}>{label}</label><select id={id} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value || undefined)} className={inputClass}><option value="">Chọn…</option>{(config.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><p className="mt-1 text-[10px] text-muted">{help}</p></div>;
  if (definition.dataType === 'multi_select') { const selected = Array.isArray(value) ? value : []; return <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 text-sm font-medium">{label}</legend><p className="mb-2 text-[10px] text-muted">{help}</p><div className="space-y-2">{(config.options ?? []).map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(option.value)} onChange={(event) => { const next = event.target.checked ? [...selected, option.value] : selected.filter((entry) => entry !== option.value); onChange(next.length ? next : undefined); }} className="h-4 w-4 accent-[#2359DE]" />{option.label}</label>)}</div></fieldset>; }
  const inputValue = typeof value === 'string' || typeof value === 'number' ? value : '';
  return <div><label className="mb-1.5 block text-sm font-medium" htmlFor={id}>{label}</label><input id={id} type={definition.dataType === 'number' ? 'number' : 'text'} step={definition.dataType === 'number' ? config.step ?? (config.precision !== undefined ? 1 / 10 ** config.precision : 'any') : undefined} min={definition.dataType === 'number' ? config.min : undefined} max={definition.dataType === 'number' ? config.max : undefined} minLength={definition.dataType === 'text' ? config.minLength : undefined} maxLength={definition.dataType === 'text' ? config.maxLength : undefined} value={inputValue} onChange={(event) => { const raw = event.target.value; onChange(raw === '' ? undefined : definition.dataType === 'number' ? Number(raw) : raw); }} className={inputClass} /><p className="mt-1 text-[10px] text-muted">{help}</p></div>;
}
