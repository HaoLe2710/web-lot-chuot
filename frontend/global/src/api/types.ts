import type { paths } from './schema';

type AdminProductsPath = '/api/v1/admin/catalog/products';
type ProductTypesPath = '/api/v1/admin/catalog/product-types';
type MetadataPath = '/api/v1/admin/catalog/metadata';
type CategoriesPath = '/api/v1/admin/catalog/categories';
type PublicProductsPath = '/api/v1/products';
type PublicProductPath = '/api/v1/products/{slug}';
type PublicCategoriesPath = '/api/v1/categories';
type AdminInventoryItemsPath = '/api/v1/admin/inventory/items';
type AdminInventoryItemPath = '/api/v1/admin/inventory/items/{id}';

export type AdminProductQuery = NonNullable<paths[AdminProductsPath]['get']['parameters']['query']>;
export type AdminProductListItem = paths[AdminProductsPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type AdminProductDetail = paths['/api/v1/admin/catalog/products/{id}']['get']['responses'][200]['content']['application/json']['data'];
export type ProductMediaItem = paths['/api/v1/admin/catalog/products/{id}/media']['get']['responses'][200]['content']['application/json']['data'][number];
export type ProductMediaUploadIntent = paths['/api/v1/admin/catalog/products/{id}/media/upload-intents']['post']['responses'][201]['content']['application/json']['data'];
export type ProductMediaUploadInput = NonNullable<paths['/api/v1/admin/catalog/products/{id}/media/upload-intents']['post']['requestBody']>['content']['application/json'];
export type ProductMediaGalleryInput = NonNullable<paths['/api/v1/admin/catalog/products/{id}/media/gallery']['put']['requestBody']>['content']['application/json'];
export type ProductInput = NonNullable<paths[AdminProductsPath]['post']['requestBody']>['content']['application/json'];
export type ProductPatch = NonNullable<paths['/api/v1/admin/catalog/products/{id}']['patch']['requestBody']>['content']['application/json'];
export type ProductTypeItem = paths[ProductTypesPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type ProductTypeInput = NonNullable<paths[ProductTypesPath]['post']['requestBody']>['content']['application/json'];
export type ProductTypePatch = NonNullable<paths['/api/v1/admin/catalog/product-types/{id}']['patch']['requestBody']>['content']['application/json'];
export type MetadataItem = paths[MetadataPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type MetadataInput = NonNullable<paths[MetadataPath]['post']['requestBody']>['content']['application/json'];
export type MetadataPatch = NonNullable<paths['/api/v1/admin/catalog/metadata/{id}']['patch']['requestBody']>['content']['application/json'];
export type CategoryItem = paths[CategoriesPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type CategoryInput = NonNullable<paths[CategoriesPath]['post']['requestBody']>['content']['application/json'];
export type CategoryPatch = NonNullable<paths['/api/v1/admin/catalog/categories/{id}']['patch']['requestBody']>['content']['application/json'];
export type VariantInput = NonNullable<paths['/api/v1/admin/catalog/products/{id}/variants']['post']['requestBody']>['content']['application/json'];
export type VariantPatch = NonNullable<paths['/api/v1/admin/catalog/products/{id}/variants/{variantId}']['patch']['requestBody']>['content']['application/json'];
export type CategoryAssignments = NonNullable<paths['/api/v1/admin/catalog/products/{id}/categories']['put']['requestBody']>['content']['application/json'];
export type PublicProductListItem = paths[PublicProductsPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type PublicProduct = paths[PublicProductPath]['get']['responses'][200]['content']['application/json']['data'];
export type PublicProductQuery = NonNullable<paths[PublicProductsPath]['get']['parameters']['query']>;
export type PublicCategory = paths[PublicCategoriesPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type PublicProductType = Pick<paths['/api/v1/product-types']['get']['responses'][200]['content']['application/json']['data'][number], 'id' | 'code' | 'name'>;
export type PageMeta = paths[AdminProductsPath]['get']['responses'][200]['content']['application/json']['meta'];
export type InventoryQuery = NonNullable<paths[AdminInventoryItemsPath]['get']['parameters']['query']>;
export type InventoryItem = paths[AdminInventoryItemsPath]['get']['responses'][200]['content']['application/json']['data'][number];
export type InventoryDetail = paths[AdminInventoryItemPath]['get']['responses'][200]['content']['application/json']['data'];
export type InventoryItemInput = NonNullable<paths[AdminInventoryItemsPath]['post']['requestBody']>['content']['application/json'];
export type InventoryItemPatch = NonNullable<paths[AdminInventoryItemPath]['patch']['requestBody']>['content']['application/json'];
export type InventoryReceiptInput = NonNullable<paths['/api/v1/admin/inventory/items/{id}/receipts']['post']['requestBody']>['content']['application/json'];
export type InventoryAdjustmentInput = NonNullable<paths['/api/v1/admin/inventory/items/{id}/adjustments']['post']['requestBody']>['content']['application/json'];
export type InventoryMovement = paths['/api/v1/admin/inventory/items/{id}/movements']['get']['responses'][200]['content']['application/json']['data'][number];
export type InventoryVariantLink = InventoryDetail['variants'][number];

export interface ApiProblem {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  code?: string;
  requestId?: string;
  violations?: string[];
}
