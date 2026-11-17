import type { Metadata } from 'next';
import { ProductCard } from '@/components/product-card';
import { getPublicCategories, getPublicProductTypes, getPublicProducts } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sản phẩm | In theo cách của bạn', description: 'Khám phá các sản phẩm in theo thiết kế đang được mở bán.' };

type SearchValue = string | string[] | undefined;
type SearchParams = Record<string, SearchValue>;
function first(value: SearchValue): string | undefined { return Array.isArray(value) ? value[0] : value; }
function validPage(value: string | undefined): number { const page = Number(value); return Number.isInteger(page) && page > 0 ? Math.min(page, 100_000) : 1; }

function pageHref(page: number, filters: Record<string, string>): string {
  const params = new URLSearchParams({ ...filters, page: String(page) });
  return `/products?${params.toString()}`;
}

export default async function ProductsPage({ searchParams }: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const params = await searchParams;
  const search = first(params.search)?.trim().slice(0, 120) ?? '';
  const categoryId = first(params.categoryId) ?? '';
  const productTypeId = first(params.productTypeId) ?? '';
  const sortValue = first(params.sort) ?? '-createdAt';
  const sort = ['name', '-name', 'createdAt', '-createdAt', 'price', '-price'].includes(sortValue) ? sortValue as '-createdAt' | 'name' | '-name' | 'createdAt' | 'price' | '-price' : '-createdAt';
  const page = validPage(first(params.page));
  const filters = { ...(search ? { search } : {}), ...(categoryId ? { categoryId } : {}), ...(productTypeId ? { productTypeId } : {}), sort };
  const [products, categoryResult, typeResult] = await Promise.all([
    getPublicProducts({ page, pageSize: 12, ...filters }),
    getPublicCategories(),
    getPublicProductTypes(),
  ]);
  const categories = categoryResult.ok ? categoryResult.data : [];
  const productTypes = typeResult.ok ? typeResult.data : [];

  return <main className="min-h-screen bg-page px-4 pb-12 pt-4 sm:px-7 lg:px-12">
    <header className="mx-auto flex max-w-7xl items-center justify-between border-b border-line pb-4"><a href="/" className="flex items-center gap-3 text-sm font-semibold tracking-tight"><span className="grid h-9 w-9 grid-cols-2 gap-1 rounded-xl bg-vivid-cobalt p-2"><span className="rounded-sm bg-white"/><span className="rounded-sm bg-sunny-yellow"/><span className="rounded-sm bg-vibrant-coral"/><span className="rounded-sm bg-white"/></span>In theo cách của bạn</a><a href="/products" aria-current="page" className="text-sm font-semibold text-vivid-cobalt">Sản phẩm</a></header>
    <section className="mx-auto max-w-7xl pt-8 sm:pt-12"><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-vivid-cobalt">Catalog</p><h1 className="mt-2 text-3xl font-semibold tracking-[-.045em] sm:text-5xl">Tìm món đồ hợp gu.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Sản phẩm hiển thị ở đây đã được xuất bản từ catalog quản trị.</p></div>{products.ok && <p className="text-sm text-muted">{products.meta.total.toLocaleString('vi-VN')} sản phẩm</p>}</div>
      <form method="get" className="mt-6 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto]"><div><label htmlFor="search" className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted">Tìm kiếm</label><input id="search" name="search" defaultValue={search} placeholder="Tên sản phẩm…" className="min-h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10" /></div><div><label htmlFor="category" className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted">Danh mục</label><select id="category" name="categoryId" defaultValue={categoryId} className="min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value="">Tất cả danh mục</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div><div><label htmlFor="productType" className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted">Loại sản phẩm</label><select id="productType" name="productTypeId" defaultValue={productTypeId} className="min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value="">Tất cả loại</option>{productTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></div><div><label htmlFor="sort" className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted">Sắp xếp</label><select id="sort" name="sort" defaultValue={sort} className="min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value="-createdAt">Mới nhất</option><option value="name">Tên A–Z</option><option value="-name">Tên Z–A</option><option value="price">Giá thấp trước</option><option value="-price">Giá cao trước</option></select></div><button className="min-h-11 self-end rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white hover:bg-[#194BC8]">Lọc</button></form>
      {!products.ok ? <div role="alert" className="mt-6 rounded-2xl border border-[#F0C4B7] bg-[#FFF4F0] p-5 text-sm text-[#8F3220]">{products.message}</div> : products.data.length ? <><div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{products.data.map((product) => <ProductCard key={product.id} product={product} />)}</div><nav aria-label="Phân trang sản phẩm" className="mt-8 flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3"><span className="text-xs text-muted">Trang {products.meta.page} / {Math.max(products.meta.totalPages, 1)}</span><div className="flex gap-2">{page > 1 && <a href={pageHref(page - 1, filters)} className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm font-medium">Trước</a>}{page < products.meta.totalPages && <a href={pageHref(page + 1, filters)} className="inline-flex min-h-10 items-center rounded-xl bg-vivid-cobalt px-3 text-sm font-semibold text-white">Tiếp theo</a>}</div></nav></> : <div className="mt-6 rounded-3xl border border-dashed border-line bg-white px-5 py-16 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ice-white text-vivid-cobalt">⌕</span><h2 className="mt-4 text-lg font-semibold">Chưa có sản phẩm phù hợp</h2><p className="mt-2 text-sm text-muted">Thử đổi bộ lọc hoặc quay lại sau.</p>{Object.keys(filters).length > 0 && <a href="/products" className="mt-4 inline-block text-sm font-semibold text-vivid-cobalt">Xóa bộ lọc</a>}</div>}
    </section>
    <footer className="mx-auto mt-12 max-w-7xl border-t border-line pt-4 text-xs text-muted">Catalog được cập nhật trực tiếp từ backend. Tồn kho và khả năng tùy chỉnh chưa được cung cấp tại đây.</footer>
  </main>;
}
