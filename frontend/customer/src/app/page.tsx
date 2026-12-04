import Image from 'next/image';
import Link from 'next/link';
import { AlertCircle, ArrowRight } from 'lucide-react';
import type { PublicCategory, PublicProductListItem } from '@pod/global';
import { ProductCardMedia } from '@/components/product-card-media';
import { HeroCrossfade } from '@/components/hero-crossfade';
import { StorefrontFooter } from '@/components/storefront-footer';
import { StorefrontHeader } from '@/components/storefront-header';
import { getPublicCategories, getPublicProduct, getPublicProducts } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

const HERO_IMAGE = '/storefront-assets/hero-v3.webp';

function compactPriceRange(minPrice: string | null, maxPrice: string | null) {
  const min = Number(minPrice);
  const max = Number(maxPrice);
  if (!Number.isFinite(min)) return 'Price pending';
  const minLabel = `${Math.round(min / 1000)}k₫`;
  return Number.isFinite(max) && max !== min ? `${minLabel}+` : minLabel;
}

function CatalogStatus({ result }: Readonly<{ result: { ok: boolean } }>) {
  const message = result.ok ? 'Các mẫu mới đang được cập nhật. Hãy quay lại sau.' : 'Bộ sưu tập chưa thể tải lúc này. Hãy thử lại sau.';
  return <div role="alert" className="flex items-start justify-center gap-3 border-t border-line py-6 text-sm text-muted"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-ink" aria-hidden="true" /><p>{message}</p></div>;
}

function SectionHeading({ id, title, body, centered = false }: Readonly<{ id?: string; title: string; body?: string; centered?: boolean }>) {
  return <div className={centered ? 'home-section-heading home-section-heading--centered' : 'home-section-heading'}>
    <h2 id={id} className="home-display">{title}</h2>
    {body && <p>{body}</p>}
  </div>;
}

async function getDevelopmentVisual(slug: string, index: number): Promise<string | undefined> {
  if (process.env.NODE_ENV === 'production') return undefined;
  const { getDemoVisual } = await import('@/lib/demo-visuals');
  return getDemoVisual(slug, index);
}

async function ProductVisual({ product, index }: Readonly<{ product: PublicProductListItem; index: number }>) {
  const cover = product.media.find((item) => item.isPrimary) ?? product.media[0];
  const visual = await getDevelopmentVisual(product.slug, index) ?? cover?.thumbnailUrl;
  return <ProductCardMedia source={visual} alt={product.name} eager={visual !== undefined && index < 9} />;
}

function ProductTile({ product, index }: Readonly<{ product: PublicProductListItem; index: number }>) {
  return <Link href={`/products/${product.slug}`} className="home-product-tile group">
    <div className="home-product-image"><ProductVisual product={product} index={index} /><span className="home-price-badge">{compactPriceRange(product.minPrice, product.maxPrice)}</span></div>
    <span className="sr-only">{product.name}</span>
  </Link>;
}

function PopularSpotlight({ products }: Readonly<{ products: PublicProductListItem[] }>) {
  return <section aria-labelledby="popular-title" className="home-section home-section--spotlight">
    <div className="storefront-shell">
      <SectionHeading id="popular-title" title="ALL TIME POPULAR" centered />
      <div className="home-spotlight-grid">{products.slice(0, 9).map((product, index) => <ProductTile key={product.id} product={product} index={index} />)}</div>
    </div>
  </section>;
}

function DesignRail({ products }: Readonly<{ products: PublicProductListItem[] }>) {
  const rows = [products, [...products.slice(7), ...products.slice(0, 7)], [...products.slice(14), ...products.slice(0, 14)]];
  return <div className="home-design-rail">{rows.map((row, rowIndex) => <div key={rowIndex} className="home-design-row">{row.map((product, index) => <ProductTile key={product.id} product={product} index={index + rowIndex * 10 + 9} />)}</div>)}</div>;
}

function DemoReviews({ products }: Readonly<{ products: PublicProductListItem[] }>) {
  if (process.env.NODE_ENV === 'production') return null;
  return <section aria-labelledby="reviews-title" className="home-reviews">
    <div className="storefront-shell">
      <SectionHeading id="reviews-title" title="Reviews" centered />
      <div className="home-review-score"><strong>5/5</strong><span aria-hidden="true">★★★★★</span><small>Development preview · review source chưa kết nối</small></div>
      <div className="home-review-grid">{products.slice(0, 4).map((product, index) => <article key={product.id} className="home-review-card"><div className="home-review-image"><ProductVisual product={product} index={index + 3} /></div><p>Development-only visual placeholder. Review content chưa được xác nhận trong backend.</p></article>)}</div>
    </div>
  </section>;
}

function DemoGuides({ categories }: Readonly<{ categories: PublicCategory[] }>) {
  if (process.env.NODE_ENV === 'production') return null;
  return <section aria-labelledby="guides-title" className="home-guides">
    <div className="storefront-shell">
      <div className="home-category-links" aria-label="Danh mục nổi bật">{categories.slice(0, 4).map((category) => <Link key={category.id} href={`/products?categoryId=${encodeURIComponent(category.id)}`}>{category.name.replace('Local Demo · ', '')}</Link>)}</div>
      <SectionHeading id="guides-title" title="From Our Articles" centered />
      <article className="home-article-card"><span>Development preview</span><h3>Desk mat size guide</h3><p>Nội dung editorial sẽ hiển thị khi nguồn bài viết thật được kết nối.</p><Link href="/products">Mở catalog <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></article>
      <Link href="/products" className="home-article-all">View all articles <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
    </div>
  </section>;
}

function Benefits() {
  return <section aria-labelledby="benefits-title" className="home-benefits"><div className="storefront-shell"><h2 id="benefits-title" className="sr-only">Thông tin storefront</h2><div className="home-benefit-grid"><div><span>Ordering</span><strong>Information pending</strong><p>Order details will be shown when confirmed.</p></div><div><span>Customization</span><strong>Information pending</strong><p>Customization details will be shown when confirmed.</p></div><div><span>Product details</span><strong>Information pending</strong><p>Product specifications will be shown when confirmed.</p></div><div><span>Support</span><strong>Information pending</strong><p>Support information will be shown when confirmed.</p></div></div></div></section>;
}

function WaveSeparator({ variant }: Readonly<{ variant: 'light' | 'dark' }>) {
  const fills = variant === 'light' ? ['#111111', '#2d2d2d', '#5b5b5b', '#888888', '#b6b6b6', '#e3e3e3'] : ['#d3d3d3', '#a9a9a9', '#7f7f7f', '#545454', '#2a2a2a', '#111111'];
  return <svg aria-hidden="true" className={`home-wave-separator home-wave-separator--${variant}`} viewBox="0 0 500 200" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
    <path fill={fills[0]} d="M0 0h500v200H0z" />
    <path fill={fills[1]} d="M0 52l10.5-1.2C21 49.7 42 47.3 62.8 54.2 83.7 61 104.3 77 125.2 81c20.8 4 41.8-4 62.6-13 20.9-9 41.5-19 62.4-20.8 20.8-1.9 41.8 4.5 62.6 14 20.9 9.5 41.5 22.1 62.4 27.5C396 94 417 92 437.8 83.3c20.9-8.6 41.5-24 51.9-31.6L500 44v157H0z" />
    <path fill={fills[2]} d="M0 82l10.5.7c10.5.6 31.5 2 52.3 1.6 20.9-.3 41.5-2.3 62.4 1.5 20.8 3.9 41.8 13.5 62.6 18.7 20.9 5.2 41.5 5.8 62.4 6.7 20.8.8 41.8 1.8 62.6.1 20.9-1.6 41.5-6 62.4-12 20.8-6 41.8-13.6 62.6-19.3 20.9-5.7 41.5-9.3 51.9-11.2L500 67v134H0z" />
    <path fill={fills[3]} d="M0 99l10.5-.5C21 98 42 97 62.8 101.5c20.9 4.5 41.5 14.5 62.4 15.8 20.8 1.4 41.8-6 62.6-9.3 20.9-3.3 41.5-2.7 62.4-.8 20.8 1.8 41.8 4.8 62.6 10.1 20.9 5.4 41.5 13 62.4 14.7 20.8 1.7 41.8-2.7 62.6-3.7 20.9-1 41.5 1.4 51.9 2.5L500 132v69H0z" />
    <path fill={fills[4]} d="M0 155l10.5-3.8c10.5-3.9 31.5-11.5 52.3-13.7 20.9-2.2 41.5 1.2 62.4 3 20.8 1.8 41.8 2.2 62.6-1 20.9-3.2 41.5-9.8 62.4-8.8 20.8 1 41.8 9.6 62.6 9.3 20.9-.3 41.5-9.7 62.4-9 20.8.7 41.8 11.3 62.6 12.7 20.9 1.3 41.5-6.7 51.9-10.7l10.3-4v72H0z" />
    <path fill={fills[5]} d="M0 168h10.5c10.5 0 31.5 0 52.3.7 20.9.6 41.5 2 62.4.5 20.8-1.5 41.8-5.9 62.6-4.4 20.9 1.5 41.5 8.9 62.4 9.2 20.8.3 41.8-6.3 62.6-8.5 20.9-2.2 41.5.2 62.4-.3 20.8-.5 41.8-3.9 62.6-6 20.9-2.2 41.5-3.2 51.9-3.7l10.3-.5v46H0z" />
  </svg>;
}

function SizeIllustration() {
  return <div className="home-size-visual" aria-hidden="true"><div className="home-size-circle"><span className="home-size-mat"><i /><i /><i /><i /></span></div></div>;
}

function FeaturePanel({ title, subtitle, body, image, imageAlt, flip = false }: Readonly<{ title: string; subtitle: string; body: string; image: string; imageAlt: string; flip?: boolean }>) {
  return <article className={`home-feature-panel ${flip ? 'home-feature-panel--flip' : ''}`}>
    <p className="home-feature-body">{body}</p>
    <div className="home-feature-media"><Image src={image} alt={imageAlt} fill sizes="250px" className="object-cover" /></div>
    <div className="home-feature-title"><h3 className="home-display">{title}</h3><p>{subtitle}</p></div>
  </article>;
}

export default async function CustomerHomePage() {
  const [products, categories] = await Promise.all([getPublicProducts({ page: 1, pageSize: 100, sort: 'name' }), getPublicCategories()]);
  const catalog = products.ok ? products.data : [];
  const sizeSource = catalog[0] ? await getPublicProduct(catalog[0].slug) : null;
  const sizeOption = sizeSource?.ok ? sizeSource.product.optionConfig.options.find((option) => option.code === 'local_demo_size') : undefined;
  const sizes = sizeOption?.values.map((value) => sizeOption.valueLabels?.[value] ?? value) ?? ['Small', 'Medium', 'Large'];

  return <div className="min-h-screen bg-paper text-ink"><a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-ink focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-white">Bỏ qua đến nội dung</a><StorefrontHeader active="home" categories={categories.ok ? categories.data : []} />
    <main id="main-content">
      <section aria-labelledby="hero-title" className="home-hero"><div className="home-hero-copy"><h1 id="hero-title" className="home-display">Create your own custom desk mat.</h1><p>From your own image to a desk mat made for your setup. Choose a design from the catalog or start with your own image.</p></div><HeroCrossfade /></section>

      <section id="custom-deskmat" aria-labelledby="custom-title" className="home-custom"><div className="storefront-shell"><SectionHeading id="custom-title" title="Create a custom desk mat" body="Upload your image, adjust the crop in the preview on your phone or computer, and review the details for your selected catalog item." centered /><div className="home-custom-actions"><Link href="/products" className="home-button home-button--solid">Create a custom desk mat</Link><Link href="/products" className="home-text-link">Compare sizes</Link><Link href="/products" className="home-text-link">Browse Catalog</Link></div></div></section>

      {catalog.length > 0 ? <PopularSpotlight products={catalog} /> : <section className="home-section"><CatalogStatus result={products} /></section>}

      <section aria-labelledby="designs-title" className="home-designs"><div className="storefront-shell"><SectionHeading id="designs-title" title="Popular Designs" centered /><div className="home-section-actions"><Link href="/products" className="home-button">Browse Catalog</Link><Link href="/products" className="home-button home-button--solid">Create Your Own</Link></div>{catalog.length > 0 ? <DesignRail products={catalog.slice(0, 20)} /> : <CatalogStatus result={products} />}</div></section>

      <DemoReviews products={catalog} />

      <DemoGuides categories={categories.ok ? categories.data : []} />

      <section aria-labelledby="setup-title" className="home-battlestation"><div className="storefront-shell"><SectionHeading id="setup-title" title="The perfect addition to any battlestation" centered /><div className="home-section-actions"><Link href="/products" className="home-button home-button--dark">Browse Catalog</Link><Link href="/products" className="home-button home-button--dark">Create Your Own</Link></div><div className="home-battlestation-image"><Image src={HERO_IMAGE} alt="Original desk setup with a wide custom desk mat" fill sizes="100vw" className="object-cover" /></div></div></section>

      <Benefits />

      <WaveSeparator variant="light" />

      <section aria-labelledby="size-title" className="home-size-section"><div className="home-size-layout"><div className="home-size-copy"><p className="home-size-kicker">Find your fit</p><h2 id="size-title" className="home-display">Choose your size</h2><p>Available sizes vary by design</p><span className="home-size-values">{sizes.join(' · ')}</span></div><SizeIllustration /><div className="home-size-copy home-size-copy--right"><p>Review the available dimensions before choosing a variant.</p></div></div></section>

      <section aria-labelledby="features-title" className="home-feature-section"><div id="features-title" className="home-feature-stack"><FeaturePanel title="Surface detail" subtitle="Material preview" body="A close-up visual of the desk mat surface." image="/storefront-assets/feature-water.webp" imageAlt="Close-up visual of a desk mat surface with a water droplet" /><FeaturePanel title="Layered profile" subtitle="Material preview" body="A visual preview of the desk mat edge and layers." image="/storefront-assets/feature-thickness.webp" imageAlt="Desk mat edge cross-section showing layered material" flip /><FeaturePanel title="Base texture" subtitle="Material preview" body="A close-up visual of the underside texture." image="/storefront-assets/feature-nonslip.webp" imageAlt="Close-up visual of a textured desk mat underside" /><FeaturePanel title="Edge detail" subtitle="Material preview" body="A close-up visual of the desk mat edge finish." image="/storefront-assets/feature-stitched.webp" imageAlt="Close-up visual of a desk mat edge finish" flip /><FeaturePanel title="Setup preview" subtitle="Usage preview" body="A desk setup view showing a mouse on the surface." image="/storefront-assets/feature-mouse.webp" imageAlt="Unbranded mouse on a desk mat surface" /></div></section>

      <WaveSeparator variant="dark" />
    </main><StorefrontFooter categories={categories.ok ? categories.data : []} /></div>;
}
