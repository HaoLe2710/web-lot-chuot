import { notFound } from 'next/navigation';
import { ProductCustomizer } from '@/components/product-customizer';
import { getPublicProduct, getPublicProducts } from '@/lib/catalog';
import { customizerFixture } from '@/lib/customizer-fixtures';

type PageProps = Readonly<{ params: Promise<{ kind: string }>; searchParams: Promise<{ product?: string | string[] }> }>;

function first(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }
function matchesKind(product: { productType: { code: string; name: string }; slug: string }, kind: 'phone-case' | 'desk-mat') {
  const value = `${product.productType.code} ${product.productType.name} ${product.slug}`.toLowerCase();
  return kind === 'phone-case' ? /phone|iphone|case|ốp/.test(value) : /mat|mouse|desk|chuot|chuột/.test(value);
}

export default async function CustomizeProductPage({ params, searchParams }: PageProps) {
  const { kind: rawKind } = await params;
  if (rawKind !== 'phone-case' && rawKind !== 'desk-mat') notFound();
  const kind = rawKind as 'phone-case' | 'desk-mat';
  const query = await searchParams;
  const slug = first(query.product);
  const selected = slug ? await getPublicProduct(slug) : null;
  const fallback = selected?.ok ? selected : await getPublicProducts({ page: 1, pageSize: 100, sort: '-createdAt' });
  const product = fallback.ok && 'product' in fallback ? fallback.product : fallback.ok ? fallback.data.find((item) => matchesKind(item, kind)) : undefined;
  if (!product || !('variants' in product)) return <main className="customizer-page"><ProductCustomizer product={customizerFixture(kind)} /></main>;
  return <main className="customizer-page"><ProductCustomizer product={product} /></main>;
}
