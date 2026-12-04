import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductDetailView } from '@/components/product-detail-view';
import { StorefrontFooter } from '@/components/storefront-footer';
import { StorefrontHeader } from '@/components/storefront-header';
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
  if (!result.ok) return { title: 'Sản phẩm | deskmat' };
  const description = result.product.description?.slice(0, 300) || `${result.product.name} · ${result.product.productType.name}`;
  const canonical = siteUrl(slug);
  const defaultVariant = result.product.variants.find((variant) => variant.isDefault) ?? result.product.variants[0];
  const shareImage = result.product.media.find((media) => media.isPrimary) ?? result.product.media[0]
    ?? defaultVariant?.media.find((media) => media.isPrimary) ?? defaultVariant?.media[0];
  return {
    title: `${result.product.name} | deskmat`,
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
  if (!result.ok) return <main className="grid min-h-screen place-items-center bg-paper p-5"><section role="alert" className="w-full max-w-lg border-t border-line py-7"><p className="text-sm font-medium text-muted">Bộ sưu tập</p><h1 className="mt-2 text-2xl font-semibold text-ink">Sản phẩm chưa sẵn sàng</h1><p className="mt-2 text-sm leading-6 text-muted">Mẫu này chưa thể hiển thị lúc này. Hãy quay lại bộ sưu tập để xem các mẫu khác.</p><Link href="/products" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">← Về bộ sưu tập</Link></section></main>;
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

  return <div className="min-h-screen bg-paper"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeStructuredData }} />
    <StorefrontHeader active="products" />
    <main id="main-content"><ProductDetailView product={product} /></main>
    <StorefrontFooter />
  </div>;
}
