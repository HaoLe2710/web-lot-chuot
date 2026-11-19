import type {
  categories,
  productCategories,
  productMetadata,
  mediaAssets,
  productTypes,
  productVariants,
  products,
  inventoryItems,
} from '../database/schema/tables.js';

export type ProductTypeRow = typeof productTypes.$inferSelect;
export type ProductMetadataRow = typeof productMetadata.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type ProductRow = typeof products.$inferSelect;
export type ProductVariantRow = typeof productVariants.$inferSelect;
export type ProductCategoryRow = typeof productCategories.$inferSelect;
export type MediaAssetRow = typeof mediaAssets.$inferSelect;
export type CatalogInventoryItemRow = typeof inventoryItems.$inferSelect;

export interface CatalogMediaEntry {
  id: string;
  variantId: string | null;
  mimeType: string;
  widthPx: number | null;
  heightPx: number | null;
  sortOrder: number;
  isPrimary: boolean;
  storageKey: string;
  provider: string;
  visibility: string;
  status: string;
  byteSize: bigint;
  ownerUserId: string | null;
  createdAt: Date;
}

export type NewMediaAsset = Pick<MediaAssetRow,
  | 'id'
  | 'provider'
  | 'storageKey'
  | 'assetFolder'
  | 'mediaPurpose'
  | 'targetProductId'
  | 'targetVariantId'
  | 'kind'
  | 'visibility'
  | 'status'
  | 'mimeType'
  | 'byteSize'
  | 'ownerUserId'
>;

export interface ReadyMediaMetadata {
  mimeType: string;
  byteSize: bigint;
  widthPx: number;
  heightPx: number;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface CatalogPageQuery {
  page: number;
  pageSize: number;
  search?: string;
  includeInactive?: boolean;
}

export interface ProductPageQuery extends CatalogPageQuery {
  status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  productTypeId?: string;
  categoryId?: string;
  sort?: 'name' | '-name' | 'createdAt' | '-createdAt' | 'updatedAt' | '-updatedAt' | 'price' | '-price';
  publicOnly?: boolean;
}

export interface ProductCategoryAssignment {
  categoryId: string;
  isPrimary: boolean;
}

export interface ProductListRow {
  product: ProductRow;
  productType: Pick<ProductTypeRow, 'id' | 'code' | 'name'>;
  categories: CategoryRow[];
  variantCount: number;
  minPrice: string | null;
  maxPrice: string | null;
  primaryMedia: CatalogMediaEntry | null;
}

export interface CatalogStore {
  listProductTypes(query: CatalogPageQuery): Promise<Page<ProductTypeRow>>;
  getProductType(id: string): Promise<ProductTypeRow | null>;
  getProductTypeByCode(code: string): Promise<ProductTypeRow | null>;
  countProductsByType(id: string): Promise<number>;
  countActiveProductsByType(id: string): Promise<number>;
  productCountsByType(ids: string[]): Promise<Array<{ productTypeId: string; count: number }>>;
  countInventoryItemsByType(id: string): Promise<number>;
  inventorySpecificationsForType(id: string): Promise<Array<Pick<CatalogInventoryItemRow, 'id' | 'specifications' | 'onHandQty' | 'reservedQty' | 'stockIdentityKey'>>>;
  productsForType(id: string): Promise<Array<Pick<ProductRow, 'id' | 'metadata' | 'status'>>>;
  createProductType(input: Pick<ProductTypeRow, 'code' | 'name' | 'description' | 'defaultMetadata' | 'isActive'>): Promise<ProductTypeRow>;
  updateProductType(id: string, input: Partial<Pick<ProductTypeRow, 'name' | 'description' | 'defaultMetadata' | 'isActive'>>): Promise<ProductTypeRow | null>;

  listMetadata(query: CatalogPageQuery): Promise<Page<ProductMetadataRow>>;
  getMetadata(id: string): Promise<ProductMetadataRow | null>;
  getMetadataByCode(code: string): Promise<ProductMetadataRow | null>;
  getMetadataByCodes(codes: string[]): Promise<ProductMetadataRow[]>;
  metadataUsage(code: string): Promise<{ productTypes: number; products: number; inventoryItems: number }>;
  productsUsingMetadata(code: string): Promise<Array<Pick<ProductRow, 'id' | 'metadata'>>>;
  createMetadata(input: Pick<ProductMetadataRow, 'code' | 'name' | 'dataType' | 'config' | 'isActive'>): Promise<ProductMetadataRow>;
  updateMetadata(id: string, input: Partial<Pick<ProductMetadataRow, 'name' | 'config' | 'isActive'>>): Promise<ProductMetadataRow | null>;

  listCategories(query: CatalogPageQuery): Promise<Page<CategoryRow>>;
  allCategories(): Promise<CategoryRow[]>;
  lockCategoryTree(): Promise<void>;
  getCategory(id: string): Promise<CategoryRow | null>;
  getCategoryBySlug(slug: string): Promise<CategoryRow | null>;
  getCategoriesByIds(ids: string[]): Promise<CategoryRow[]>;
  countProductsByCategory(id: string): Promise<number>;
  createCategory(input: Pick<CategoryRow, 'parentId' | 'name' | 'slug' | 'description' | 'sortOrder' | 'status'>): Promise<CategoryRow>;
  updateCategory(id: string, input: Partial<Pick<CategoryRow, 'parentId' | 'name' | 'slug' | 'description' | 'sortOrder' | 'status'>>): Promise<CategoryRow | null>;

  listProducts(query: ProductPageQuery): Promise<Page<ProductListRow>>;
  getProduct(id: string, lock?: boolean): Promise<ProductRow | null>;
  getProductBySlug(slug: string): Promise<ProductRow | null>;
  getProductBundle(id: string, publicOnly?: boolean): Promise<{
    product: ProductRow;
    productType: ProductTypeRow;
    categories: Array<CategoryRow & { isPrimary: boolean }>;
    variants: ProductVariantRow[];
    media: CatalogMediaEntry[];
    variantMedia: CatalogMediaEntry[];
  } | null>;
  lockProductMedia(id: string): Promise<ProductRow | null>;
  countProductMedia(id: string, legacyStorageKeyPrefix: string): Promise<number>;
  listPendingProductMedia(id: string, legacyStorageKeyPrefix: string): Promise<MediaAssetRow[]>;
  getMediaAsset(id: string): Promise<MediaAssetRow | null>;
  createMediaAsset(input: NewMediaAsset): Promise<MediaAssetRow>;
  getProductMedia(productId: string, variantId?: string | null): Promise<CatalogMediaEntry[]>;
  listProductMedia(productId: string): Promise<CatalogMediaEntry[]>;
  reserveProductMedia(productId: string, variantId: string | null, mediaId: string): Promise<void>;
  removeProductMedia(productId: string, mediaId: string): Promise<void>;
  updateMediaAssetReady(id: string, metadata: ReadyMediaMetadata): Promise<MediaAssetRow | null>;
  updateMediaAssetStatus(id: string, status: MediaAssetRow['status']): Promise<void>;
  ensureProductMediaPrimary(productId: string, variantId: string | null, mediaId: string): Promise<void>;
  replaceProductMediaGallery(productId: string, variantId: string | null, mediaIds: string[]): Promise<void>;
  listMediaAssetsForProduct(productId: string, mediaIds: string[]): Promise<MediaAssetRow[]>;
  createProduct(input: Pick<ProductRow, 'productTypeId' | 'name' | 'slug' | 'description' | 'metadata' | 'optionConfig' | 'baseArtworkMediaId' | 'status'>): Promise<ProductRow>;
  updateProduct(id: string, input: Partial<Pick<ProductRow, 'productTypeId' | 'name' | 'slug' | 'description' | 'metadata' | 'optionConfig' | 'baseArtworkMediaId'>>): Promise<ProductRow | null>;
  setProductStatus(id: string, status: ProductRow['status']): Promise<ProductRow | null>;
  replaceProductCategories(productId: string, assignments: ProductCategoryAssignment[]): Promise<void>;

  listVariants(productId: string, activeOnly?: boolean): Promise<ProductVariantRow[]>;
  getVariant(productId: string, variantId: string): Promise<ProductVariantRow | null>;
  getInventoryItem(id: string, lock?: boolean): Promise<CatalogInventoryItemRow | null>;
  createVariant(input: Pick<ProductVariantRow, 'productId' | 'sku' | 'optionValues' | 'variantKey' | 'price' | 'currency' | 'inventoryItemId' | 'printConfig' | 'artworkMediaId' | 'isDefault' | 'status'>): Promise<ProductVariantRow>;
  updateVariant(productId: string, variantId: string, input: Partial<Pick<ProductVariantRow, 'sku' | 'optionValues' | 'variantKey' | 'price' | 'currency' | 'inventoryItemId' | 'printConfig' | 'artworkMediaId' | 'status'>>): Promise<ProductVariantRow | null>;
  clearDefaultVariants(productId: string): Promise<void>;
  setVariantDefault(productId: string, variantId: string): Promise<ProductVariantRow | null>;
}

export interface CatalogUnitOfWork extends CatalogStore {
  transaction<T>(work: (store: CatalogStore) => Promise<T>): Promise<T>;
}
