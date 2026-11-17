'use client';

import { useMemo, useState } from 'react';
import type { PublicProduct } from '@pod/global';
import { formatVnd } from '@pod/global';

export function ProductVariantSelector({
  product,
  selectedVariantId: selectedIdProp,
  onVariantChange,
}: Readonly<{ product: PublicProduct; selectedVariantId?: string; onVariantChange?: (variantId: string) => void }>) {
  const initialVariant = product.variants.find((variant) => variant.isDefault) ?? product.variants[0];
  const [internalSelectedId, setInternalSelectedId] = useState(initialVariant?.id ?? '');
  const selectedId = selectedIdProp ?? internalSelectedId;
  const selectedVariant = useMemo(() => product.variants.find((variant) => variant.id === selectedId) ?? initialVariant, [initialVariant, product.variants, selectedId]);

  if (!selectedVariant) return <p role="status" className="rounded-xl bg-[#FFF4D6] p-3 text-sm text-[#7A5700]">Chưa có biến thể đang hoạt động.</p>;

  function variantLabel(variant: PublicProduct['variants'][number]): string {
    const values = product.optionConfig.options.map((option) => variant.optionValues[option.code]).filter(Boolean);
    return values.length ? values.join(' · ') : variant.sku;
  }

  return <div className="rounded-3xl border border-line bg-white p-5 sm:p-6"><fieldset><legend className="text-sm font-semibold">Chọn phiên bản</legend><div className="mt-3 grid gap-2 sm:grid-cols-2">{product.variants.map((variant) => <button key={variant.id} type="button" aria-pressed={selectedId === variant.id} onClick={() => { setInternalSelectedId(variant.id); onVariantChange?.(variant.id); }} className={`min-h-12 rounded-xl border px-3 text-left text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt ${selectedId === variant.id ? 'border-vivid-cobalt bg-[#EAF0FF] text-vivid-cobalt' : 'border-line hover:border-vivid-cobalt/50'}`}><span className="flex items-center justify-between gap-2"><span className="truncate">{variantLabel(variant)}</span><span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${selectedId === variant.id ? 'bg-vivid-cobalt' : 'border border-line bg-white'}`} /></span></button>)}</div></fieldset><div className="mt-5 border-t border-line pt-4"><p className="text-xs text-muted">Giá phiên bản đã chọn</p><p aria-live="polite" className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{formatVnd(selectedVariant.price)}</p><p className="mt-1 text-xs text-muted">SKU: <span className="font-mono">{selectedVariant.sku}</span></p></div><p className="mt-4 rounded-xl bg-ice-white px-3 py-2.5 text-xs leading-5 text-deep-ink/75">Thông tin tồn kho chưa được tích hợp. Việc hiển thị sản phẩm không xác nhận khả năng giao hàng.</p></div>;
}
