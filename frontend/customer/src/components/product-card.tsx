import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { PublicProductListItem } from '@pod/global';
import { formatPriceRange } from '@pod/global';
import { ProductCardMedia } from './product-card-media';

export function ProductCard({ product, imageOverride }: Readonly<{ product: PublicProductListItem; imageOverride?: string | undefined }>) {
  const cover = product.media.find((item) => item.isPrimary) ?? product.media[0];
  return <article className="group overflow-hidden">
    <Link href={`/products/${product.slug}`} className="block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink">
      <div className="relative grid aspect-[1.65/1] place-items-center overflow-hidden bg-subtle transition-transform group-hover:-translate-y-0.5">
        <ProductCardMedia source={imageOverride ?? cover?.thumbnailUrl} alt={product.name} />
      </div>
      <div className="pt-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-medium text-muted">{product.productType.name}</p><h2 className="mt-1 line-clamp-2 text-base font-semibold leading-6 text-ink transition-colors group-hover:text-muted">{product.name}</h2><p className="mt-1.5 truncate text-xs text-muted">{product.categories.map((category) => category.name).join(', ') || 'Sản phẩm in'}</p></div><ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" /></div><p className="mt-4 text-sm font-semibold tabular-nums text-ink">{formatPriceRange(product.minPrice, product.maxPrice)}</p></div>
    </Link>
  </article>;
}
