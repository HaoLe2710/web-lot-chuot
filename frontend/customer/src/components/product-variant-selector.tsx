'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PublicProduct } from '@pod/global';
import { formatVnd } from '@pod/global';
import { chooseOptionValue, matchSelectedVariant, selectionMatchCount, valueAvailability, type OptionSelections } from './variant-selector-logic';

function selectionFor(variant: PublicProduct['variants'][number] | undefined): OptionSelections {
  return variant ? { ...variant.optionValues } : {};
}

export function ProductVariantSelector({
  product,
  selectedVariantId: selectedIdProp,
  onVariantChange,
}: Readonly<{ product: PublicProduct; selectedVariantId?: string; onVariantChange?: (variantId: string | null) => void }>) {
  const defaultVariant = product.variants.find((variant) => variant.isDefault && variant.status === 'ACTIVE');
  const [selections, setSelections] = useState<OptionSelections>(() => selectionFor(defaultVariant));
  const selectedVariant = useMemo(() => matchSelectedVariant(product, selections), [product, selections]);
  const counts = useMemo(() => selectionMatchCount(product, selections), [product, selections]);

  useEffect(() => {
    if (!selectedIdProp) return;
    const selected = product.variants.find((variant) => variant.id === selectedIdProp && variant.status === 'ACTIVE');
    if (selected) setSelections(selectionFor(selected));
  }, [product, selectedIdProp]);

  useEffect(() => {
    onVariantChange?.(selectedVariant?.id ?? null);
  }, [onVariantChange, selectedVariant?.id]);

  function select(code: string, value: string) {
    const next = chooseOptionValue(product, selections, code, value);
    setSelections(next);
    const nextVariant = matchSelectedVariant(product, next);
    onVariantChange?.(nextVariant?.id ?? null);
  }

  function reset() {
    setSelections({});
    onVariantChange?.(null);
  }

  const selectedCombinationIsInactive = counts.active === 0 && counts.inactive > 0;
  const incompleteDimensions = product.optionConfig.options.filter((option) => option.required !== false && option.values.length > 1 && !selections[option.code]);

  return <div className="rounded-3xl border border-line bg-white p-5 sm:p-6">
    <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold">Chọn cấu hình sản phẩm</h2><p className="mt-1 text-xs text-muted">Chọn các thuộc tính cần thiết; tổ hợp không bán được sẽ bị khóa.</p></div><button type="button" onClick={reset} disabled={Object.keys(selections).length === 0} className="min-h-9 rounded-lg border border-line px-3 text-xs font-semibold text-vivid-cobalt disabled:cursor-not-allowed disabled:opacity-40">Đặt lại</button></div>
    {product.optionConfig.options.length === 0 ? <p className="mt-4 rounded-xl bg-ice-white p-3 text-sm text-muted">Sản phẩm này không có thuộc tính để lựa chọn.</p> : <div className="mt-5 space-y-4">{product.optionConfig.options.map((option) => <fieldset key={option.code}><legend className="text-xs font-semibold">{option.label}{option.required ? ' *' : ''}{selections[option.code] ? <span className="ml-2 font-normal text-muted">Đã chọn: {option.valueLabels?.[selections[option.code]!] ?? selections[option.code]}</span> : <span className="ml-2 font-normal text-muted">Chưa chọn</span>}</legend><div className="mt-2 flex flex-wrap gap-2">{option.values.map((value) => {
          const availability = valueAvailability(product, selections, option.code, value);
          const label = option.valueLabels?.[value] ?? value;
          const active = selections[option.code] === value;
          return <button key={value} type="button" disabled={!availability.active} aria-pressed={active} onClick={() => select(option.code, value)} className={`min-h-10 rounded-full border px-4 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt disabled:cursor-not-allowed disabled:opacity-45 ${active ? 'border-vivid-cobalt bg-vivid-cobalt text-white' : 'border-line bg-white hover:border-vivid-cobalt/50'}`}><span>{label}</span>{!availability.active && <span className="ml-1.5 text-[10px]">{availability.exists ? '· Tạm ngừng' : '· Không có'}</span>}</button>;
        })}</div></fieldset>)}</div>}
    <div aria-live="polite" className="mt-5 border-t border-line pt-4">
      {selectedVariant ? <><p className={`text-xs font-semibold ${selectedVariant.availability === 'AVAILABLE' ? 'text-[#17643A]' : selectedVariant.availability === 'OUT_OF_STOCK' ? 'text-[#8F3220]' : 'text-[#626B7A]'}`}>{selectedVariant.availability === 'AVAILABLE' ? 'Còn phôi' : selectedVariant.availability === 'OUT_OF_STOCK' ? 'Hết phôi' : 'Không khả dụng'}</p><p className="mt-1 text-xs text-muted">Giá cấu hình đã chọn</p>{selectedVariant.price ? <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{formatVnd(selectedVariant.price)}</p> : <p className="mt-1 text-sm text-muted">Giá đang được cập nhật.</p>}{selectedVariant.sku && <p className="mt-1 text-xs text-muted">Mã sản phẩm: <span className="font-mono">{selectedVariant.sku}</span></p>}</> : incompleteDimensions.length > 0 ? <p className="text-sm text-muted">Hãy chọn: {incompleteDimensions.map((option) => option.label).join(', ')}.</p> : selectedCombinationIsInactive ? <p className="text-sm font-medium text-[#8F3220]">Tổ hợp này không còn được bán. Chọn một tổ hợp đang hoạt động.</p> : counts.active > 1 ? <p className="text-sm text-muted">Còn nhiều tổ hợp phù hợp. Chọn thêm thuộc tính để xem giá chính xác.</p> : counts.active === 0 && Object.keys(selections).length > 0 ? <p className="text-sm text-muted">Không có tổ hợp sản phẩm cho lựa chọn này.</p> : <p className="text-sm text-muted">Chọn thuộc tính để xem cấu hình và giá.</p>}
    </div>
  </div>;
}
