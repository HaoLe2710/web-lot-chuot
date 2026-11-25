'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { InventoryDetail, InventoryMovement, MetadataItem, ProductTypeItem } from '@pod/global';
import { api } from '@/lib/api';

const numberFormat = new Intl.NumberFormat('vi-VN');
const receiptSchema = z.object({
  quantity: z.string().trim().regex(/^[1-9]\d{0,9}$/, 'Nhập số nguyên dương.').transform(Number).refine(Number.isSafeInteger, 'Số lượng không hợp lệ.'),
  note: z.string().trim().max(1000, 'Tối đa 1000 ký tự.'),
});
const adjustmentSchema = z.object({
  quantityDelta: z.string().trim().regex(/^-?[1-9]\d{0,9}$/, 'Nhập số nguyên khác 0.').transform(Number).refine(Number.isSafeInteger, 'Số lượng không hợp lệ.'),
  reason: z.string().trim().min(1, 'Nhập lý do điều chỉnh.').max(1000, 'Tối đa 1000 ký tự.'),
});
type ReceiptFormValues = z.input<typeof receiptSchema>;
type ReceiptValues = z.output<typeof receiptSchema>;
type AdjustmentFormValues = z.input<typeof adjustmentSchema>;
type AdjustmentValues = z.output<typeof adjustmentSchema>;
type PendingOperation =
  | { kind: 'receipt'; quantity: number; note: string; idempotencyKey: string; outcomeUnknown?: boolean }
  | { kind: 'adjustment'; quantityDelta: number; reason: string; idempotencyKey: string; outcomeUnknown?: boolean };
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function movementLabel(type: InventoryMovement['movementType']): string {
  switch (type) {
    case 'RECEIPT': return 'Nhập kho';
    case 'ADJUSTMENT': return 'Điều chỉnh';
    case 'CONSUME': return 'Xuất dùng';
    case 'RETURN': return 'Hoàn trả';
  }
}

function unitLabel(unit: string): string {
  return unit === 'piece' ? 'cái' : unit;
}

function specificationLabel(definition: MetadataItem | undefined, value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => specificationLabel(definition, entry)).join(', ');
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value !== 'string' && typeof value !== 'number') return value === undefined ? 'Chưa có giá trị' : 'Giá trị phức tạp · cần rà soát';
  const option = definition?.config.options?.find((entry) => entry.value === String(value));
  return `${option?.label ?? String(value)}${definition?.config.unit ? ` ${definition.config.unit}` : ''}`;
}

export function InventoryItemDetail({ itemId }: Readonly<{ itemId: string }>) {
  const [detail, setDetail] = useState<InventoryDetail | null>(null);
  const [productType, setProductType] = useState<ProductTypeItem | null>(null);
  const [metadataDefinitions, setMetadataDefinitions] = useState<MetadataItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [movementPage, setMovementPage] = useState(1);
  const [movementTotal, setMovementTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pending, setPending] = useState<PendingOperation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [operationDialog, setOperationDialog] = useState<'receipt' | 'adjustment' | null>(null);
  const receiptDialogRef = useRef<HTMLDialogElement>(null);
  const adjustmentDialogRef = useRef<HTMLDialogElement>(null);
  const submittingRef = useRef(false);
  const pageSize = 20;
  const receiptForm = useForm<ReceiptFormValues, unknown, ReceiptValues>({ resolver: zodResolver(receiptSchema), defaultValues: { quantity: '', note: '' } });
  const adjustmentForm = useForm<AdjustmentFormValues, unknown, AdjustmentValues>({ resolver: zodResolver(adjustmentSchema), defaultValues: { quantityDelta: '', reason: '' } });

  useEffect(() => {
    const receipt = receiptDialogRef.current;
    const adjustment = adjustmentDialogRef.current;
    if (operationDialog === 'receipt' && receipt && !receipt.open) {
      if (typeof receipt.showModal === 'function') receipt.showModal();
      else receipt.setAttribute('open', '');
    }
    if (operationDialog !== 'receipt' && receipt?.open) {
      if (typeof receipt.close === 'function') receipt.close();
      else receipt.removeAttribute('open');
    }
    if (operationDialog === 'adjustment' && adjustment && !adjustment.open) {
      if (typeof adjustment.showModal === 'function') adjustment.showModal();
      else adjustment.setAttribute('open', '');
    }
    if (operationDialog !== 'adjustment' && adjustment?.open) {
      if (typeof adjustment.close === 'function') adjustment.close();
      else adjustment.removeAttribute('open');
    }
  }, [operationDialog]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [detailResult, movementResult] = await Promise.all([
        api.GET('/api/v1/admin/inventory/items/{id}', { params: { path: { id: itemId } } }),
        api.GET('/api/v1/admin/inventory/items/{id}/movements', { params: { path: { id: itemId }, query: { page: movementPage, pageSize } } }),
      ]);
      if (detailResult.error || movementResult.error) {
        setError(detailResult.error?.detail ?? movementResult.error?.detail ?? 'Không tải được thông tin vật tư.');
      } else {
        const itemDetail = detailResult.data.data;
        setDetail(itemDetail);
        setMovements(movementResult.data.data);
        setMovementTotal(movementResult.data.meta.total);
        if (itemDetail.item.productTypeId) {
          const typeResult = await api.GET('/api/v1/admin/catalog/product-types/{id}', { params: { path: { id: itemDetail.item.productTypeId } } });
          setProductType(typeResult.data?.data ?? null);
          const allDefinitions: MetadataItem[] = [];
          let page = 1;
          let totalPages = 1;
          do {
            const metadataResult = await api.GET('/api/v1/admin/catalog/metadata', { params: { query: { page, pageSize: 100, includeInactive: true } } });
            if (metadataResult.error) break;
            allDefinitions.push(...metadataResult.data.data);
            totalPages = metadataResult.data.meta.totalPages;
            page += 1;
          } while (page <= totalPages);
          setMetadataDefinitions(allDefinitions);
        } else {
          setProductType(null);
          setMetadataDefinitions([]);
        }
      }
    } catch {
      setError('Không kết nối được API kho vật tư.');
    } finally {
      setLoading(false);
    }
  }, [itemId, movementPage]);

  useEffect(() => { void load(); }, [load]);

  function prepareReceipt(values: ReceiptValues) {
    if (pending?.outcomeUnknown) {
      setError('Hãy xác nhận lại thao tác đang chờ trước khi bắt đầu biến động kho khác.');
      return;
    }
    setSuccess('');
    setError('');
    setOperationDialog(null);
    setPending({ kind: 'receipt', quantity: values.quantity, note: values.note, idempotencyKey: crypto.randomUUID() });
    setDialogOpen(true);
  }

  function prepareAdjustment(values: AdjustmentValues) {
    if (pending?.outcomeUnknown) {
      setError('Hãy xác nhận lại thao tác đang chờ trước khi bắt đầu biến động kho khác.');
      return;
    }
    setSuccess('');
    setError('');
    setOperationDialog(null);
    setPending({ kind: 'adjustment', quantityDelta: values.quantityDelta, reason: values.reason, idempotencyKey: crypto.randomUUID() });
    setDialogOpen(true);
  }

  async function confirmOperation() {
    if (!pending || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const result = pending.kind === 'receipt'
        ? await api.POST('/api/v1/admin/inventory/items/{id}/receipts', {
            params: { path: { id: itemId }, header: { 'idempotency-key': pending.idempotencyKey } },
            body: { quantity: pending.quantity, ...(pending.note ? { note: pending.note } : {}) },
          })
        : await api.POST('/api/v1/admin/inventory/items/{id}/adjustments', {
            params: { path: { id: itemId }, header: { 'idempotency-key': pending.idempotencyKey } },
            body: { quantityDelta: pending.quantityDelta, reason: pending.reason },
          });
      if (result.error) {
        const status = result.response.status;
        if (status === 408 || status >= 500) {
          setPending({ ...pending, outcomeUnknown: true });
          setError('Chưa xác nhận được kết quả ghi kho. Tồn kho có thể đã thay đổi; hãy thử lại chính thao tác này để dùng cùng mã yêu cầu.');
        } else {
          setPending(null);
          setOperationDialog(pending.kind);
          setError(result.error.detail ?? 'Không ghi được biến động kho.');
        }
        setDialogOpen(false);
        return;
      }
      setSuccess(pending.kind === 'receipt' ? 'Đã ghi nhận phiếu nhập kho.' : 'Đã ghi nhận điều chỉnh tồn kho.');
      setPending(null);
      setDialogOpen(false);
      receiptForm.reset({ quantity: '', note: '' });
      adjustmentForm.reset({ quantityDelta: '', reason: '' });
      await load();
    } catch {
      setPending({ ...pending, outcomeUnknown: true });
      setError('Mất kết nối trước khi nhận xác nhận. Tồn kho có thể đã thay đổi; hãy thử lại chính thao tác này để dùng cùng mã yêu cầu.');
      setDialogOpen(false);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const projectedOnHand = detail && adjustmentForm.watch('quantityDelta') && /^-?\d+$/.test(adjustmentForm.watch('quantityDelta'))
    ? detail.item.onHandQty + Number(adjustmentForm.watch('quantityDelta'))
    : null;

  if (loading && !detail) return <div role="status" className="mx-auto max-w-7xl animate-pulse motion-reduce:animate-none rounded-2xl border border-line bg-white p-8 text-sm text-muted">Đang tải thông tin vật tư…</div>;
  if (error && !detail) return <section className="mx-auto max-w-3xl rounded-2xl border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được vật tư</h1><p role="alert" className="mt-2 text-sm text-danger-secondary">{error}</p><button type="button" onClick={() => void load()} className="mt-4 rounded-lg border border-line px-3 py-2 text-sm font-semibold">Thử lại</button></section>;
  if (!detail) return null;

  const { item, variants } = detail;
  const configuredCodes = productType?.defaultMetadata.schemaVersion === 2
    ? productType.defaultMetadata.attributes.map((rule) => rule.code)
    : productType?.defaultMetadata.fields ?? [];
  const definedSpecifications = configuredCodes.map((code) => ({ code, definition: metadataDefinitions.find((entry) => entry.code === code) })).filter(({ definition }) => Boolean(definition));
  const unknownSpecificationEntries = Object.entries(item.specifications).filter(([code]) => !configuredCodes.includes(code));
  const legacyEntries = item.legacySpecifications ? Object.entries(item.legacySpecifications) : !item.productTypeId ? Object.entries(item.specifications) : [];
  const totalPages = Math.max(1, Math.ceil(movementTotal / pageSize));
  return <div className="mx-auto max-w-7xl">
    <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
      <div><Link href="/inventory" className="text-xs font-semibold text-vivid-cobalt hover:underline">← Kho hàng</Link><p className="mt-4 text-xs font-semibold text-vivid-cobalt">{item.code}</p><h1 className="mt-1 text-3xl font-semibold tracking-[-.04em]">{item.name}</h1><p className="mt-2 text-sm text-deep-ink/70">{item.productType?.name ?? 'Chưa phân loại'} · {unitLabel(item.unit)} · {item.status === 'ACTIVE' ? 'Đang sử dụng' : 'Ngừng sử dụng'}</p></div>
      <div role="group" aria-label="Thao tác kho" className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end">
        <button type="button" disabled={item.status !== 'ACTIVE' || Boolean(pending?.outcomeUnknown || submitting)} onClick={() => setOperationDialog('receipt')} className="min-h-11 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white hover:bg-vivid-cobalt/90 disabled:opacity-50 sm:w-auto">Nhập kho</button>
        <button type="button" disabled={Boolean(pending?.outcomeUnknown || submitting)} onClick={() => setOperationDialog('adjustment')} className="min-h-11 w-full rounded-xl border border-line bg-white px-4 text-sm font-semibold hover:bg-ice-white disabled:opacity-50 sm:w-auto">Điều chỉnh tồn</button>
        <Link href={`/inventory/${item.id}/edit`} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-muted hover:bg-ice-white hover:text-deep-ink sm:w-auto">Chỉnh sửa vật tư</Link>
      </div>
    </div>

    {error && <div role="alert" className="mt-5 rounded-xl border border-danger-line bg-danger-soft p-4 text-sm text-danger-strong">{error}{pending?.outcomeUnknown && <button type="button" onClick={() => setDialogOpen(true)} className="ml-2 font-semibold text-vivid-cobalt underline">Thử lại cùng yêu cầu</button>}</div>}
    {success && <div role="status" className="mt-5 rounded-xl border border-success-line bg-success-tint p-4 text-sm text-success">{success}</div>}
    {item.configurationStatus !== 'READY' && <div role="status" className="mt-5 rounded-xl border border-warning-line bg-warning-soft p-4"><p className="text-sm font-semibold text-warning-strong">{item.configurationStatus === 'LEGACY' ? 'Phôi cũ · cần ánh xạ thủ công' : 'Cấu hình cần rà soát'}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-warning-strong">{item.configurationIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul><Link href={`/inventory/${item.id}/edit`} className="mt-3 inline-flex text-xs font-semibold text-vivid-cobalt underline">Rà soát và ánh xạ phôi</Link></div>}

    <section className="mt-6 grid gap-3 sm:grid-cols-3" aria-label="Số lượng tồn kho">
      {[['Tồn hiện có', item.onHandQty, 'Số lượng đang có trong kho'], ['Đã giữ', item.reservedQty, 'Đã giữ cho đơn hàng'], ['Khả dụng', item.availableQty, 'Có thể phân bổ']].map(([label, value, help]) => <article key={String(label)} className="rounded-2xl border border-line bg-white p-5"><p className="text-xs font-semibold text-muted">{label}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{numberFormat.format(Number(value))}<span className="ml-2 text-sm font-medium text-muted">{unitLabel(item.unit)}</span></p><p className="mt-1 text-xs text-muted">{help}</p></article>)}
    </section>

    <section className="mt-5 rounded-2xl border border-line bg-white p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Thông tin vật tư</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2"><div><dt className="text-xs text-muted">Mã phôi</dt><dd className="mt-1 font-mono text-sm font-semibold">{item.code}</dd></div><div><dt className="text-xs text-muted">Loại sản phẩm</dt><dd className="mt-1 text-sm font-medium">{item.productType?.name ?? 'Cần rà soát'}</dd></div><div><dt className="text-xs text-muted">Đơn vị</dt><dd className="mt-1 text-sm font-medium">{unitLabel(item.unit)}</dd></div><div><dt className="text-xs text-muted">Cập nhật</dt><dd className="mt-1 text-sm font-medium">{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.updatedAt))}</dd></div></dl>
        <h3 className="mt-6 text-sm font-semibold">Thông số phôi</h3>
        {definedSpecifications.length > 0 ? <dl className="mt-2 divide-y divide-line rounded-xl border border-line">{definedSpecifications.map(({ code, definition }) => <div key={code} className="flex items-start justify-between gap-4 px-3 py-3 text-sm"><dt className="text-muted">{definition!.name}</dt><dd className="text-right font-medium">{specificationLabel(definition, item.specifications[code])}</dd></div>)}</dl> : <p className="mt-2 rounded-xl bg-ice-white p-3 text-sm text-muted">Không có thuộc tính cấu hình đã chuẩn hóa.</p>}
        {unknownSpecificationEntries.length > 0 && <div className="mt-3 rounded-xl border border-warning-line p-3"><p className="text-xs font-semibold text-warning-strong">Các trường chưa nhận diện</p><dl className="mt-2 divide-y divide-line">{unknownSpecificationEntries.map(([code, value]) => <div key={code} className="flex items-start justify-between gap-4 py-2 text-xs"><dt className="font-mono text-muted">{code}</dt><dd className="text-right">{specificationLabel(undefined, value)}</dd></div>)}</dl></div>}
        {legacyEntries.length > 0 && <details className="mt-3 rounded-xl bg-ice-white p-3"><summary className="cursor-pointer text-xs font-semibold text-vivid-cobalt">Dữ liệu gốc được giữ lại · {legacyEntries.length} trường</summary><dl className="mt-2 divide-y divide-line">{legacyEntries.map(([code, value]) => <div key={code} className="flex items-start justify-between gap-4 py-2 text-xs"><dt className="font-mono text-muted">{code}</dt><dd className="text-right">{specificationLabel(undefined, value)}</dd></div>)}</dl></details>}
      </section>

    <dialog ref={receiptDialogRef} aria-labelledby="receipt-dialog-title" onCancel={(event) => { event.preventDefault(); setOperationDialog(null); }} onClose={() => setOperationDialog(null)} className="m-auto max-h-[90dvh] w-[min(92vw,30rem)] border border-line bg-white p-0 text-deep-ink shadow-lg backdrop:bg-deep-ink/35">
      <form className="space-y-4 p-5" onSubmit={(event) => void receiptForm.handleSubmit(prepareReceipt)(event)}><div><h2 id="receipt-dialog-title" className="text-lg font-semibold">Nhập kho</h2><p className="mt-1 text-sm text-muted">Phôi {item.code} · tồn hiện tại {numberFormat.format(item.onHandQty)} {unitLabel(item.unit)}</p></div><div><label htmlFor="receipt-quantity" className="mb-1 block text-sm font-semibold">Số lượng nhập *</label><input id="receipt-quantity" type="number" inputMode="numeric" min="1" step="1" disabled={Boolean(pending?.outcomeUnknown || submitting)} {...receiptForm.register('quantity')} className={inputClass} />{receiptForm.formState.errors.quantity && <p role="alert" className="mt-1 text-xs text-danger-secondary">{receiptForm.formState.errors.quantity.message}</p>}</div><div><label htmlFor="receipt-note" className="mb-1 block text-sm font-semibold">Ghi chú</label><textarea id="receipt-note" rows={3} disabled={Boolean(pending?.outcomeUnknown || submitting)} {...receiptForm.register('note')} className={inputClass} /></div><div className="flex justify-end gap-2 border-t border-line pt-4"><button type="button" onClick={() => setOperationDialog(null)} className="min-h-10 border border-line px-4 text-sm font-semibold">Hủy</button><button type="submit" disabled={Boolean(pending?.outcomeUnknown || submitting)} className="min-h-10 bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-50">Tiếp tục</button></div></form>
    </dialog>

    <dialog ref={adjustmentDialogRef} aria-labelledby="adjustment-dialog-title" onCancel={(event) => { event.preventDefault(); setOperationDialog(null); }} onClose={() => setOperationDialog(null)} className="m-auto max-h-[90dvh] w-[min(92vw,30rem)] border border-line bg-white p-0 text-deep-ink shadow-lg backdrop:bg-deep-ink/35">
      <form className="space-y-4 p-5" onSubmit={(event) => void adjustmentForm.handleSubmit(prepareAdjustment)(event)}><div><h2 id="adjustment-dialog-title" className="text-lg font-semibold">Điều chỉnh tồn</h2><p className="mt-1 text-sm text-muted">Phôi {item.code} · tồn hiện tại {numberFormat.format(item.onHandQty)} {unitLabel(item.unit)}</p></div><div><label htmlFor="adjustment-delta" className="mb-1 block text-sm font-semibold">Mức điều chỉnh *</label><input id="adjustment-delta" type="number" inputMode="numeric" step="1" disabled={Boolean(pending?.outcomeUnknown || submitting)} {...adjustmentForm.register('quantityDelta')} className={inputClass} placeholder="Ví dụ: -2 hoặc 5" />{adjustmentForm.formState.errors.quantityDelta && <p role="alert" className="mt-1 text-xs text-danger-secondary">{adjustmentForm.formState.errors.quantityDelta.message}</p>}</div><div><label htmlFor="adjustment-reason" className="mb-1 block text-sm font-semibold">Lý do *</label><textarea id="adjustment-reason" rows={3} disabled={Boolean(pending?.outcomeUnknown || submitting)} {...adjustmentForm.register('reason')} className={inputClass} placeholder="Kiểm kê thực tế" />{adjustmentForm.formState.errors.reason && <p role="alert" className="mt-1 text-xs text-danger-secondary">{adjustmentForm.formState.errors.reason.message}</p>}</div>{projectedOnHand !== null && <p className={`border-l-2 p-3 text-xs ${projectedOnHand < item.reservedQty ? 'border-vibrant-coral bg-danger-soft' : 'border-vivid-cobalt bg-ice-white'}`}>Tồn dự kiến: <strong>{numberFormat.format(projectedOnHand)}</strong>{projectedOnHand < item.reservedQty ? ' · Thấp hơn lượng đang giữ' : ''}. Hệ thống sẽ kiểm tra lại trước khi lưu.</p>}<div className="flex justify-end gap-2 border-t border-line pt-4"><button type="button" onClick={() => setOperationDialog(null)} className="min-h-10 border border-line px-4 text-sm font-semibold">Hủy</button><button type="submit" disabled={Boolean(pending?.outcomeUnknown || submitting)} className="min-h-10 bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-50">Tiếp tục</button></div></form>
    </dialog>

    <section className="mt-5 rounded-2xl border border-line bg-white p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-lg font-semibold">Biến thể đang dùng phôi này</h2><p className="mt-1 text-xs text-muted">Việc liên kết vật tư không tự động trừ tồn kho.</p></div><span className="text-xs text-muted">{variants.length} biến thể</span></div>
      {variants.length === 0 ? <p className="mt-4 rounded-xl bg-ice-white p-4 text-sm text-muted">Chưa có biến thể nào sử dụng vật tư này.</p> : <ul className="mt-4 divide-y divide-line">{variants.map((variant) => <li key={variant.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"><div><Link href={`/products/${variant.productId}/edit`} className="text-sm font-semibold text-vivid-cobalt hover:underline">{variant.productName}</Link><p className="mt-0.5 text-xs text-muted">SKU {variant.sku} · {variant.status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm dừng'}</p></div><Link href={`/products/${variant.productId}/edit`} className="text-xs font-semibold text-vivid-cobalt">Mở sản phẩm</Link></li>)}</ul>}
    </section>

    <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex flex-col gap-1 border-b border-line px-5 py-4 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-lg font-semibold">Lịch sử biến động</h2><p className="mt-1 text-xs text-muted">Không thể sửa hoặc xóa lịch sử kho.</p></div><span className="text-xs text-muted">{numberFormat.format(movementTotal)} bản ghi</span></div>
      {movements.length === 0 ? <p className="p-6 text-sm text-muted">Chưa phát sinh nhập, xuất hoặc điều chỉnh.</p> : <>
        <ul className="divide-y divide-line px-5 xl:hidden" aria-label="Lịch sử biến động">{movements.map((movement) => <li key={movement.id} className="py-4">
          <div className="flex items-start justify-between gap-3"><div><span className="rounded-full bg-ice-white px-2.5 py-1 text-xs font-semibold">{movementLabel(movement.movementType)}</span><p className="mt-2 text-xs text-muted">{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(movement.createdAt))}</p></div><strong className={'shrink-0 text-right tabular-nums ' + (movement.quantityDelta > 0 ? 'text-success' : 'text-danger-strong')}>{movement.quantityDelta > 0 ? '+' : ''}{numberFormat.format(movement.quantityDelta)}</strong></div>
          {movement.note && <p className="mt-2 break-words text-sm">{movement.note}</p>}
          <p className="mt-2 text-xs text-muted">{movement.actor?.displayName || movement.actor?.email || 'Tác vụ hệ thống'}</p>
          <details className="mt-2"><summary className="min-h-8 cursor-pointer text-xs font-semibold text-vivid-cobalt">Chi tiết giao dịch</summary><p className="break-all text-[10px] text-muted">{movement.referenceType ?? '—'} {movement.referenceId ?? ''}<br />Mã thao tác: {movement.operationKey}</p></details>
        </li>)}</ul>
        <div className="hidden overflow-x-auto xl:block"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-ice-white text-xs text-muted"><tr><th scope="col" className="px-4 py-3">Thời gian</th><th scope="col" className="px-4 py-3">Loại</th><th scope="col" className="px-4 py-3 text-right">Thay đổi</th><th scope="col" className="px-4 py-3">Người thực hiện</th><th scope="col" className="px-4 py-3">Lý do / mã giao dịch</th></tr></thead><tbody className="divide-y divide-line">{movements.map((movement) => <tr key={movement.id}><td className="whitespace-nowrap px-4 py-3 text-xs">{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(movement.createdAt))}</td><td className="px-4 py-3"><span className="rounded-full bg-ice-white px-2.5 py-1 text-xs font-semibold">{movementLabel(movement.movementType)}</span></td><td className={'px-4 py-3 text-right font-semibold tabular-nums ' + (movement.quantityDelta > 0 ? 'text-success' : 'text-danger-strong')}>{movement.quantityDelta > 0 ? '+' : ''}{numberFormat.format(movement.quantityDelta)}</td><td className="px-4 py-3 text-xs">{movement.actor?.displayName || movement.actor?.email || 'Tác vụ hệ thống'}</td><td className="max-w-72 px-4 py-3 text-xs"><p className="truncate">{movement.note || '—'}</p><details className="mt-1"><summary className="cursor-pointer text-vivid-cobalt">Chi tiết giao dịch</summary><p className="mt-1 break-all text-[10px] text-muted">{movement.referenceType ?? '—'} {movement.referenceId ?? ''}<br />Mã thao tác: {movement.operationKey}</p></details></td></tr>)}</tbody></table></div>
      </>}
      {movementTotal > pageSize && <footer className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-muted"><span>Trang {movementPage}/{totalPages}</span><div className="flex gap-2"><button type="button" disabled={movementPage <= 1} onClick={() => setMovementPage((value) => Math.max(1, value - 1))} className="min-h-9 rounded-lg border border-line px-3 font-semibold disabled:opacity-40">Trước</button><button type="button" disabled={movementPage >= totalPages} onClick={() => setMovementPage((value) => Math.min(totalPages, value + 1))} className="min-h-9 rounded-lg border border-line px-3 font-semibold disabled:opacity-40">Sau</button></div></footer>}
    </section>

    <AlertDialog.Root open={dialogOpen} onOpenChange={(open) => {
      if (!open && submittingRef.current) return;
      setDialogOpen(open);
      if (!open && !pending?.outcomeUnknown) setPending(null);
    }}><AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-50 bg-deep-ink/40" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-lg"><AlertDialog.Title className="text-lg font-semibold">Xác nhận biến động kho</AlertDialog.Title><AlertDialog.Description className="mt-2 text-sm text-deep-ink/75">{pending?.kind === 'receipt' ? `Nhập thêm ${numberFormat.format(pending.quantity)} ${unitLabel(item.unit)} vào ${item.code}?` : pending?.kind === 'adjustment' ? `Điều chỉnh ${pending.quantityDelta > 0 ? '+' : ''}${numberFormat.format(pending.quantityDelta)} ${unitLabel(item.unit)} cho ${item.code}. Lý do: ${pending.reason}` : 'Xác nhận thao tác kho.'} Tồn cuối cùng được kiểm tra lại trong database transaction.</AlertDialog.Description><div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><AlertDialog.Cancel asChild><button type="button" disabled={submitting} onClick={() => { if (pending?.kind === 'receipt') setOperationDialog('receipt'); if (pending?.kind === 'adjustment') setOperationDialog('adjustment'); }} className="min-h-10 rounded-xl border border-line px-4 text-sm font-semibold">Quay lại</button></AlertDialog.Cancel><AlertDialog.Action asChild><button type="button" disabled={submitting} onClick={(event) => { event.preventDefault(); void confirmOperation(); }} className="min-h-10 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-50">{submitting ? 'Đang ghi…' : 'Xác nhận'}</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
  </div>;
}
