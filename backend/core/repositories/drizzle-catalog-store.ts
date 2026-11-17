import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  max,
  min,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { DatabaseClient } from '../database/client.js';
import {
  categories,
  mediaAssets,
  productCategories,
  productMetadata,
  productMedia,
  productTypes,
  productVariants,
  products,
} from '../database/schema/tables.js';
import { createEntityId } from '../ids/entity-id.js';
import type {
  CatalogPageQuery,
  CatalogStore,
  CatalogUnitOfWork,
  Page,
  ProductCategoryAssignment,
  ProductListRow,
  ProductPageQuery,
} from './catalog-store.js';

type Database = DatabaseClient['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

function pageOffset(query: CatalogPageQuery): number {
  return (query.page - 1) * query.pageSize;
}

function activeFilter(query: CatalogPageQuery, field: typeof productTypes.isActive | typeof productMetadata.isActive): SQL | undefined {
  return query.includeInactive ? undefined : eq(field, true);
}

function productConditions(query: ProductPageQuery): SQL[] {
  const conditions: SQL[] = [];
  if (query.publicOnly) {
    conditions.push(eq(products.status, 'ACTIVE'), eq(productTypes.isActive, true));
  } else if (query.status) {
    conditions.push(eq(products.status, query.status));
  }
  if (query.productTypeId) conditions.push(eq(products.productTypeId, query.productTypeId));
  if (query.search) conditions.push(ilike(products.name, `%${query.search}%`));
  return conditions;
}

class DrizzleCatalogStore implements CatalogStore {
  constructor(private readonly db: Executor) {}

  async listProductTypes(query: CatalogPageQuery): Promise<Page<typeof productTypes.$inferSelect>> {
    const conditions = [activeFilter(query, productTypes.isActive)];
    if (query.search) conditions.push(ilike(productTypes.name, `%${query.search}%`));
    const where = and(...conditions);
    const [items, totals] = await Promise.all([
      this.db.select().from(productTypes).where(where).orderBy(asc(productTypes.name), asc(productTypes.id)).limit(query.pageSize).offset(pageOffset(query)),
      this.db.select({ total: count() }).from(productTypes).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }

  async getProductType(id: string) {
    const [row] = await this.db.select().from(productTypes).where(eq(productTypes.id, id)).limit(1);
    return row ?? null;
  }

  async getProductTypeByCode(code: string) {
    const [row] = await this.db.select().from(productTypes).where(eq(productTypes.code, code)).limit(1);
    return row ?? null;
  }

  async countProductsByType(id: string): Promise<number> {
    const [row] = await this.db.select({ total: count() }).from(products).where(eq(products.productTypeId, id));
    return row?.total ?? 0;
  }

  async countActiveProductsByType(id: string): Promise<number> {
    const [row] = await this.db.select({ total: count() }).from(products)
      .where(and(eq(products.productTypeId, id), eq(products.status, 'ACTIVE')));
    return row?.total ?? 0;
  }

  async productCountsByType(ids: string[]) {
    if (ids.length === 0) return [];
    return this.db.select({ productTypeId: products.productTypeId, count: count() })
      .from(products).where(inArray(products.productTypeId, ids)).groupBy(products.productTypeId);
  }

  async productsForType(id: string) {
    return this.db.select({ id: products.id, metadata: products.metadata, status: products.status })
      .from(products).where(eq(products.productTypeId, id));
  }

  async createProductType(input: Pick<typeof productTypes.$inferSelect, 'code' | 'name' | 'description' | 'defaultMetadata' | 'isActive'>) {
    const [row] = await this.db.insert(productTypes).values({ id: createEntityId('pty'), ...input }).returning();
    if (!row) throw new Error('Product type insert returned no row.');
    return row;
  }

  async updateProductType(id: string, input: Partial<Pick<typeof productTypes.$inferSelect, 'name' | 'description' | 'defaultMetadata' | 'isActive'>>) {
    const [row] = await this.db.update(productTypes).set({ ...input, updatedAt: new Date() }).where(eq(productTypes.id, id)).returning();
    return row ?? null;
  }

  async listMetadata(query: CatalogPageQuery): Promise<Page<typeof productMetadata.$inferSelect>> {
    const conditions = [activeFilter(query, productMetadata.isActive)];
    if (query.search) conditions.push(ilike(productMetadata.name, `%${query.search}%`));
    const where = and(...conditions);
    const [items, totals] = await Promise.all([
      this.db.select().from(productMetadata).where(where).orderBy(asc(productMetadata.name), asc(productMetadata.id)).limit(query.pageSize).offset(pageOffset(query)),
      this.db.select({ total: count() }).from(productMetadata).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }

  async getMetadata(id: string) {
    const [row] = await this.db.select().from(productMetadata).where(eq(productMetadata.id, id)).limit(1);
    return row ?? null;
  }

  async getMetadataByCode(code: string) {
    const [row] = await this.db.select().from(productMetadata).where(eq(productMetadata.code, code)).limit(1);
    return row ?? null;
  }

  async getMetadataByCodes(codes: string[]) {
    if (codes.length === 0) return [];
    return this.db.select().from(productMetadata).where(inArray(productMetadata.code, codes));
  }

  async metadataUsage(code: string): Promise<{ productTypes: number; products: number }> {
    const [typeRows, productRows] = await Promise.all([
      this.db.select({ defaultMetadata: productTypes.defaultMetadata }).from(productTypes),
      this.db.select({ id: products.id }).from(products).where(sql`${products.metadata} ? ${code}`),
    ]);
    const types = typeRows.filter(({ defaultMetadata }) => {
      if (Array.isArray(defaultMetadata)) return defaultMetadata.includes(code);
      if (typeof defaultMetadata === 'object' && defaultMetadata !== null && 'fields' in defaultMetadata) {
        const fields = (defaultMetadata as { fields?: unknown }).fields;
        return Array.isArray(fields) && fields.includes(code);
      }
      return false;
    }).length;
    return { productTypes: types, products: productRows.length };
  }

  async productsUsingMetadata(code: string) {
    return this.db.select({ id: products.id, metadata: products.metadata }).from(products).where(sql`${products.metadata} ? ${code}`);
  }

  async createMetadata(input: Pick<typeof productMetadata.$inferSelect, 'code' | 'name' | 'dataType' | 'config' | 'isActive'>) {
    const [row] = await this.db.insert(productMetadata).values({ id: createEntityId('pmd'), ...input }).returning();
    if (!row) throw new Error('Metadata insert returned no row.');
    return row;
  }

  async updateMetadata(id: string, input: Partial<Pick<typeof productMetadata.$inferSelect, 'name' | 'config' | 'isActive'>>) {
    const [row] = await this.db.update(productMetadata).set({ ...input, updatedAt: new Date() }).where(eq(productMetadata.id, id)).returning();
    return row ?? null;
  }

  async listCategories(query: CatalogPageQuery): Promise<Page<typeof categories.$inferSelect>> {
    const conditions: SQL[] = [];
    if (!query.includeInactive) conditions.push(eq(categories.status, 'ACTIVE'));
    if (query.search) conditions.push(ilike(categories.name, `%${query.search}%`));
    const where = and(...conditions);
    const [items, totals] = await Promise.all([
      this.db.select().from(categories).where(where).orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id)).limit(query.pageSize).offset(pageOffset(query)),
      this.db.select({ total: count() }).from(categories).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }

  async allCategories() {
    return this.db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
  }

  async lockCategoryTree(): Promise<void> {
    await this.db.execute(sql`select pg_advisory_xact_lock(620091774)`);
  }

  async getCategory(id: string) {
    const [row] = await this.db.select().from(categories).where(eq(categories.id, id)).limit(1);
    return row ?? null;
  }

  async getCategoryBySlug(slug: string) {
    const [row] = await this.db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
    return row ?? null;
  }

  async getCategoriesByIds(ids: string[]) {
    if (ids.length === 0) return [];
    return this.db.select().from(categories).where(inArray(categories.id, ids));
  }

  async countProductsByCategory(id: string): Promise<number> {
    const [row] = await this.db.select({ total: count() }).from(productCategories)
      .where(eq(productCategories.categoryId, id));
    return row?.total ?? 0;
  }

  async createCategory(input: Pick<typeof categories.$inferSelect, 'parentId' | 'name' | 'slug' | 'description' | 'sortOrder' | 'status'>) {
    const [row] = await this.db.insert(categories).values({ id: createEntityId('cat'), ...input }).returning();
    if (!row) throw new Error('Category insert returned no row.');
    return row;
  }

  async updateCategory(id: string, input: Partial<Pick<typeof categories.$inferSelect, 'parentId' | 'name' | 'slug' | 'description' | 'sortOrder' | 'status'>>) {
    const [row] = await this.db.update(categories).set({ ...input, updatedAt: new Date() }).where(eq(categories.id, id)).returning();
    return row ?? null;
  }

  async listProducts(query: ProductPageQuery): Promise<Page<ProductListRow>> {
    const conditions = productConditions(query);
    if (query.categoryId) {
      const matchingCategory = this.db
        .select({ productId: productCategories.productId })
        .from(productCategories)
        .innerJoin(categories, eq(categories.id, productCategories.categoryId))
        .where(and(
          eq(productCategories.productId, products.id),
          eq(productCategories.categoryId, query.categoryId),
          ...(query.publicOnly ? [eq(categories.status, 'ACTIVE')] : []),
        ));
      conditions.push(exists(matchingCategory));
    }
    const where = and(...conditions);
    const priceStats = this.db
      .select({
        productId: productVariants.productId,
        variantCount: count(productVariants.id).as('variant_count'),
        minPrice: min(productVariants.price).as('min_price'),
        maxPrice: max(productVariants.price).as('max_price'),
      })
      .from(productVariants)
      .where(query.publicOnly ? eq(productVariants.status, 'ACTIVE') : undefined)
      .groupBy(productVariants.productId)
      .as('catalog_price_stats');
    const sort = query.sort ?? '-createdAt';
    const order: SQL[] = [];
    switch (sort) {
      case 'name': order.push(asc(products.name)); break;
      case '-name': order.push(desc(products.name)); break;
      case 'createdAt': order.push(asc(products.createdAt)); break;
      case 'updatedAt': order.push(asc(products.updatedAt)); break;
      case '-updatedAt': order.push(desc(products.updatedAt)); break;
      case 'price': order.push(asc(priceStats.minPrice)); break;
      case '-price': order.push(desc(priceStats.minPrice)); break;
      default: order.push(desc(products.createdAt));
    }
    order.push(desc(products.createdAt), asc(products.id));
    const [rows, totals] = await Promise.all([
      this.db.select({
        product: products,
        productType: { id: productTypes.id, code: productTypes.code, name: productTypes.name },
        variantCount: priceStats.variantCount,
        minPrice: priceStats.minPrice,
        maxPrice: priceStats.maxPrice,
      })
        .from(products)
        .innerJoin(productTypes, eq(productTypes.id, products.productTypeId))
        .leftJoin(priceStats, eq(priceStats.productId, products.id))
        .where(where)
        .orderBy(...order)
        .limit(query.pageSize)
        .offset(pageOffset(query)),
      this.db.select({ total: count() })
        .from(products)
        .innerJoin(productTypes, eq(productTypes.id, products.productTypeId))
        .where(where),
    ]);
    const ids = rows.map(({ product }) => product.id);
    const assigned = ids.length
      ? await this.db.select({ productId: productCategories.productId, category: categories })
          .from(productCategories)
          .innerJoin(categories, eq(categories.id, productCategories.categoryId))
          .where(inArray(productCategories.productId, ids))
      : [];
    const categoriesByProduct = new Map<string, typeof categories.$inferSelect[]>();
    for (const row of assigned) {
      if (query.publicOnly && row.category.status !== 'ACTIVE') continue;
      const list = categoriesByProduct.get(row.productId) ?? [];
      list.push(row.category);
      categoriesByProduct.set(row.productId, list);
    }
    return {
      items: rows.map((row) => ({
        product: row.product,
        productType: row.productType,
        categories: categoriesByProduct.get(row.product.id) ?? [],
        variantCount: row.variantCount ?? 0,
        minPrice: row.minPrice ?? null,
        maxPrice: row.maxPrice ?? null,
      })),
      total: totals[0]?.total ?? 0,
    };
  }

  async getProduct(id: string) {
    const [row] = await this.db.select().from(products).where(eq(products.id, id)).limit(1);
    return row ?? null;
  }

  async getProductBySlug(slug: string) {
    const [row] = await this.db.select().from(products).where(eq(products.slug, slug)).limit(1);
    return row ?? null;
  }

  async getProductBundle(id: string, publicOnly = false) {
    const conditions: SQL[] = [eq(products.id, id)];
    if (publicOnly) conditions.push(eq(products.status, 'ACTIVE'), eq(productTypes.isActive, true));
    const [joined] = await this.db.select({ product: products, productType: productTypes })
      .from(products)
      .innerJoin(productTypes, eq(productTypes.id, products.productTypeId))
      .where(and(...conditions))
      .limit(1);
    if (!joined) return null;
    const assigned = await this.db.select({ category: categories, isPrimary: productCategories.isPrimary }).from(productCategories)
      .innerJoin(categories, eq(categories.id, productCategories.categoryId))
      .where(and(eq(productCategories.productId, id), ...(publicOnly ? [eq(categories.status, 'ACTIVE')] : [])))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
    const variants = await this.listVariants(id, publicOnly);
    const media = await this.db.select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType, widthPx: mediaAssets.widthPx, heightPx: mediaAssets.heightPx, sortOrder: productMedia.sortOrder, isPrimary: productMedia.isPrimary })
      .from(productMedia)
      .innerJoin(mediaAssets, eq(mediaAssets.id, productMedia.mediaId))
      .where(and(
        eq(productMedia.productId, id),
        sql`${productMedia.variantId} IS NULL`,
        eq(mediaAssets.visibility, 'PUBLIC'),
        eq(mediaAssets.status, 'READY'),
      ))
      .orderBy(asc(productMedia.sortOrder));
    return {
      product: joined.product,
      productType: joined.productType,
      categories: assigned.map(({ category, isPrimary }) => ({ ...category, isPrimary })),
      variants,
      media,
    };
  }

  async createProduct(input: Pick<typeof products.$inferSelect, 'productTypeId' | 'name' | 'slug' | 'description' | 'metadata' | 'optionConfig' | 'baseArtworkMediaId' | 'status'>) {
    const [row] = await this.db.insert(products).values({ id: createEntityId('prd'), ...input }).returning();
    if (!row) throw new Error('Product insert returned no row.');
    return row;
  }

  async updateProduct(id: string, input: Partial<Pick<typeof products.$inferSelect, 'productTypeId' | 'name' | 'slug' | 'description' | 'metadata' | 'optionConfig' | 'baseArtworkMediaId'>>) {
    const [row] = await this.db.update(products).set({ ...input, updatedAt: new Date() }).where(eq(products.id, id)).returning();
    return row ?? null;
  }

  async setProductStatus(id: string, status: typeof products.$inferSelect.status) {
    const [row] = await this.db.update(products).set({ status, updatedAt: new Date() }).where(eq(products.id, id)).returning();
    return row ?? null;
  }

  async replaceProductCategories(productId: string, assignments: ProductCategoryAssignment[]): Promise<void> {
    await this.db.delete(productCategories).where(eq(productCategories.productId, productId));
    if (assignments.length > 0) {
      await this.db.insert(productCategories).values(assignments.map((assignment) => ({
        productId,
        categoryId: assignment.categoryId,
        isPrimary: assignment.isPrimary,
      })));
    }
  }

  async listVariants(productId: string, activeOnly = false) {
    return this.db.select().from(productVariants)
      .where(and(eq(productVariants.productId, productId), ...(activeOnly ? [eq(productVariants.status, 'ACTIVE')] : [])))
      .orderBy(desc(productVariants.isDefault), asc(productVariants.sku));
  }

  async getVariant(productId: string, variantId: string) {
    const [row] = await this.db.select().from(productVariants)
      .where(and(eq(productVariants.productId, productId), eq(productVariants.id, variantId))).limit(1);
    return row ?? null;
  }

  async createVariant(input: Pick<typeof productVariants.$inferSelect, 'productId' | 'sku' | 'optionValues' | 'variantKey' | 'price' | 'currency' | 'inventoryItemId' | 'printConfig' | 'artworkMediaId' | 'isDefault' | 'status'>) {
    const [row] = await this.db.insert(productVariants).values({ id: createEntityId('var'), ...input }).returning();
    if (!row) throw new Error('Variant insert returned no row.');
    return row;
  }

  async updateVariant(productId: string, variantId: string, input: Partial<Pick<typeof productVariants.$inferSelect, 'sku' | 'optionValues' | 'variantKey' | 'price' | 'currency' | 'inventoryItemId' | 'printConfig' | 'artworkMediaId' | 'status'>>) {
    const [row] = await this.db.update(productVariants)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(productVariants.productId, productId), eq(productVariants.id, variantId)))
      .returning();
    return row ?? null;
  }

  async clearDefaultVariants(productId: string): Promise<void> {
    await this.db.update(productVariants).set({ isDefault: false, updatedAt: new Date() })
      .where(and(eq(productVariants.productId, productId), eq(productVariants.isDefault, true)));
  }

  async setVariantDefault(productId: string, variantId: string) {
    const [row] = await this.db.update(productVariants)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(and(eq(productVariants.productId, productId), eq(productVariants.id, variantId)))
      .returning();
    return row ?? null;
  }
}

export function createDrizzleCatalogStore(database: DatabaseClient['db']): CatalogUnitOfWork {
  const root = new DrizzleCatalogStore(database);
  return Object.assign(root, {
    async transaction<T>(work: (store: CatalogStore) => Promise<T>): Promise<T> {
      return database.transaction(async (transaction) => work(new DrizzleCatalogStore(transaction)));
    },
  });
}
