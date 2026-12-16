import 'dotenv/config';

type ApiEnvelope<T> = { data: T };
type ApiPage<T> = { data: T[]; meta: { total: number; totalPages: number } };
type ProductType = { id: string; code: string };
type Metadata = { id: string; code: string };
type Category = { id: string; slug: string };
type InventoryItem = { id: string; code: string; availableQty: number };
type Product = { id: string; slug: string; status: string };
type CreatedProduct = { product: Product };

const CONFIRMATION = 'SEED_LOCAL_DEMO_CATALOG';
const API_BASE_URL = process.env.DEMO_API_BASE_URL ?? 'http://127.0.0.1:4000';
const DEMO_PRODUCT_PREFIX = 'local-demo-';
const DEMO_PRODUCT_TYPE_CODE = 'local_demo_deskmat';
const DEMO_METADATA_CODE = 'local_demo_size';

const categories = [
  ['local-demo-minimalist', 'Local Demo · Minimalist', 'Tông tối giản cho bàn làm việc sáng và gọn.'],
  ['local-demo-gaming', 'Local Demo · Gaming', 'Thiết kế tương phản cao cho góc chơi game.'],
  ['local-demo-anime-original', 'Local Demo · Anime-inspired', 'Nhân vật và cảnh quan nguyên bản, không sao chép franchise.'],
  ['local-demo-abstract', 'Local Demo · Abstract', 'Mảng màu và hình học trừu tượng.'],
  ['local-demo-nature', 'Local Demo · Nature', 'Cảm hứng từ địa hình, cây cối và ánh sáng tự nhiên.'],
  ['local-demo-japanese', 'Local Demo · Japanese-inspired', 'Tinh thần tối giản lấy cảm hứng từ Nhật Bản.'],
] as const;

const products = [
  ['local-demo-paper-grid', 'Local Demo — Paper Grid', 'Minimalist', 'Lưới giấy mảnh với nhịp điệu cân bằng cho bàn làm việc tập trung.'],
  ['local-demo-mono-arch', 'Local Demo — Mono Arch', 'Minimalist', 'Cổng vòm đơn sắc, khoảng thở rộng và cảm giác gọn gàng.'],
  ['local-demo-studio-lines', 'Local Demo — Studio Lines', 'Minimalist', 'Những đường line mềm dành cho setup studio sáng, sạch.'],
  ['local-demo-soft-blocks', 'Local Demo — Soft Blocks', 'Minimalist', 'Khối màu trung tính tạo nền nhẹ cho bàn phím và màn hình.'],
  ['local-demo-neon-rift', 'Local Demo — Neon Rift', 'Gaming', 'Vệt sáng cobalt và coral tạo điểm nhấn cho góc chơi đêm.'],
  ['local-demo-mecha-pulse', 'Local Demo — Mecha Pulse', 'Gaming', 'Nhịp năng lượng cơ khí nguyên bản với bố cục mạnh và rõ.'],
  ['local-demo-night-signal', 'Local Demo — Night Signal', 'Gaming', 'Tín hiệu ánh sáng trong nền đêm, tối ưu tương phản quanh setup.'],
  ['local-demo-arcade-surge', 'Local Demo — Arcade Surge', 'Gaming', 'Sóng màu vui và sắc nét cho không gian gaming cá tính.'],
  ['local-demo-star-kitsune', 'Local Demo — Star Kitsune', 'Anime-inspired', 'Cáo sao nguyên bản giữa bầu trời xanh tím, không thuộc thương hiệu nào.'],
  ['local-demo-cloud-runner', 'Local Demo — Cloud Runner', 'Anime-inspired', 'Nhân vật du hành qua mây, minh họa nguyên bản cho bộ sưu tập local.'],
  ['local-demo-moon-apothecary', 'Local Demo — Moon Apothecary', 'Anime-inspired', 'Cửa tiệm dưới trăng với bảng màu dịu và các chi tiết kể chuyện.'],
  ['local-demo-forest-sprite', 'Local Demo — Forest Sprite', 'Anime-inspired', 'Linh vật rừng nguyên bản giữa lá non và ánh sáng sớm.'],
  ['local-demo-chroma-fold', 'Local Demo — Chroma Fold', 'Abstract', 'Các nếp gấp màu chuyển động theo hướng nhìn trên mặt bàn.'],
  ['local-demo-orbit-study', 'Local Demo — Orbit Study', 'Abstract', 'Quỹ đạo hình học và những điểm neo nhỏ cho bố cục hiện đại.'],
  ['local-demo-terrazzo-wave', 'Local Demo — Terrazzo Wave', 'Abstract', 'Mảng terrazzo trừu tượng với nhịp điệu mềm, dễ phối.'],
  ['local-demo-gradient-field', 'Local Demo — Gradient Field', 'Abstract', 'Trường chuyển sắc yên tĩnh cho góc làm việc sáng tạo.'],
  ['local-demo-moss-valley', 'Local Demo — Moss Valley', 'Nature', 'Thung lũng rêu xanh lấy cảm hứng từ những chuyến đi bộ chậm.'],
  ['local-demo-coastal-dawn', 'Local Demo — Coastal Dawn', 'Nature', 'Đường chân trời biển và ánh sáng bình minh dịu mắt.'],
  ['local-demo-bamboo-wind', 'Local Demo — Bamboo Wind', 'Japanese-inspired', 'Bóng tre và gió nhẹ với tinh thần tối giản, tĩnh tại.'],
  ['local-demo-enso-stillness', 'Local Demo — Enso Stillness', 'Japanese-inspired', 'Vòng tròn mực và nền sáng, gợi nhịp tập trung mỗi ngày.'],
] as const;

function assertSafeRuntime(): void {
  if (process.env.DEMO_CATALOG_SEED_CONFIRM !== CONFIRMATION) {
    throw new Error(`Set DEMO_CATALOG_SEED_CONFIRM=${CONFIRMATION} to seed local demo data.`);
  }
  if ((process.env.NODE_ENV ?? 'development') === 'production') throw new Error('Demo catalog seeding is disabled in production.');
  const target = new URL(API_BASE_URL);
  if (!['127.0.0.1', 'localhost', '::1'].includes(target.hostname)) throw new Error('Demo catalog API must point to a loopback host.');
  if (!process.env.DEMO_ADMIN_EMAIL?.trim() || !process.env.DEMO_ADMIN_PASSWORD) throw new Error('Set DEMO_ADMIN_EMAIL and DEMO_ADMIN_PASSWORD in the local shell only.');
}

async function api<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const code = typeof body.code === 'string' ? body.code : typeof (body.detail) === 'string' ? body.detail : `HTTP ${response.status}`;
    throw new Error(`${init.method ?? 'GET'} ${path} failed: ${code}`);
  }
  return body as T;
}

async function list<T>(path: string, token: string): Promise<T[]> {
  const result = await api<ApiPage<T>>(`${path}${path.includes('?') ? '&' : '?'}page=1&pageSize=100`, {}, token);
  return result.data;
}

async function ensure<T extends { id: string }>(path: string, items: T[], match: (item: T) => boolean, body: unknown, token: string): Promise<T> {
  const existing = items.find(match);
  if (existing) return existing;
  return (await api<ApiEnvelope<T>>(path, { method: 'POST', body: JSON.stringify(body) }, token)).data;
}

async function main(): Promise<void> {
  assertSafeRuntime();
  const login = await api<ApiEnvelope<{ accessToken: string }>>('/api/v1/admin/auth/login', { method: 'POST', body: JSON.stringify({ email: process.env.DEMO_ADMIN_EMAIL, password: process.env.DEMO_ADMIN_PASSWORD }) });
  const token = login.data.accessToken;

  const metadata = await ensure('/api/v1/admin/catalog/metadata', await list<Metadata>('/api/v1/admin/catalog/metadata', token), (item) => item.code === DEMO_METADATA_CODE, {
    code: DEMO_METADATA_CODE,
    name: 'Local Demo · Kích thước deskmat',
    dataType: 'select',
    config: { schemaVersion: 1, required: true, options: [{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }] },
  }, token);
  const productType = await ensure('/api/v1/admin/catalog/product-types', await list<ProductType>('/api/v1/admin/catalog/product-types', token), (item) => item.code === DEMO_PRODUCT_TYPE_CODE, {
    code: DEMO_PRODUCT_TYPE_CODE,
    name: 'Local Demo · Deskmat',
    description: 'Product type dành riêng cho catalog demo local; không dùng cho production.',
    defaultMetadata: { schemaVersion: 2, attributes: [{ code: metadata.code, required: true, roles: ['stock_identity', 'customer_selectable'] }] },
  }, token);

  const categoryRows = await list<Category>('/api/v1/admin/catalog/categories', token);
  const categoryByLabel = new Map<string, Category>();
  for (const [slug, name, description] of categories) {
    const category = await ensure('/api/v1/admin/catalog/categories', categoryRows, (item) => item.slug === slug, { name, slug, description, sortOrder: categories.findIndex((entry) => entry[0] === slug), status: 'ACTIVE' }, token);
    categoryByLabel.set(name.split('· ')[1] ?? name, category);
    categoryRows.push(category);
  }

  const inventoryRows = await list<InventoryItem>('/api/v1/admin/inventory/items', token);
  const inventoryBySize = new Map<string, InventoryItem>();
  for (const [size, label] of [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']] as const) {
    const code = `LOCAL-DEMO-DESKMAT-${size.toUpperCase()}`;
    const item = await ensure('/api/v1/admin/inventory/items', inventoryRows, (row) => row.code === code, { code, name: `Local Demo · Deskmat blank · ${label}`, productTypeId: productType.id, specifications: { [metadata.code]: size }, unit: 'piece' }, token);
    inventoryBySize.set(size, item);
    inventoryRows.push(item);
    if (item.availableQty < 100) {
      await api(`/api/v1/admin/inventory/items/${item.id}/receipts`, { method: 'POST', headers: { 'idempotency-key': `local-demo-catalog-receipt-${size}-v1` }, body: JSON.stringify({ quantity: 100, note: 'Local demo catalog stock; safe to remove with demo cleanup script.' }) }, token);
    }
  }

  const productRows = await list<Product>('/api/v1/admin/catalog/products', token);
  let created = 0;
  let existing = 0;
  for (const [slug, name, categoryLabel, description] of products) {
    const found = productRows.find((row) => row.slug === slug);
    if (found) {
      if (found.status === 'DRAFT') await api(`/api/v1/admin/catalog/products/${found.id}/publish`, { method: 'POST' }, token);
      existing += 1;
      continue;
    }
    const category = categoryByLabel.get(categoryLabel);
    if (!category) throw new Error(`Missing demo category for ${categoryLabel}.`);
    const variants = [
      ['S', 'small', '189000.00'],
      ['M', 'medium', '229000.00'],
      ['L', 'large', '279000.00'],
    ] as const;
    const createdProduct = await api<ApiEnvelope<CreatedProduct>>('/api/v1/admin/catalog/products', { method: 'POST', body: JSON.stringify({
      productTypeId: productType.id,
      name,
      slug,
      description: `${description} LOCAL DEMO — dữ liệu chỉ dành cho development local. Media artwork đang chờ Cloudinary development credentials.`,
      metadata: {},
      optionConfig: { schemaVersion: 1, options: [{ code: metadata.code, label: 'Kích thước', values: ['small', 'medium', 'large'], valueLabels: { small: 'Small', medium: 'Medium', large: 'Large' }, required: true }] },
      categories: [{ categoryId: category.id, isPrimary: true }],
      variants: variants.map(([suffix, size, price], index) => ({ sku: `LOCAL-${slug.toUpperCase()}-${suffix}`, optionValues: { [metadata.code]: size }, price, currency: 'VND', inventoryItemId: inventoryBySize.get(size)?.id, isDefault: index === 1, status: 'ACTIVE' })),
    }) }, token);
    await api(`/api/v1/admin/catalog/products/${createdProduct.data.product.id}/publish`, { method: 'POST' }, token);
    productRows.push(createdProduct.data.product);
    created += 1;
  }

  const publicProducts = await api<ApiPage<{ slug: string }>>('/api/v1/products?page=1&pageSize=100', {});
  console.log(JSON.stringify({ localDemo: true, productType: DEMO_PRODUCT_TYPE_CODE, metadata: metadata.code, categories: categories.length, products: publicProducts.data.filter((item) => item.slug.startsWith(DEMO_PRODUCT_PREFIX)).length, variantsPerProduct: 3, inventorySizes: 3, created, existing, media: 'BLOCKED_CLOUDINARY_CREDENTIALS' }, null, 2));
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Local demo seed failed.'}\n`);
  process.exitCode = 1;
});
