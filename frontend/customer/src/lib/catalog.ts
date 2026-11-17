import { apiOrigin, createApiClient } from '@pod/global';
import type { PageMeta, PublicCategory, PublicProduct, PublicProductListItem, PublicProductQuery, PublicProductType } from '@pod/global';

function client() {
  const origin = apiOrigin(process.env.NEXT_PUBLIC_API_BASE_URL);
  return origin ? createApiClient(origin) : null;
}

export type PageResult<T> = { ok: true; data: T[]; meta: PageMeta } | { ok: false; message: string };

export async function getPublicProducts(query: PublicProductQuery): Promise<PageResult<PublicProductListItem>> {
  const api = client();
  if (!api) return { ok: false, message: 'Cửa hàng chưa được kết nối với catalog API.' };
  try {
    const result = await api.GET('/api/v1/products', { params: { query } });
    if (result.error) return { ok: false, message: result.error.detail ?? 'Không tải được sản phẩm.' };
    return { ok: true, data: result.data.data, meta: result.data.meta };
  } catch {
    return { ok: false, message: 'Không thể kết nối catalog. Vui lòng thử lại sau.' };
  }
}

export async function getPublicCategories(): Promise<PageResult<PublicCategory>> {
  const api = client();
  if (!api) return { ok: false, message: 'Cửa hàng chưa được kết nối với catalog API.' };
  try {
    const result = await api.GET('/api/v1/categories', { params: { query: { page: 1, pageSize: 100 } } });
    if (result.error) return { ok: false, message: result.error.detail ?? 'Không tải được danh mục.' };
    return { ok: true, data: result.data.data, meta: result.data.meta };
  } catch {
    return { ok: false, message: 'Không thể tải danh mục.' };
  }
}

export async function getPublicProductTypes(): Promise<PageResult<PublicProductType>> {
  const api = client();
  if (!api) return { ok: false, message: 'Cửa hàng chưa được kết nối với catalog API.' };
  try {
    const result = await api.GET('/api/v1/product-types', { params: { query: { page: 1, pageSize: 100 } } });
    if (result.error) return { ok: false, message: result.error.detail ?? 'Không tải được loại sản phẩm.' };
    return { ok: true, data: result.data.data.map(({ id, code, name }) => ({ id, code, name })), meta: result.data.meta };
  } catch {
    return { ok: false, message: 'Không thể tải loại sản phẩm.' };
  }
}

export type ProductResult = { ok: true; product: PublicProduct } | { ok: false; status?: number; message: string };

export async function getPublicProduct(slug: string): Promise<ProductResult> {
  const api = client();
  if (!api) return { ok: false, message: 'Cửa hàng chưa được kết nối với catalog API.' };
  try {
    const result = await api.GET('/api/v1/products/{slug}', { params: { path: { slug } } });
    if (result.error) return { ok: false, status: result.response.status, message: result.error.detail ?? 'Không tải được sản phẩm.' };
    return { ok: true, product: result.data.data };
  } catch {
    return { ok: false, message: 'Không thể kết nối catalog. Vui lòng thử lại sau.' };
  }
}
