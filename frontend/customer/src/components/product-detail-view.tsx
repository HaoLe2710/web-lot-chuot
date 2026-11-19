'use client';

import { useState } from 'react';
import type { PublicProduct } from '@pod/global';
import { ArrowLeft } from 'lucide-react';
import { ProductImageGallery } from './product-image-gallery';
import { ProductVariantSelector } from './product-variant-selector';

function metadataValue(value: string | number | boolean | string[], unit?: string): string {
  const formatted = Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value ? 'Có' : 'Không' : String(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function ProductDetailView({ product }: Readonly<{ product: PublicProduct }>) {
  const initialVariant = product.variants.find((variant) => variant.isDefault && variant.status === 'ACTIVE');
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(initialVariant?.id ?? null);

  return <article className="mx-auto max-w-7xl pt-6">
    <a href="/products" className="inline-flex items-center gap-2 text-xs font-semibold text-muted hover:text-vivid-cobalt"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Tất cả sản phẩm</a>
    <div className="mt-5 grid gap-7 lg:grid-cols-[minmax(0,1.05fr)_minmax(22rem,.95fr)] lg:gap-12">
      <section className="min-w-0">
        <ProductImageGallery product={product} selectedVariantId={selectedVariantId ?? ''} />
        <div className="mt-5 rounded-2xl border border-line bg-white p-5"><h2 className="text-sm font-semibold">Thông tin sản phẩm</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-deep-ink/75">{product.description || 'Thông tin mô tả đang được cập nhật.'}</p>{product.categories.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{product.categories.map((category) => <span key={category.id} className="rounded-full bg-ice-white px-3 py-1.5 text-xs font-medium">{category.name}</span>)}</div>}</div>
      </section>
      <section className="min-w-0"><p className="text-xs font-bold uppercase tracking-[.15em] text-vivid-cobalt">{product.productType.name}</p><h1 className="mt-2 text-3xl font-semibold leading-tight tracking-[-.045em] sm:text-4xl">{product.name}</h1><p className="mt-3 text-sm text-muted">Sản phẩm đang được xuất bản.</p><div className="mt-6"><ProductVariantSelector product={product} {...(selectedVariantId ? { selectedVariantId } : {})} onVariantChange={setSelectedVariantId} /></div>
        {product.metadata.length > 0 && <section aria-labelledby="specifications-title" className="mt-5 rounded-3xl border border-line bg-white p-5 sm:p-6"><h2 id="specifications-title" className="text-sm font-semibold">Đặc điểm</h2><dl className="mt-3 divide-y divide-line">{product.metadata.map((field) => <div key={field.code} className="flex items-start justify-between gap-4 py-3 text-sm"><dt className="text-muted">{field.name}</dt><dd className="text-right font-medium">{metadataValue(field.value, field.unit)}</dd></div>)}</dl></section>}
        <div className="mt-5 rounded-2xl bg-[#FFF4D6] p-4 text-xs leading-5 text-[#715616]">Tùy chỉnh và thêm vào giỏ chưa khả dụng. Giá hiển thị lấy trực tiếp từ biến thể đang chọn.</div>
      </section>
    </div>
  </article>;
}
