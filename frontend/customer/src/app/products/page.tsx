import type { Metadata } from 'next';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { ProductCard } from '@/components/product-card';
import { StorefrontFooter } from '@/components/storefront-footer';
import { StorefrontHeader } from '@/components/storefront-header';
import { getPublicCategories, getPublicProductTypes, getPublicProducts } from '@/lib/catalog';
import { getDemoVisual } from '@/lib/demo-visuals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Bộ sưu tập lót chuột | deskmat', description: 'Khám phá những mẫu lót chuột cho góc làm việc và gaming setup.' };

type SearchValue = string | string[] | undefined;
type SearchParams = Record<string, SearchValue>;
function first(value: SearchValue): string | undefined { return Array.isArray(value) ? value[0] : value; }
function validPage(value: string | undefined): number { const page = Number(value); return Number.isInteger(page) && page > 0 ? Math.min(page, 100_000) : 1; }
function pageHref(page: number, filters: Record<string, string>): string { return `/products?${new URLSearchParams({ ...filters, page: String(page) }).toString()}`; }

export default async function ProductsPage({ searchParams }: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const params = await searchParams;
  const search = first(params.search)?.trim().slice(0, 120) ?? '';
  const categoryId = first(params.categoryId) ?? '';
  const productTypeId = first(params.productTypeId) ?? '';
  const sortValue = first(params.sort) ?? '-createdAt';
  const sort = ['name', '-name', 'createdAt', '-createdAt', 'price', '-price'].includes(sortValue) ? sortValue as '-createdAt' | 'name' | '-name' | 'createdAt' | 'price' | '-price' : '-createdAt';
  const page = validPage(first(params.page));
  const filters = { ...(search ? { search } : {}), ...(categoryId ? { categoryId } : {}), ...(productTypeId ? { productTypeId } : {}), sort };
  const [products, categoryResult, typeResult] = await Promise.all([getPublicProducts({ page, pageSize: 12, ...filters }), getPublicCategories(), getPublicProductTypes()]);
  const categories = categoryResult.ok ? categoryResult.data : [];
  const productTypes = typeResult.ok ? typeResult.data : [];

  return <div className="min-h-screen bg-paper text-ink">
    <StorefrontHeader active="products" />
    <main id="main-content">
      <section className="bg-subtle px-5 py-12 text-center sm:py-16"><h1 className="storefront-display text-4xl font-semibold sm:text-5xl">Bộ sưu tập lót chuột</h1><p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-muted sm:text-base">Tìm một thiết kế phù hợp với bàn làm việc, góc chơi game và nhịp sử dụng của bạn.</p>{categories.length > 0 && <div className="mx-auto mt-7 flex max-w-3xl flex-wrap justify-center gap-2">{categories.map((category) => <Link key={category.id} href={`/products?categoryId=${encodeURIComponent(category.id)}`} className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${category.id === categoryId ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink hover:bg-hover'}`}>{category.name}</Link>)}</div>}</section>

      <section className="storefront-shell py-12 sm:py-16">
        <form method="get" className="grid gap-4 border-y border-line py-6 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto] lg:items-end"><div><label htmlFor="search" className="mb-2 block text-sm font-medium text-ink">Tìm kiếm</label><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" /><input id="search" name="search" defaultValue={search} placeholder="Tên sản phẩm…" className="min-h-12 w-full border border-line bg-white pl-10 pr-3 text-sm outline-none focus:border-ink focus:ring-4 focus:ring-ink/10" /></div></div><div><label htmlFor="category" className="mb-2 block text-sm font-medium text-ink">Danh mục</label><select id="category" name="categoryId" defaultValue={categoryId} className="min-h-12 w-full border border-line bg-white px-3 text-sm outline-none focus:border-ink focus:ring-4 focus:ring-ink/10"><option value="">Tất cả danh mục</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div><div><label htmlFor="productType" className="mb-2 block text-sm font-medium text-ink">Loại sản phẩm</label><select id="productType" name="productTypeId" defaultValue={productTypeId} className="min-h-12 w-full border border-line bg-white px-3 text-sm outline-none focus:border-ink focus:ring-4 focus:ring-ink/10"><option value="">Tất cả loại</option>{productTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></div><div><label htmlFor="sort" className="mb-2 block text-sm font-medium text-ink">Sắp xếp</label><select id="sort" name="sort" defaultValue={sort} className="min-h-12 w-full border border-line bg-white px-3 text-sm outline-none focus:border-ink focus:ring-4 focus:ring-ink/10"><option value="-createdAt">Mới nhất</option><option value="name">Tên từ A đến Z</option><option value="-name">Tên từ Z đến A</option><option value="price">Giá thấp trước</option><option value="-price">Giá cao trước</option></select></div><button className="inline-flex min-h-12 items-center justify-center gap-2 bg-ink px-5 text-sm font-semibold text-white transition-[background-color,transform] hover:-translate-y-0.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"><Search className="h-4 w-4" aria-hidden="true" />Áp dụng</button></form>

        <div className="mt-10 flex items-center justify-between gap-4"><h2 className="storefront-display text-2xl font-semibold sm:text-3xl">Các mẫu hiện có</h2>{products.ok && <p className="text-sm text-muted">{products.meta.total.toLocaleString('vi-VN')} sản phẩm</p>}</div>
        {!products.ok ? <div role="alert" className="mt-8 flex items-start gap-3 border-t border-line py-6 text-sm text-muted"><Search className="mt-0.5 h-4 w-4 shrink-0 text-ink" aria-hidden="true" /><p>Bộ sưu tập chưa thể tải lúc này. Hãy thử lại sau.</p></div> : products.data.length ? <><div className="mt-8 grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">{products.data.map((product, index) => <ProductCard key={product.id} product={product} imageOverride={getDemoVisual(product.slug, index)} />)}</div><nav aria-label="Phân trang sản phẩm" className="mt-12 flex items-center justify-between border-t border-line pt-5"><span className="text-sm text-muted">Trang {products.meta.page} / {Math.max(products.meta.totalPages, 1)}</span><div className="flex gap-2">{page > 1 && <Link href={pageHref(page - 1, filters)} className="inline-flex min-h-11 items-center border border-line bg-white px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">Trước</Link>}{page < products.meta.totalPages && <Link href={pageHref(page + 1, filters)} className="inline-flex min-h-11 items-center bg-ink px-4 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">Tiếp theo</Link>}</div></nav></> : <div className="mt-8 border-t border-line py-16 text-center"><Search className="mx-auto h-6 w-6 text-muted" aria-hidden="true" /><h2 className="mt-4 text-lg font-semibold">Chưa có sản phẩm phù hợp</h2><p className="mt-2 text-sm text-muted">Thử đổi bộ lọc hoặc quay lại sau.</p>{Object.keys(filters).length > 0 && <Link href="/products" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">Xóa bộ lọc</Link>}</div>}
      </section>
    </main>
    <StorefrontFooter />
  </div>;
}
