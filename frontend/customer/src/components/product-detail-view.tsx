'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import type { PublicProduct } from '@pod/global';
import { ArrowLeft } from 'lucide-react';
import { ProductImageGallery } from './product-image-gallery';
import { ProductVariantSelector } from './product-variant-selector';
import { getDemoVisual } from '../lib/demo-visuals';

const ProductCustomizer = dynamic(() => import('./product-customizer').then((module) => module.ProductCustomizer), { ssr: false });

function metadataValue(value: string | number | boolean | string[], unit?: string): string {
  const formatted = Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value ? 'Có' : 'Không' : String(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function ProductDetailView({ product }: Readonly<{ product: PublicProduct }>) {
  const initialVariant = product.variants.find((variant) => variant.isDefault && variant.status === 'ACTIVE');
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(initialVariant?.id ?? null);
  const localDemoVisual = getDemoVisual(product.slug);

  return <article className="pb-16 sm:pb-24">
    <div className="storefront-shell pt-6 sm:pt-10"><a href="/products" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Tất cả sản phẩm</a></div>
    <ProductCustomizer product={product} />
    <section className="mt-5 bg-subtle sm:mt-8"><ProductImageGallery product={product} selectedVariantId={selectedVariantId ?? ''} fallbackSource={localDemoVisual} /></section>
    <section className="storefront-shell py-10 text-center sm:py-14"><p className="text-sm text-muted">{product.productType.name}</p><h1 className="storefront-display mx-auto mt-3 max-w-3xl text-3xl font-semibold leading-tight sm:text-5xl">{product.name}</h1><p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-muted">{product.description || 'Một mẫu lót chuột cho góc làm việc của bạn.'}</p></section>
    <section className="storefront-shell grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-start lg:gap-16">
      <div><ProductVariantSelector product={product} {...(selectedVariantId ? { selectedVariantId } : {})} onVariantChange={setSelectedVariantId} /><div className="mt-6 border-t border-line pt-5 text-sm leading-6 text-muted"><p className="font-medium text-ink">Mua hàng online đang được hoàn thiện</p><p className="mt-1">Giá hiển thị theo biến thể bạn chọn.</p></div></div>
      <div className="border-t border-line pt-5"><h2 className="text-sm font-semibold">Thông tin sản phẩm</h2><p className="mt-3 whitespace-pre-line text-sm leading-7 text-muted">{product.description || 'Thông tin mô tả đang được cập nhật.'}</p>{product.metadata.length > 0 && <section aria-labelledby="specifications-title" className="mt-8 border-t border-line pt-6"><h2 id="specifications-title" className="text-sm font-semibold">Đặc điểm</h2><dl className="mt-3 divide-y divide-line">{product.metadata.map((field) => <div key={field.code} className="flex items-start justify-between gap-4 py-3 text-sm"><dt className="text-muted">{field.name}</dt><dd className="text-right font-medium">{metadataValue(field.value, field.unit)}</dd></div>)}</dl></section>}{product.categories.length > 0 && <div className="mt-8 flex flex-wrap gap-2">{product.categories.map((category) => <span key={category.id} className="rounded-full border border-line px-3 py-1.5 text-xs font-medium">{category.name}</span>)}</div>}</div>
    </section>
  </article>;
}
