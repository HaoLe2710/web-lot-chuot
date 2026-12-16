import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { StorefrontFooter } from '@/components/storefront-footer';
import { StorefrontHeader } from '@/components/storefront-header';
import { getPublicProducts } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tự thiết kế sản phẩm | deskmat', description: 'Chọn một sản phẩm để bắt đầu thiết kế.' };

function isKind(product: { productType: { code: string; name: string }; slug: string }, kind: 'phone-case' | 'desk-mat') {
  const value = `${product.productType.code} ${product.productType.name} ${product.slug}`.toLowerCase();
  return kind === 'phone-case' ? /phone|iphone|case|ốp/.test(value) : /mat|mouse|desk|chuot|chuột/.test(value);
}

export default async function CustomizeLandingPage() {
  const result = await getPublicProducts({ page: 1, pageSize: 100, sort: '-createdAt' });
  const products = result.ok ? result.data : [];
  const cards = (['phone-case', 'desk-mat'] as const).map((kind) => ({
    kind,
    product: products.find((product) => isKind(product, kind)),
    image: kind === 'phone-case' ? '/storefront-assets/customize-phone-case.png' : '/storefront-assets/customize-desk-mat.png',
  }));

  return <div className="min-h-screen bg-paper text-ink">
    <StorefrontHeader active="customize" showMenu={false} />
    <main id="main-content" className="customize-landing">
      <section className="customize-landing-intro"><p className="customizer-eyebrow">deskmat studio</p><h1 className="storefront-display">Tự thiết kế sản phẩm</h1><p>Chọn sản phẩm để bắt đầu. Tải artwork lên, chỉnh bố cục và xem preview trước khi quyết định.</p></section>
      <section className="customize-choice" aria-labelledby="customize-choice-title"><div className="customize-choice-heading"><div><p className="customizer-eyebrow">Bắt đầu từ sản phẩm</p><h2 id="customize-choice-title">Chọn sản phẩm để thiết kế</h2></div><span className="customize-menu-mark" aria-hidden="true">=</span></div><div className="customize-choice-grid">{cards.map(({ kind, product, image }) => { const phone = kind === 'phone-case'; return <article className="customize-choice-card" key={kind}><div className="customize-choice-image"><Image src={image} alt={phone ? 'Ảnh sản phẩm ốp lưng iPhone' : 'Ảnh sản phẩm lót chuột'} fill sizes="(max-width: 720px) 100vw, 50vw" className="object-cover" /></div><div className="customize-choice-copy"><h3>{phone ? 'Thiết kế ốp lưng' : 'Thiết kế lót chuột'}</h3><p>{phone ? 'Chọn dòng iPhone và cá nhân hóa thiết kế của bạn.' : 'Tùy chọn kích thước và in hình ảnh yêu thích.'}</p><Link href={`/customize/${kind}${product ? `?product=${encodeURIComponent(product.slug)}` : ''}`} className="customize-choice-cta">Thiết kế ngay <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></div></article>; })}</div></section>
      {!result.ok && <p className="customize-catalog-note" role="status">Catalog đang tạm thời chưa kết nối. Các lựa chọn sẽ xuất hiện khi sản phẩm khả dụng.</p>}
    </main>
    <StorefrontFooter />
  </div>;
}
