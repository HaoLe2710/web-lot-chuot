'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { ArrowLeft, Image as ImageIcon, RefreshCw } from 'lucide-react';
import type { AdminOrderDetail } from '@pod/global';
import { api } from '@/lib/api';

type Action = 'confirm' | 'cancel';
type PendingCommand = { action: Action; idempotencyKey: string; reason?: string };
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function text(value: unknown, fallback = ''): string { return typeof value === 'string' ? value : fallback; }
function amount(value: string, currency: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return `${value} ${currency}`;
  const grouped = (match[2] ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = match[3] ?? '';
  return `${match[1] ?? ''}${grouped}${fraction && !/^0+$/.test(fraction) ? `,${fraction}` : ''} ${currency}`;
}
function date(value: string): string { return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
function specificationSummary(specifications: Record<string, unknown>): string {
  return Object.entries(specifications).flatMap(([key, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? [`${key}: ${String(value)}`] : []).join(' · ');
}
function orderStatus(status: string): string {
  const labels: Record<string, string> = { PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang sản xuất', SHIPPED: 'Đang giao', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy' };
  return labels[status] ?? status;
}
function blockerMessage(code: string | null): string {
  const labels: Record<string, string> = {
    PERMISSION_REQUIRED: 'Tài khoản hiện tại không có quyền thực hiện thao tác này.',
    ORDER_CONFIRMATION_POLICY_UNCONFIGURED: 'Chưa bật chính sách xác nhận đơn COD.',
    ORDER_CANCELLATION_POLICY_UNCONFIGURED: 'Chưa có chính sách hủy đơn được cấu hình.',
    INVALID_ORDER_TRANSITION: 'Đơn hàng không ở trạng thái phù hợp cho thao tác này.',
    COD_PAYMENT_REQUIRED: 'Chỉ xác nhận được đơn COD đang chờ thanh toán.',
    PRODUCTION_ALREADY_STARTED: 'Đơn đã tiêu hao phôi nên không thể hủy theo luồng hiện tại.',
    PAYMENT_REVERSAL_REQUIRED: 'Đơn đã thanh toán; cần quy trình hoàn tiền được duyệt.',
    PRODUCTION_WORKFLOW_UNAVAILABLE: 'Chưa có quy trình lệnh sản xuất được duyệt.',
    SHIPPING_WORKFLOW_UNAVAILABLE: 'Chưa kết nối quy trình vận chuyển.',
    DELIVERY_CONFIRMATION_UNAVAILABLE: 'Chưa có xác nhận giao hàng trong hệ thống.',
    PAYMENT_RECONCILIATION_UNAVAILABLE: 'Chưa có giao dịch thật để đối soát.',
  };
  return code ? labels[code] ?? 'Thao tác hiện chưa khả dụng.' : 'Thao tác hiện chưa khả dụng.';
}

function SnapshotTitle({ snapshot }: { snapshot: Record<string, unknown> }) {
  const product = record(snapshot.product);
  const variant = record(snapshot.variant);
  const options = Array.isArray(variant?.optionLabels) ? variant.optionLabels.map((entry) => record(entry)).filter((entry): entry is Record<string, unknown> => Boolean(entry)) : [];
  const name = text(product?.name, 'Sản phẩm đã lưu trong đơn');
  const thumbnail = text(snapshot.publicThumbnailUrl);
  return <div className="flex items-start gap-3"><span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden border border-line bg-ice-white text-muted">{thumbnail.startsWith('https://res.cloudinary.com/') ? <Image src={thumbnail} alt="" width={56} height={56} unoptimized className="h-14 w-14 object-cover" /> : <ImageIcon aria-hidden="true" className="h-5 w-5" strokeWidth={1.6} />}</span><div className="min-w-0"><p className="font-semibold">{name}</p><p className="mt-1 font-mono text-xs text-muted">{text(variant?.sku, 'Không có mã SKU')}</p>{options.length > 0 && <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">{options.map((option, index) => <div key={`${text(option.code)}-${index}`} className="flex gap-1"><dt className="text-muted">{text(option.label, text(option.code))}</dt><dd className="font-medium">{text(option.value)}</dd></div>)}</dl>}</div></div>;
}

export function OrderDetail({ orderId }: Readonly<{ orderId: string }>) {
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [dialogAction, setDialogAction] = useState<Action | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [command, setCommand] = useState<PendingCommand | null>(null);
  const [commandError, setCommandError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api.GET('/api/v1/admin/orders/{id}', { params: { path: { id: orderId } } });
      if (result.error) {
        setOrder(null);
        setError(result.error.detail ?? 'Không tải được chi tiết đơn hàng.');
      } else setOrder(result.data.data);
    } catch {
      setOrder(null);
      setError('Không kết nối được API đơn hàng.');
    } finally { setLoading(false); }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);

  function openAction(action: Action) {
    setDialogAction(action);
    setCommandError('');
    if (action === 'cancel') setCancelReason('');
    if (command?.action !== action) setCommand(null);
  }

  async function runCommand(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!dialogAction || submitting) return;
    const reason = dialogAction === 'cancel' ? cancelReason.trim() : undefined;
    if (dialogAction === 'cancel' && (reason ?? '').length < 3) {
      setCommandError('Nhập lý do hủy từ 3 ký tự trở lên.');
      return;
    }
    const pending: PendingCommand = command?.action === dialogAction && command.reason === reason
      ? command
      : { action: dialogAction, idempotencyKey: crypto.randomUUID(), ...(reason ? { reason } : {}) };
    setCommand(pending);
    setSubmitting(true);
    setCommandError('');
    setSuccess('');
    try {
      const result = pending.action === 'confirm'
        ? await api.POST('/api/v1/admin/orders/{id}/confirm', { params: { path: { id: orderId }, header: { 'idempotency-key': pending.idempotencyKey } }, body: {} })
        : await api.POST('/api/v1/admin/orders/{id}/cancel', { params: { path: { id: orderId }, header: { 'idempotency-key': pending.idempotencyKey } }, body: { reason: pending.reason ?? '' } });
      if (result.error) {
        const retryable = result.response.status === 408 || result.response.status >= 500;
        setCommandError(retryable
          ? 'Chưa xác nhận được kết quả. Có thể đơn đã được cập nhật; thử lại sẽ dùng cùng mã yêu cầu.'
          : result.error.detail ?? 'Không thể cập nhật đơn hàng.');
        if (!retryable) setCommand(null);
        return;
      }
      setCommand(null);
      setDialogAction(null);
      setSuccess(pending.action === 'confirm' ? 'Đơn COD đã được xác nhận. Trạng thái thanh toán vẫn chờ.' : 'Đơn đã được hủy và các phôi đang giữ đã được giải phóng.');
      await load();
    } catch {
      setCommandError('Chưa xác nhận được kết quả. Thử lại sẽ dùng cùng mã yêu cầu để tránh thao tác trùng.');
    } finally { setSubmitting(false); }
  }

  if (loading && !order) return <main className="mx-auto max-w-6xl"><p role="status" className="border border-line bg-white p-8 text-sm text-muted">Đang tải đơn hàng…</p></main>;
  if (!order) return <main className="mx-auto max-w-6xl"><Link href="/orders" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-vivid-cobalt"><ArrowLeft aria-hidden="true" className="h-4 w-4" />Danh sách đơn hàng</Link><section className="mt-4 border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được đơn hàng</h1><p role="alert" className="mt-2 text-sm text-danger-strong">{error}</p><button type="button" onClick={() => void load()} className="mt-4 inline-flex min-h-10 items-center gap-2 border border-line px-3 text-sm font-semibold"><RefreshCw aria-hidden="true" className="h-4 w-4" />Thử lại</button></section></main>;

  const actionsByName = new Map(order.actionStates.map((state) => [state.action, state]));
  const cancelAction = actionsByName.get('cancel');
  const confirmAction = actionsByName.get('confirm');
  const heldQuantity = order.reservationsByInventory.reduce((total, reservation) => total + reservation.heldQuantity, 0);
  const customerVisible = Boolean(order.customer.recipientName || order.customer.phone || order.customer.email || Object.keys(order.shippingAddress).length > 0);
  return <main className="mx-auto max-w-6xl">
    <Link href="/orders" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-vivid-cobalt hover:underline"><ArrowLeft aria-hidden="true" className="h-4 w-4" />Danh sách đơn hàng</Link>
    <header className="mt-3 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-start sm:justify-between">
      <div><div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold">{order.orderNumber}</h1><span className="rounded-full bg-ice-white px-3 py-1 text-xs font-semibold">{orderStatus(order.status)}</span></div><p className="mt-2 text-sm text-muted">Tạo lúc {date(order.createdAt)} · Cập nhật {date(order.updatedAt)}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={!confirmAction?.allowed || submitting} title={confirmAction?.blocker ? blockerMessage(confirmAction.blocker) : undefined} onClick={() => openAction('confirm')} className="min-h-10 bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-neutral-soft disabled:text-neutral-muted">Xác nhận COD</button><button type="button" disabled={!cancelAction?.allowed || submitting} title={cancelAction?.blocker ? blockerMessage(cancelAction.blocker) : undefined} onClick={() => openAction('cancel')} className="min-h-10 border border-danger-line px-4 text-sm font-semibold text-danger-strong disabled:cursor-not-allowed disabled:border-line disabled:text-neutral-muted">Hủy đơn</button><button type="button" disabled={loading} onClick={() => void load()} className="grid min-h-10 min-w-10 place-items-center border border-line bg-white disabled:opacity-50" aria-label="Làm mới đơn hàng"><RefreshCw aria-hidden="true" className="h-4 w-4" /></button></div>
    </header>
    {success && <p role="status" className="mt-4 border border-success-line bg-success-pale p-3 text-sm text-success-action">{success}</p>}
    {error && <p role="alert" className="mt-4 border border-danger-line bg-danger-soft p-3 text-sm text-danger-strong">{error}</p>}

    <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(18rem,0.85fr)]">
      <div className="space-y-5">
        <section aria-labelledby="order-items-title" className="overflow-hidden rounded-2xl border border-line bg-white"><div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><h2 id="order-items-title" className="font-semibold">Sản phẩm trong đơn</h2><span className="text-xs text-muted">{order.items.length} dòng</span></div><ul className="divide-y divide-line">{order.items.map((item) => { const snapshot = record(item.productSnapshot) ?? {}; return <li key={item.id} className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:px-5"><div><SnapshotTitle snapshot={snapshot} /><p className="mt-2 text-xs text-muted">Đơn giá {amount(item.unitPrice, order.pricing.currency)} · SL {item.quantity.toLocaleString('vi-VN')}</p></div><p className="font-semibold tabular-nums sm:text-right">{amount(item.lineTotal, order.pricing.currency)}</p></li>; })}</ul></section>

        <section aria-labelledby="reservation-title" className="overflow-hidden rounded-2xl border border-line bg-white"><div className="border-b border-line px-4 py-4 sm:px-5"><h2 id="reservation-title" className="font-semibold">Phôi được giữ</h2><p className="mt-1 text-xs text-muted">Số lượng gộp theo mã phôi dùng chung giữa các biến thể</p></div>{order.reservationsByInventory.length ? <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-ice-white text-xs text-muted"><tr><th scope="col" className="px-4 py-3 font-semibold">Phôi</th><th scope="col" className="px-4 py-3 text-right font-semibold">Tổng</th><th scope="col" className="px-4 py-3 text-right font-semibold">Đang giữ</th><th scope="col" className="px-4 py-3 text-right font-semibold">Đã giải phóng</th><th scope="col" className="px-4 py-3 text-right font-semibold">Đã tiêu hao</th></tr></thead><tbody className="divide-y divide-line">{order.reservationsByInventory.map((reservation) => <tr key={reservation.inventoryItemId}><th scope="row" className="px-4 py-3 font-medium">{reservation.name ?? 'Phôi'}<p className="mt-1 font-mono text-xs text-muted">{reservation.code ?? reservation.inventoryItemId}</p>{specificationSummary(reservation.specifications) && <p className="mt-1 max-w-64 text-xs font-normal text-muted">{specificationSummary(reservation.specifications)}</p>}</th><td className="px-4 py-3 text-right tabular-nums">{reservation.totalQuantity}</td><td className="px-4 py-3 text-right tabular-nums">{reservation.heldQuantity}</td><td className="px-4 py-3 text-right tabular-nums">{reservation.releasedQuantity}</td><td className="px-4 py-3 text-right tabular-nums">{reservation.consumedQuantity}</td></tr>)}</tbody></table></div> : <p className="p-5 text-sm text-muted">Đơn chưa có reservation phôi.</p>}</section>

        <section aria-labelledby="history-title" className="rounded-2xl border border-line bg-white"><div className="border-b border-line px-4 py-4 sm:px-5"><h2 id="history-title" className="font-semibold">Lịch sử đơn hàng</h2></div>{order.history.length ? <ol className="divide-y divide-line">{order.history.map((event) => { const reason = text(record(event.details)?.reason); return <li key={event.id} className="flex gap-3 px-4 py-4 sm:px-5"><span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-vivid-cobalt" /><div className="min-w-0"><p className="font-medium">{event.action}</p><p className="mt-1 text-xs text-muted">{date(event.at)}{event.actor ? ` · ${event.actor.displayName ?? event.actor.email}` : ' · Hệ thống'}</p>{reason && <p className="mt-2 text-sm text-muted">Lý do: {reason}</p>}</div></li>; })}</ol> : <p className="p-5 text-sm text-muted">Chưa có sự kiện lịch sử.</p>}</section>
      </div>

      <aside className="space-y-5">
        <section aria-labelledby="customer-title" className="rounded-2xl border border-line bg-white p-4 sm:p-5"><h2 id="customer-title" className="font-semibold">Khách hàng và giao nhận</h2>{customerVisible ? <><dl className="mt-4 space-y-3 text-sm"><div><dt className="text-xs text-muted">Người nhận</dt><dd className="mt-1 font-medium">{order.customer.recipientName ?? '—'}</dd></div><div><dt className="text-xs text-muted">Điện thoại</dt><dd className="mt-1 font-medium">{order.customer.phone ?? '—'}</dd></div><div><dt className="text-xs text-muted">Email</dt><dd className="mt-1 break-all font-medium">{order.customer.email ?? '—'}</dd></div></dl><div className="mt-4 border-t border-line pt-4"><p className="text-xs text-muted">Địa chỉ</p><p className="mt-1 text-sm leading-6">{[order.shippingAddress.line1, order.shippingAddress.ward, order.shippingAddress.district, order.shippingAddress.province, order.shippingAddress.country].filter((value): value is string => typeof value === 'string' && value.length > 0).join(', ') || '—'}</p></div></> : <p className="mt-3 text-sm text-muted">Thông tin liên hệ bị giới hạn theo quyền truy cập.</p>}</section>

        <section aria-labelledby="payment-title" className="rounded-2xl border border-line bg-white p-4 sm:p-5"><h2 id="payment-title" className="font-semibold">Thanh toán</h2>{order.payments.length ? <ul className="mt-3 divide-y divide-line">{order.payments.map((payment, index) => <li key={`${payment.method}-${index}`} className="py-3 first:pt-0 last:pb-0"><div className="flex items-start justify-between gap-3"><p className="font-medium">{payment.method}</p><span className="text-right text-xs text-muted">{payment.status === 'PENDING' ? 'Chờ thanh toán' : payment.status}</span></div><p className="mt-1 text-sm tabular-nums">{amount(payment.amount, payment.currency)}</p>{payment.paidAt && <p className="mt-1 text-xs text-muted">Ghi nhận {date(payment.paidAt)}</p>}</li>)}</ul> : <p className="mt-3 text-sm text-muted">Chưa có giao dịch thanh toán.</p>}<p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-muted">Xác nhận COD không đồng nghĩa thanh toán thành công. Chỉ ghi nhận thanh toán khi có giao dịch thực tế.</p></section>

        <section aria-labelledby="pricing-title" className="rounded-2xl border border-line bg-white p-4 sm:p-5"><h2 id="pricing-title" className="font-semibold">Tổng kết đơn hàng</h2><dl className="mt-4 space-y-3 text-sm"><div className="flex justify-between gap-3"><dt className="text-muted">Tạm tính</dt><dd className="tabular-nums">{amount(order.pricing.subtotalAmount, order.pricing.currency)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Giảm giá</dt><dd className="tabular-nums">{amount(order.pricing.discountAmount, order.pricing.currency)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Vận chuyển</dt><dd className="tabular-nums">{amount(order.pricing.shippingFee, order.pricing.currency)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Thuế</dt><dd className="tabular-nums">{amount(order.pricing.taxAmount, order.pricing.currency)}</dd></div><div className="flex justify-between gap-3 border-t border-line pt-3 text-base font-semibold"><dt>Tổng cộng</dt><dd className="tabular-nums">{amount(order.pricing.totalAmount, order.pricing.currency)}</dd></div></dl></section>

        <section aria-labelledby="blocked-actions-title" className="rounded-2xl border border-line bg-ice-white p-4 sm:p-5"><h2 id="blocked-actions-title" className="font-semibold">Điều kiện vận hành</h2><ul className="mt-3 space-y-3 text-sm">{order.actionStates.filter((state) => !state.allowed).map((state) => <li key={state.action}><p className="font-medium">{actionLabel(state.action)}</p><p className="mt-1 text-xs leading-5 text-muted">{blockerMessage(state.blocker)}</p></li>)}</ul></section>
      </aside>
    </div>

    <AlertDialog.Root open={dialogAction !== null} onOpenChange={(open) => { if (!open && !submitting) setDialogAction(null); }}>
      <AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-40 bg-deep-ink/35" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-white p-6 shadow-lg">
        <AlertDialog.Title className="text-lg font-semibold">{dialogAction === 'confirm' ? 'Xác nhận đơn COD?' : 'Hủy đơn hàng?'}</AlertDialog.Title>
        <AlertDialog.Description className="mt-2 text-sm leading-6 text-muted">{dialogAction === 'confirm' ? 'Đơn chuyển sang đã xác nhận. Trạng thái thanh toán vẫn là chờ thanh toán.' : `Đơn ${order.orderNumber}. Nếu xác nhận, ${heldQuantity.toLocaleString('vi-VN')} phôi đang giữ sẽ được giải phóng cùng trạng thái đơn.`}</AlertDialog.Description>
        <form onSubmit={(event) => void runCommand(event)}>
          {dialogAction === 'cancel' && <label className="mt-4 block text-sm font-medium">Lý do hủy<textarea autoFocus value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} maxLength={500} rows={3} className={`${inputClass} mt-2 min-h-24 py-3`} required minLength={3} /></label>}
          {commandError && <p role="alert" className="mt-3 text-sm text-danger-strong">{commandError}</p>}
          <div className="mt-5 flex justify-end gap-2"><AlertDialog.Cancel asChild><button type="button" disabled={submitting} onClick={() => setDialogAction(null)} className="min-h-10 rounded-xl border border-line px-3 text-sm font-medium disabled:opacity-50">Quay lại</button></AlertDialog.Cancel><button type="submit" disabled={submitting || (dialogAction === 'cancel' && cancelReason.trim().length < 3)} className="min-h-10 bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-50">{submitting ? 'Đang lưu…' : commandError && command ? 'Thử lại cùng yêu cầu' : dialogAction === 'confirm' ? 'Xác nhận đơn' : 'Xác nhận hủy'}</button></div>
        </form>
      </AlertDialog.Content></AlertDialog.Portal>
    </AlertDialog.Root>
  </main>;
}

function actionLabel(action: string): string {
  const labels: Record<string, string> = { 'start-processing': 'Bắt đầu sản xuất', ship: 'Ghi nhận giao vận', complete: 'Hoàn tất đơn', 'reconcile-payment': 'Đối soát thanh toán' };
  return labels[action] ?? action;
}
