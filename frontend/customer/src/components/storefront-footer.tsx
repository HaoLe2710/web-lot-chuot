import Link from 'next/link';
import type { PublicCategory } from '@pod/global';

export function StorefrontFooter({ categories = [] }: Readonly<{ categories?: PublicCategory[] }>) {
  return <footer className="storefront-footer">
    <div className="storefront-shell">
      <nav aria-label="Liên kết cuối trang" className="storefront-footer-grid">
        <div><h2>Products</h2><Link href="/products">Browse prints</Link><Link href="/products">Create your own</Link>{categories.slice(0, 4).map((category) => <Link key={category.id} href={`/products?categoryId=${encodeURIComponent(category.id)}`}>{category.name.replace('Local Demo · ', '')}</Link>)}</div>
        <div><h2>Partnering</h2><span>Apply as affiliate</span><span>Apply as designer</span><span>View partners</span></div>
        <div><h2>Company</h2><span>Contact</span><span>Instagram</span></div>
        <div><h2>Resources</h2><span>Terms of Service</span><span>Cookie Policy</span><span>Cookie settings</span><span>Privacy Policy</span><span>Creator Policy</span><span>Desk mat guides</span><span>Size guide</span></div>
      </nav>
      <div className="storefront-footer-brand"><Link href="/">deskmat.io</Link><span>development storefront</span><span aria-hidden="true">🇸🇪</span></div>
    </div>
  </footer>;
}
