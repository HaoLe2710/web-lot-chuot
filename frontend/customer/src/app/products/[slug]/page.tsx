import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProductDetailView } from '@/components/product-detail-view';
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
  const defaultVariant = result.product.variants.find((variant) => variant.isDefault) ?? result.product.variants[0];
  const shareImage = result.product.media.find((media) => media.isPrimary) ?? result.product.media[0]
    ?? defaultVariant?.media.find((media) => media.isPrimary) ?? defaultVariant?.media[0];
  return {
    title: `${result.product.name} | In theo cách của bạn`,
    description,
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      title: result.product.name,
      description,
      type: 'website',
      ...(canonical ? { url: canonical } : {}),
      ...(shareImage ? { images: [{ url: shareImage.url, width: shareImage.widthPx ?? undefined, height: shareImage.heightPx ?? undefined, alt: result.product.name }] } : {}),
    },
    ...(shareImage ? { twitter: { card: 'summary_large_image', images: [shareImage.url], title: result.product.name, description } } : {}),
  };
}

export default async function ProductDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const result = await getPublicProduct(slug);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <main className="grid min-h-screen place-items-center bg-page p-5"><section role="alert" className="w-full max-w-lg rounded-3xl border border-line bg-white p-7"><p className="text-xs font-bold uppercase tracking-[.15em] text-vivid-cobalt">Product catalog</p><h1 className="mt-2 text-2xl font-semibold">Không tải được sản phẩm</h1><p className="mt-2 text-sm leading-6 text-muted">{result.message}</p><a href="/products" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-vivid-cobalt">← Về catalog</a></section></main>;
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
    <ProductDetailView product={product} />
    <footer className="mx-auto mt-12 max-w-7xl border-t border-line pt-4 text-xs text-muted">Không hiển thị thông tin tồn kho hoặc thông số sản xuất chưa được xác nhận.</footer>
  </main>;
}
