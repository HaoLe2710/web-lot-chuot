import Link from 'next/link';
import { ArrowUpRight, Image as ImageIcon } from 'lucide-react';
import type { PublicProductListItem } from '@pod/global';
import { formatPriceRange } from '@pod/global';

export function ProductCard({ product }: Readonly<{ product: PublicProductListItem }>) {
  return <article className="group overflow-hidden rounded-3xl border border-line bg-white transition-all hover:-translate-y-0.5 hover:shadow-[0_22px_60px_-42px_rgba(27,33,48,.4)]">
    <Link href={`/products/${product.slug}`} className="block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-vivid-cobalt">
      <div className="customer-grid relative grid aspect-[1.18/1] place-items-center overflow-hidden bg-ice-white">
        <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-muted">{product.productType.name}</span>
        <span className="grid h-16 w-16 place-items-center rounded-[1.4rem] border border-white bg-white/80 text-vivid-cobalt shadow-sm transition-transform group-hover:scale-105"><ImageIcon className="h-7 w-7" aria-hidden="true" /></span>
        <span className="absolute bottom-4 left-4 text-[11px] font-medium text-muted">Ảnh sẽ hiển thị khi có liên kết công khai</span>
      </div>
      <div className="p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="line-clamp-2 text-base font-semibold leading-6 tracking-tight group-hover:text-vivid-cobalt">{product.name}</h2><p className="mt-1.5 truncate text-xs text-muted">{product.categories.map((category) => category.name).join(' · ') || 'Sản phẩm POD'}</p></div><ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" /></div><p className="mt-4 text-sm font-semibold tabular-nums">{formatPriceRange(product.minPrice, product.maxPrice)}</p></div>
    </Link>
  </article>;
}
