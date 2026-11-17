import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowLeft, Image as ImageIcon } from 'lucide-react';
import { ProductVariantSelector } from '@/components/product-variant-selector';
import { getPublicProduct } from '@/lib/catalog';

type PageProps = Readonly<{ params: Promise<{ slug: string }> }>;

function siteUrl(slug: string): string | undefined {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  if (!base) return undefined;
  try { return new URL(`/products/${encodeURIComponent(slug)}`, base).toString(); } catch { return undefined; }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPublicProduct(slug);
  if (!result.ok) return { title: 'Sản phẩm | In theo cách của bạn' };
  const description = result.product.description?.slice(0, 300) || `${result.product.name} · ${result.product.productType.name}`;
  const canonical = siteUrl(slug);
  return {
    title: `${result.product.name} | In theo cách của bạn`,
    description,
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: { title: result.product.name, description, type: 'website', ...(canonical ? { url: canonical } : {}) },
  };
}

function metadataValue(value: string | number | boolean | string[], unit?: string): string {
  const formatted = Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value ? 'Có' : 'Không' : String(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export default async function ProductDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const result = await getPublicProduct(slug);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <main className="grid min-h-screen place-items-center bg-page p-5"><section role="alert" className="w-full max-w-lg rounded-3xl border border-line bg-white p-7"><p className="text-xs font-bold uppercase tracking-[.15em] text-vivid-cobalt">Product catalog</p><h1 className="mt-2 text-2xl font-semibold">Không tải được sản phẩm</h1><p className="mt-2 text-sm leading-6 text-muted">{result.message}</p><a href="/products" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-vivid-cobalt"><ArrowLeft className="h-4 w-4" />Về catalog</a></section></main>;
  const product = result.product;
  const canonical = siteUrl(product.slug);
  const defaultVariant = product.variants.find((variant) => variant.isDefault) ?? product.variants[0];
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    ...(product.description ? { description: product.description } : {}),
    ...(canonical ? { url: canonical } : {}),
    category: product.categories.map((category) => category.name).join(', '),
    ...(defaultVariant ? { offers: { '@type': 'Offer', price: defaultVariant.price, priceCurrency: defaultVariant.currency, ...(canonical ? { url: canonical } : {}) } } : {}),
  };
  const safeStructuredData = JSON.stringify(structuredData).replace(/</g, '\\u003c');

  return <main className="min-h-screen bg-page px-4 pb-12 pt-4 sm:px-7 lg:px-12"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeStructuredData }} />
    <header className="mx-auto flex max-w-7xl items-center justify-between border-b border-line pb-4"><a href="/" className="flex items-center gap-3 text-sm font-semibold tracking-tight"><span className="grid h-9 w-9 grid-cols-2 gap-1 rounded-xl bg-vivid-cobalt p-2"><span className="rounded-sm bg-white"/><span className="rounded-sm bg-sunny-yellow"/><span className="rounded-sm bg-vibrant-coral"/><span className="rounded-sm bg-white"/></span>In theo cách của bạn</a><a href="/products" className="text-sm font-semibold text-vivid-cobalt">Catalog</a></header>
    <article className="mx-auto max-w-7xl pt-6"><a href="/products" className="inline-flex items-center gap-2 text-xs font-semibold text-muted hover:text-vivid-cobalt"><ArrowLeft className="h-4 w-4" />Tất cả sản phẩm</a><div className="mt-5 grid gap-7 lg:grid-cols-[minmax(0,1.05fr)_minmax(22rem,.95fr)] lg:gap-12"><section className="min-w-0"><div className="customer-grid relative grid min-h-[22rem] place-items-center overflow-hidden rounded-[2rem] border border-line bg-ice-white sm:min-h-[32rem]"><div className="absolute left-5 top-5 rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-muted">{product.productType.name}</div><div className="grid h-20 w-20 place-items-center rounded-[1.8rem] border border-line bg-white/80 text-vivid-cobalt"><ImageIcon className="h-9 w-9" aria-hidden="true" /></div><p className="absolute bottom-5 left-5 right-5 text-center text-xs text-muted">{product.media.length ? 'Ảnh sản phẩm chưa có liên kết công khai để hiển thị.' : 'Ảnh sản phẩm chưa được đính kèm.'}</p></div><div className="mt-5 rounded-2xl border border-line bg-white p-5"><h2 className="text-sm font-semibold">Thông tin sản phẩm</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-deep-ink/75">{product.description || 'Thông tin mô tả đang được cập nhật.'}</p>{product.categories.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{product.categories.map((category) => <span key={category.id} className="rounded-full bg-ice-white px-3 py-1.5 text-xs font-medium">{category.name}</span>)}</div>}</div></section>
      <section className="min-w-0"><p className="text-xs font-bold uppercase tracking-[.15em] text-vivid-cobalt">{product.productType.name}</p><h1 className="mt-2 text-3xl font-semibold leading-tight tracking-[-.045em] sm:text-4xl">{product.name}</h1><p className="mt-3 text-sm text-muted">Sản phẩm đang được xuất bản.</p><div className="mt-6"><ProductVariantSelector product={product} /></div>{product.metadata.length > 0 && <section aria-labelledby="specifications-title" className="mt-5 rounded-3xl border border-line bg-white p-5 sm:p-6"><h2 id="specifications-title" className="text-sm font-semibold">Đặc điểm</h2><dl className="mt-3 divide-y divide-line">{product.metadata.map((field) => <div key={field.code} className="flex items-start justify-between gap-4 py-3 text-sm"><dt className="text-muted">{field.name}</dt><dd className="text-right font-medium">{metadataValue(field.value, field.unit)}</dd></div>)}</dl></section>}<div className="mt-5 rounded-2xl bg-[#FFF4D6] p-4 text-xs leading-5 text-[#715616]">Tùy chỉnh và thêm vào giỏ chưa khả dụng. Giá hiển thị lấy trực tiếp từ biến thể đang chọn.</div></section></div></article>
    <footer className="mx-auto mt-12 max-w-7xl border-t border-line pt-4 text-xs text-muted">Không hiển thị thông tin tồn kho hoặc thông số sản xuất chưa được xác nhận.</footer>
  </main>;
}
