'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { InventoryDetail, InventoryItemInput, InventoryItemPatch } from '@pod/global';
import { api } from '@/lib/api';

const formSchema = z.object({
  code: z.string().trim().min(2, 'Nhập mã vật tư.').max(120).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/, 'Dùng chữ cái, số và dấu gạch nối.'),
  name: z.string().trim().min(1, 'Nhập tên vật tư.').max(240),
  itemType: z.string().trim().min(1, 'Nhập loại vật tư.').max(80),
  specificationsText: z.string().refine((value) => {
    try {
      const parsed: unknown = JSON.parse(value || '{}');
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) && Object.keys(parsed).length <= 50;
    } catch { return false; }
  }, 'Thông số phải là một đối tượng JSON hợp lệ, tối đa 50 thuộc tính.'),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});
type FormValues = z.infer<typeof formSchema>;
const defaultValues: FormValues = { code: '', name: '', itemType: '', specificationsText: '{}', status: 'ACTIVE' };
const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10';

export function InventoryItemForm({ itemId }: Readonly<{ itemId?: string }>) {
  const router = useRouter();
  const [loading, setLoading] = useState(Boolean(itemId));
  const [item, setItem] = useState<InventoryDetail['item'] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues });

  useEffect(() => {
    if (!itemId) return;
    let active = true;
    void api.GET('/api/v1/admin/inventory/items/{id}', { params: { path: { id: itemId } } }).then((result) => {
      if (!active) return;
      if (result.error) {
        setError(result.error.detail ?? 'Không tải được vật tư.');
      } else {
        setItem(result.data.data.item);
        reset({
          code: result.data.data.item.code,
          name: result.data.data.item.name,
          itemType: result.data.data.item.itemType,
          specificationsText: JSON.stringify(result.data.data.item.specifications, null, 2),
          status: result.data.data.item.status,
        });
      }
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setError('Không kết nối được API kho vật tư.');
      setLoading(false);
    });
    return () => { active = false; };
  }, [itemId, reset]);

  async function save(values: FormValues) {
    setError('');
    setBusy(true);
    const specifications = JSON.parse(values.specificationsText) as NonNullable<InventoryItemInput['specifications']>;
    if (itemId) {
      const body: InventoryItemPatch = {
        code: values.code.toUpperCase(),
        name: values.name,
        itemType: values.itemType,
        specifications,
        status: values.status,
      };
      const result = await api.PATCH('/api/v1/admin/inventory/items/{id}', { params: { path: { id: itemId } }, body });
      if (result.error) {
        setError(result.error.detail ?? 'Không cập nhật được vật tư.');
        setBusy(false);
        return;
      }
      router.push(`/inventory/${itemId}`);
      router.refresh();
      return;
    }

    const body: InventoryItemInput = { code: values.code.toUpperCase(), name: values.name, itemType: values.itemType, specifications, unit: 'piece' };
    const result = await api.POST('/api/v1/admin/inventory/items', { body });
    if (result.error) {
      setError(result.error.detail ?? 'Không tạo được vật tư.');
      setBusy(false);
      return;
    }
    router.push(`/inventory/${result.data.data.id}`);
    router.refresh();
  }

  if (loading) return <div role="status" className="mx-auto max-w-3xl animate-pulse rounded-2xl border border-line bg-white p-7 text-sm text-muted">Đang tải thông tin vật tư…</div>;
  if (itemId && error && !item) return <section className="mx-auto max-w-3xl rounded-2xl border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không tải được vật tư</h1><p role="alert" className="mt-2 text-sm text-[#9A3412]">{error}</p><Link href="/inventory" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Về kho hàng</Link></section>;

  return <div className="mx-auto max-w-3xl">
    <Link href={itemId ? `/inventory/${itemId}` : '/inventory'} className="text-xs font-semibold text-vivid-cobalt hover:underline">← {itemId ? 'Chi tiết vật tư' : 'Kho hàng'}</Link>
    <p className="mt-4 text-xs font-bold uppercase tracking-[.16em] text-vivid-cobalt">Inventory management</p>
    <h1 className="mt-1 text-3xl font-semibold tracking-[-.04em]">{itemId ? 'Chỉnh sửa vật tư' : 'Tạo vật tư'}</h1>
    <p className="mt-2 text-sm text-deep-ink/70">Số lượng bắt đầu bằng 0. Nhập kho và điều chỉnh được ghi thành chứng từ riêng.</p>
    {error && <div role="alert" className="mt-5 rounded-xl border border-[#F0C4B7] bg-[#FFF4F0] p-4 text-sm text-[#8F3220]">{error}</div>}
    <form onSubmit={(event) => void handleSubmit(save)(event)} className="mt-5 space-y-5 rounded-2xl border border-line bg-white p-5 sm:p-7">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="inventory-code" className="mb-1.5 block text-sm font-medium">Mã vật tư</label><input id="inventory-code" autoComplete="off" {...register('code')} className={inputClass} placeholder="MAT-MOUSEPAD-9040" aria-invalid={Boolean(errors.code)} />{errors.code && <p role="alert" className="mt-1 text-xs text-[#9A3412]">{errors.code.message}</p>}</div>
        <div><label htmlFor="inventory-name" className="mb-1.5 block text-sm font-medium">Tên vật tư</label><input id="inventory-name" {...register('name')} className={inputClass} placeholder="Phôi lót chuột 90 × 40 cm" aria-invalid={Boolean(errors.name)} />{errors.name && <p role="alert" className="mt-1 text-xs text-[#9A3412]">{errors.name.message}</p>}</div>
        <div><label htmlFor="inventory-type" className="mb-1.5 block text-sm font-medium">Loại vật tư</label><input id="inventory-type" {...register('itemType')} className={inputClass} placeholder="Phôi nền" aria-invalid={Boolean(errors.itemType)} />{errors.itemType && <p role="alert" className="mt-1 text-xs text-[#9A3412]">{errors.itemType.message}</p>}</div>
        <div><label className="mb-1.5 block text-sm font-medium">Đơn vị</label><div className={`${inputClass} flex items-center bg-ice-white text-deep-ink/75`}>piece</div><p className="mt-1 text-[11px] text-muted">MVP chỉ quản lý số lượng nguyên theo từng piece.</p></div>
        {itemId && <div><label htmlFor="inventory-status" className="mb-1.5 block text-sm font-medium">Trạng thái</label><select id="inventory-status" {...register('status')} className={inputClass}><option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Ngừng sử dụng</option></select><p className="mt-1 text-[11px] text-muted">Chỉ có thể ngừng dùng khi vật tư không còn Variant liên kết hoặc reservation đang giữ.</p></div>}
      </div>
      <div><label htmlFor="inventory-specifications" className="mb-1.5 block text-sm font-medium">Thông số linh hoạt (JSON)</label><textarea id="inventory-specifications" rows={7} spellCheck={false} {...register('specificationsText')} className="w-full rounded-xl border border-line bg-white px-3 py-2 font-mono text-xs outline-none focus:border-vivid-cobalt" aria-invalid={Boolean(errors.specificationsText)} />{errors.specificationsText && <p role="alert" className="mt-1 text-xs text-[#9A3412]">{errors.specificationsText.message}</p>}<p className="mt-1 text-[11px] text-muted">Ví dụ: {`{"size":"900x400mm","color":"black"}`}. Không có trường quantity trong biểu mẫu này.</p></div>
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><Link href={itemId ? `/inventory/${itemId}` : '/inventory'} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold">Hủy</Link><button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu…' : itemId ? 'Lưu thay đổi' : 'Tạo vật tư'}</button></div>
    </form>
  </div>;
}
