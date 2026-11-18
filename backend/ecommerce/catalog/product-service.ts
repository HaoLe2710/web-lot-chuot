import type { JsonObject } from '../../core/database/schema/shared.js';
import type { StoragePort } from '../../core/contracts/storage.js';
import type {
  CatalogPageQuery,
  CatalogStore,
  CatalogUnitOfWork,
  ProductCategoryAssignment,
  ProductPageQuery,
  CatalogMediaEntry,
} from '../../core/repositories/catalog-store.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { ProductInput, ProductPatch, VariantInput, VariantPatch } from './contracts.js';
import { normalizeDefaultMetadata, normalizeOptionConfig, normalizeVndPrice, notFound, validateMetadataConfig, validateProductMetadata, validatePrintConfig, validateSlug, validateOptionValues } from './rules.js';

function cleanName(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError(400, 'INVALID_CATALOG_VALUE', 'Bad Request', `${label} is required.`);
  return normalized;
}

function cleanDescription(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? '';
  return normalized || null;
}

function assignments(value: ProductCategoryAssignment[] = []): ProductCategoryAssignment[] {
  const categoryIds = value.map(({ categoryId }) => categoryId);
  if (new Set(categoryIds).size !== categoryIds.length) {
    throw new DomainError(400, 'DUPLICATE_CATEGORY', 'Bad Request', 'A category can be assigned only once to a product.');
  }
  if (value.filter(({ isPrimary }) => isPrimary).length > 1) {
    throw new DomainError(400, 'MULTIPLE_PRIMARY_CATEGORIES', 'Bad Request', 'A product can have at most one primary category.');
  }
  return value;
}

async function ensureAssignableCategories(store: CatalogStore, value: ProductCategoryAssignment[]) {
  const categories = await store.getCategoriesByIds(value.map(({ categoryId }) => categoryId));
  if (categories.length !== value.length) notFound('Category');
  if (categories.some((category) => category.status !== 'ACTIVE')) {
    throw new DomainError(409, 'INACTIVE_CATEGORY', 'Conflict', 'Inactive categories cannot be assigned to a product.');
  }
}

async function getProductContext(store: CatalogStore, productTypeId: string, metadata: JsonObject, optionConfig: JsonObject) {
  const productType = await store.getProductType(productTypeId);
  if (!productType) notFound('Product type');
  const defaults = normalizeDefaultMetadata(productType.defaultMetadata);
  const definitions = await store.getMetadataByCodes(defaults.fields);
  const values = validateProductMetadata(metadata, defaults, definitions);
  const options = normalizeOptionConfig(optionConfig);
  return { productType, defaults, definitions, values, options };
}

function checkedVariant(optionConfig: JsonObject, input: VariantInput) {
  const { values, key } = validateOptionValues(input.optionValues as JsonObject, optionConfig);
  const price = normalizeVndPrice(input.price);
  const printConfig = validatePrintConfig(input.printConfig ?? null);
  return {
    sku: cleanName(input.sku, 'SKU').toUpperCase(),
    optionValues: values,
    variantKey: key,
    price,
    currency: 'VND',
    inventoryItemId: input.inventoryItemId ?? null,
    printConfig: printConfig as unknown as JsonObject | null,
    artworkMediaId: input.artworkMediaId ?? null,
    isDefault: input.isDefault ?? false,
    status: input.status ?? 'ACTIVE',
  } as const;
}

async function ensureActiveInventoryMappings(store: CatalogStore, inventoryItemIds: Array<string | null>): Promise<void> {
  const ids = [...new Set(inventoryItemIds.filter((id): id is string => id !== null))].sort();
  for (const id of ids) {
    const item = await store.getInventoryItem(id, true);
    if (!item) {
      throw new DomainError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Not Found', 'The linked inventory item was not found.');
    }
    if (item.status !== 'ACTIVE') {
      throw new DomainError(409, 'INVENTORY_ITEM_INACTIVE', 'Conflict', 'A variant can only be linked to an active inventory item.');
    }
  }
}

function productPageQuery(query: CatalogPageQuery & {
  status?: ProductPageQuery['status'];
  productTypeId?: string;
  categoryId?: string;
  sort?: ProductPageQuery['sort'];
  publicOnly?: boolean;
}): ProductPageQuery {
  return {
    page: query.page,
    pageSize: query.pageSize,
    ...(query.search !== undefined ? { search: query.search } : {}),
    ...(query.includeInactive !== undefined ? { includeInactive: query.includeInactive } : {}),
    ...(query.status !== undefined ? { status: query.status } : {}),
    ...(query.productTypeId !== undefined ? { productTypeId: query.productTypeId } : {}),
    ...(query.categoryId !== undefined ? { categoryId: query.categoryId } : {}),
    ...(query.sort !== undefined ? { sort: query.sort } : {}),
    ...(query.publicOnly !== undefined ? { publicOnly: query.publicOnly } : {}),
  };
}

function serializeProduct(product: Awaited<ReturnType<CatalogStore['getProduct']>> & {}) {
  const options = normalizeOptionConfig(product.optionConfig);
  return {
    id: product.id,
    productTypeId: product.productTypeId,
    name: product.name,
    slug: product.slug,
    description: product.description,
    metadata: product.metadata,
    optionConfig: options,
    baseArtworkMediaId: product.baseArtworkMediaId,
    status: product.status,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

function serializeVariant(variant: NonNullable<Awaited<ReturnType<CatalogStore['getVariant']>>>) {
  return {
    id: variant.id,
    productId: variant.productId,
    sku: variant.sku,
    optionValues: variant.optionValues,
    variantKey: variant.variantKey.trim(),
    price: variant.price,
    currency: variant.currency.trim(),
    inventoryItemId: variant.inventoryItemId,
    printConfig: variant.printConfig as unknown as JsonObject | null,
    artworkMediaId: variant.artworkMediaId,
    isDefault: variant.isDefault,
    status: variant.status,
    createdAt: variant.createdAt.toISOString(),
    updatedAt: variant.updatedAt.toISOString(),
  };
}

export class ProductCatalogService {
  constructor(private readonly store: CatalogUnitOfWork, private readonly mediaStorage?: StoragePort) {}

  async listAdmin(query: ProductPageQuery) {
    const result = await this.store.listProducts(query);
    return {
      data: result.items.map((item) => ({
        ...serializeProduct(item.product),
        productType: item.productType,
        categories: item.categories.map((category) => ({
          id: category.id,
          parentId: category.parentId,
          name: category.name,
          slug: category.slug,
          description: category.description,
          sortOrder: category.sortOrder,
          status: category.status,
          createdAt: category.createdAt.toISOString(),
          updatedAt: category.updatedAt.toISOString(),
        })),
        variantCount: item.variantCount,
        minPrice: item.minPrice,
        maxPrice: item.maxPrice,
      })),
      total: result.total,
    };
  }

  async getAdmin(id: string) {
    return this.getAdminFrom(this.store, id);
  }

  private async getAdminFrom(store: CatalogStore, id: string) {
    const bundle = await store.getProductBundle(id);
    if (!bundle) notFound('Product');
    const productCount = await store.countProductsByType(bundle.productType.id);
    return {
      product: serializeProduct(bundle.product),
      productType: {
        id: bundle.productType.id,
        code: bundle.productType.code,
        name: bundle.productType.name,
        description: bundle.productType.description,
        defaultMetadata: normalizeDefaultMetadata(bundle.productType.defaultMetadata),
        isActive: bundle.productType.isActive,
        productCount,
        createdAt: bundle.productType.createdAt.toISOString(),
        updatedAt: bundle.productType.updatedAt.toISOString(),
      },
      categories: bundle.categories.map((category) => ({
        id: category.id,
        parentId: category.parentId,
        name: category.name,
        slug: category.slug,
        description: category.description,
        sortOrder: category.sortOrder,
        status: category.status,
        isPrimary: category.isPrimary,
        createdAt: category.createdAt.toISOString(),
        updatedAt: category.updatedAt.toISOString(),
      })),
      variants: bundle.variants.map(serializeVariant),
      media: bundle.media.map(({ id, mimeType, widthPx, heightPx, sortOrder, isPrimary }) => ({
        id, mimeType, widthPx, heightPx, sortOrder, isPrimary,
      })),
    };
  }

  async create(input: ProductInput) {
    const name = cleanName(input.name, 'Product name');
    const slug = validateSlug(input.slug, 'Product slug');
    const metadata = (input.metadata ?? {}) as JsonObject;
    const optionConfig = (input.optionConfig ?? { schemaVersion: 1, options: [] }) as JsonObject;
    const categoryAssignments = assignments(input.categories ?? []);
    return this.store.transaction(async (store) => {
      const context = await getProductContext(store, input.productTypeId, metadata, optionConfig);
      if (!context.productType.isActive) {
        throw new DomainError(409, 'INACTIVE_PRODUCT_TYPE', 'Conflict', 'New products must use an active product type.');
      }
      await ensureAssignableCategories(store, categoryAssignments);
      const variants = input.variants ?? [];
      if (variants.filter(({ isDefault }) => isDefault).length > 1) {
        throw new DomainError(400, 'MULTIPLE_DEFAULT_VARIANTS', 'Bad Request', 'A product can have only one default variant.');
      }
      const normalizedVariants = variants.map((variant) => checkedVariant(optionConfig, variant));
      await ensureActiveInventoryMappings(store, normalizedVariants.map(({ inventoryItemId }) => inventoryItemId));
      const keys = normalizedVariants.map(({ variantKey }) => variantKey);
      if (new Set(keys).size !== keys.length) {
        throw new DomainError(409, 'DUPLICATE_VARIANT_OPTIONS', 'Conflict', 'This option combination appears more than once.');
      }
      const product = await store.createProduct({
        productTypeId: input.productTypeId,
        name,
        slug,
        description: cleanDescription(input.description),
        metadata: context.values,
        optionConfig: context.options as unknown as JsonObject,
        baseArtworkMediaId: input.baseArtworkMediaId ?? null,
        status: 'DRAFT',
      });
      await store.replaceProductCategories(product.id, categoryAssignments);
      if (normalizedVariants.some(({ isDefault }) => isDefault)) await store.clearDefaultVariants(product.id);
      for (const variant of normalizedVariants) {
        await store.createVariant({ productId: product.id, ...variant });
      }
      return this.getAdminFrom(store, product.id);
    });
  }

  async update(id: string, input: ProductPatch) {
    return this.store.transaction(async (store) => {
      const current = await store.getProduct(id);
      if (!current) notFound('Product');
      const productTypeId = input.productTypeId ?? current.productTypeId;
      const metadata = (input.metadata ?? current.metadata) as JsonObject;
      const optionConfig = (input.optionConfig ?? current.optionConfig) as JsonObject;
      const context = await getProductContext(store, productTypeId, metadata, optionConfig);
      if (input.productTypeId !== undefined && !context.productType.isActive) {
        throw new DomainError(409, 'INACTIVE_PRODUCT_TYPE', 'Conflict', 'Products cannot be moved to an inactive product type.');
      }
      const existingVariants = await store.listVariants(id);
      for (const variant of existingVariants) {
        try {
          validateOptionValues(variant.optionValues, context.options as unknown as JsonObject);
        } catch {
          throw new DomainError(409, 'OPTION_CONFIG_IN_USE', 'Conflict', 'The option configuration change would make an existing variant invalid.');
        }
      }
      const patch: Parameters<CatalogStore['updateProduct']>[1] = {
        productTypeId,
        metadata: context.values,
        optionConfig: context.options as unknown as JsonObject,
      };
      if (input.name !== undefined) patch.name = cleanName(input.name, 'Product name');
      if (input.slug !== undefined) patch.slug = validateSlug(input.slug, 'Product slug');
      if (input.description !== undefined) patch.description = cleanDescription(input.description);
      if (input.baseArtworkMediaId !== undefined) patch.baseArtworkMediaId = input.baseArtworkMediaId;
      const updated = await store.updateProduct(id, patch);
      if (!updated) notFound('Product');
      if (current.status === 'ACTIVE') {
        const issues = await this.publishViolations(store, updated);
        if (issues.length > 0) {
          throw new DomainError(409, 'ACTIVE_PRODUCT_INVALID', 'Conflict', 'The update would make the active product invalid.', { violations: issues });
        }
      }
      return this.getAdminFrom(store, id);
    });
  }

  async assignCategories(id: string, value: ProductCategoryAssignment[]) {
    const normalized = assignments(value);
    await this.store.transaction(async (store) => {
      const product = await store.getProduct(id);
      if (!product) notFound('Product');
      await ensureAssignableCategories(store, normalized);
      await store.replaceProductCategories(id, normalized);
    });
    return this.getAdmin(id);
  }

  async listVariants(id: string) {
    if (!await this.store.getProduct(id)) notFound('Product');
    return (await this.store.listVariants(id)).map(serializeVariant);
  }

  async createVariant(productId: string, input: VariantInput) {
    return this.store.transaction(async (store) => {
      const product = await store.getProduct(productId);
      if (!product) notFound('Product');
      const variant = checkedVariant(product.optionConfig, input);
      await ensureActiveInventoryMappings(store, [variant.inventoryItemId]);
      if (variant.isDefault) await store.clearDefaultVariants(productId);
      const created = await store.createVariant({ productId, ...variant });
      if (product.status === 'ACTIVE') {
        const issues = await this.publishViolations(store, product);
        if (issues.length > 0) throw new DomainError(409, 'ACTIVE_PRODUCT_INVALID', 'Conflict', 'The variant would make the active product invalid.', { violations: issues });
      }
      return serializeVariant(created);
    });
  }

  async updateVariant(productId: string, variantId: string, input: VariantPatch) {
    return this.store.transaction(async (store) => {
      const product = await store.getProduct(productId);
      if (!product) notFound('Product');
      const current = await store.getVariant(productId, variantId);
      if (!current) notFound('Variant');
      const optionValues = input.optionValues ?? current.optionValues;
      const checked = validateOptionValues(optionValues, product.optionConfig);
      const patch: Parameters<CatalogStore['updateVariant']>[2] = {
        optionValues: checked.values,
        variantKey: checked.key,
      };
      if (input.sku !== undefined) patch.sku = cleanName(input.sku, 'SKU').toUpperCase();
      if (input.price !== undefined) patch.price = normalizeVndPrice(input.price);
      if (input.currency !== undefined && input.currency !== 'VND') throw new DomainError(400, 'UNSUPPORTED_CURRENCY', 'Bad Request', 'Catalog variants currently use VND.');
      if (input.inventoryItemId !== undefined) patch.inventoryItemId = input.inventoryItemId;
      if (input.inventoryItemId !== undefined) await ensureActiveInventoryMappings(store, [input.inventoryItemId]);
      if (input.printConfig !== undefined) patch.printConfig = validatePrintConfig(input.printConfig as JsonObject | null) as unknown as JsonObject | null;
      if (input.artworkMediaId !== undefined) patch.artworkMediaId = input.artworkMediaId;
      if (input.status !== undefined) patch.status = input.status;
      const updated = await store.updateVariant(productId, variantId, patch);
      if (!updated) notFound('Variant');
      if (product.status === 'ACTIVE') {
        const issues = await this.publishViolations(store, product);
        if (issues.length > 0) throw new DomainError(409, 'ACTIVE_PRODUCT_INVALID', 'Conflict', 'The update would make the active product invalid.', { violations: issues });
      }
      return serializeVariant(updated);
    });
  }

  async setDefaultVariant(productId: string, variantId: string) {
    return this.store.transaction(async (store) => {
      const product = await store.getProduct(productId);
      if (!product) notFound('Product');
      const variant = await store.getVariant(productId, variantId);
      if (!variant) notFound('Variant');
      if (variant.status !== 'ACTIVE') throw new DomainError(409, 'INACTIVE_DEFAULT_VARIANT', 'Conflict', 'An inactive variant cannot be the default.');
      await store.clearDefaultVariants(productId);
      const updated = await store.setVariantDefault(productId, variantId);
      if (!updated) notFound('Variant');
      if (product.status === 'ACTIVE') {
        const issues = await this.publishViolations(store, product);
        if (issues.length > 0) throw new DomainError(409, 'ACTIVE_PRODUCT_INVALID', 'Conflict', 'The default change would make the active product invalid.', { violations: issues });
      }
      return serializeVariant(updated);
    });
  }

  async publishChecklist(id: string) {
    const product = await this.store.getProduct(id);
    if (!product) notFound('Product');
    const violations = await this.publishViolations(this.store, product);
    return { publishable: violations.length === 0, violations };
  }

  async publish(id: string) {
    return this.store.transaction(async (store) => {
      const product = await store.getProduct(id);
      if (!product) notFound('Product');
      const violations = await this.publishViolations(store, product);
      if (violations.length > 0) {
        throw new DomainError(422, 'PRODUCT_NOT_READY', 'Unprocessable Content', 'Complete the product requirements before publishing.', { violations });
      }
      const updated = await store.setProductStatus(id, 'ACTIVE');
      if (!updated) notFound('Product');
      return this.getAdminFrom(store, id);
    });
  }

  async unpublish(id: string) {
    const product = await this.store.getProduct(id);
    if (!product) notFound('Product');
    if (product.status === 'ARCHIVED') throw new DomainError(409, 'INVALID_STATUS_TRANSITION', 'Conflict', 'An archived product cannot be unpublished.');
    const updated = await this.store.setProductStatus(id, 'DRAFT');
    if (!updated) notFound('Product');
    return this.getAdmin(id);
  }

  async archive(id: string) {
    const updated = await this.store.setProductStatus(id, 'ARCHIVED');
    if (!updated) notFound('Product');
    return this.getAdmin(id);
  }

  async listPublic(query: CatalogPageQuery & { search?: string; categoryId?: string; productTypeId?: string; sort?: ProductPageQuery['sort'] }) {
    const result = await this.store.listProducts(productPageQuery({ ...query, publicOnly: true }));
    const mediaStorage = this.mediaStorage;
    return {
      data: result.items.map(({ product, productType, categories, minPrice, maxPrice, primaryMedia }) => ({
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        productType,
        categories: categories.map(({ id, name, slug }) => ({ id, name, slug })),
        minPrice,
        maxPrice,
        media: mediaStorage && primaryMedia && isPublicProductMedia(primaryMedia)
          ? [serializePublicMedia(primaryMedia, mediaStorage)]
          : [],
      })),
      total: result.total,
    };
  }

  async getPublicBySlug(slug: string) {
    const product = await this.store.getProductBySlug(slug);
    if (!product || product.status !== 'ACTIVE') notFound('Product');
    const bundle = await this.store.getProductBundle(product.id, true);
    if (!bundle) notFound('Product');
    const defaults = normalizeDefaultMetadata(bundle.productType.defaultMetadata);
    const definitions = await this.store.getMetadataByCodes(defaults.fields);
    const values = validateProductMetadata(bundle.product.metadata, defaults, definitions);
    const metadata = defaults.fields.flatMap((code) => {
      const value = values[code];
      const definition = definitions.find((entry) => entry.code === code);
      if (value === undefined || !definition) return [];
      const config = validateMetadataConfig(definition.dataType as 'text' | 'number' | 'boolean' | 'select' | 'multi_select', definition.config);
      return [{
        code,
        name: definition.name,
        dataType: definition.dataType,
        value,
        ...(config.unit ? { unit: config.unit } : {}),
      }];
    });
    const activeVariants = bundle.variants.filter((variant) => variant.status === 'ACTIVE');
    const mediaStorage = this.mediaStorage;
    return {
      id: bundle.product.id,
      name: bundle.product.name,
      slug: bundle.product.slug,
      description: bundle.product.description,
      status: 'ACTIVE' as const,
      productType: { id: bundle.productType.id, code: bundle.productType.code, name: bundle.productType.name },
      categories: bundle.categories.map(({ id, name, slug }) => ({ id, name, slug })),
      metadata,
      optionConfig: normalizeOptionConfig(bundle.product.optionConfig),
      variants: activeVariants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        optionValues: variant.optionValues,
        price: variant.price,
        currency: variant.currency.trim(),
        isDefault: variant.isDefault,
        media: mediaStorage
          ? bundle.variantMedia.filter((entry) => entry.variantId === variant.id && isPublicProductMedia(entry))
              .map((entry) => serializePublicMedia(entry, mediaStorage))
          : [],
      })),
      media: mediaStorage
        ? bundle.media.filter(isPublicProductMedia).map((entry) => serializePublicMedia(entry, mediaStorage))
        : [],
    };
  }

  private async publishViolations(store: CatalogStore, product: NonNullable<Awaited<ReturnType<CatalogStore['getProduct']>>>) {
    const violations: string[] = [];
    try {
      cleanName(product.name, 'Product name');
      validateSlug(product.slug, 'Product slug');
    } catch (error) {
      if (error instanceof DomainError) violations.push(error.message);
      else violations.push('Product name or slug could not be validated.');
    }
    const productType = await store.getProductType(product.productTypeId);
    if (!productType || !productType.isActive) violations.push('Select an active product type.');
    try {
      if (productType) {
        const defaults = normalizeDefaultMetadata(productType.defaultMetadata);
        const definitions = await store.getMetadataByCodes(defaults.fields);
        validateProductMetadata(product.metadata, defaults, definitions);
      }
    } catch (error) {
      if (error instanceof DomainError) violations.push(error.message);
      else violations.push('Product metadata could not be validated.');
    }
    try {
      normalizeOptionConfig(product.optionConfig);
    } catch (error) {
      if (error instanceof DomainError) violations.push(error.message);
      else violations.push('Option configuration could not be validated.');
    }
    const variants = await store.listVariants(product.id);
    const active = variants.filter((variant) => variant.status === 'ACTIVE');
    if (active.length === 0) violations.push('Add at least one active variant.');
    const defaults = active.filter((variant) => variant.isDefault);
    if (defaults.length !== 1) violations.push('Choose exactly one active default variant.');
    for (const variant of active) {
      try {
        validateOptionValues(variant.optionValues, product.optionConfig);
        normalizeVndPrice(variant.price);
      } catch (error) {
        if (error instanceof DomainError) violations.push(`Variant ${variant.sku}: ${error.message}`);
      }
      if (variant.currency.trim() !== 'VND') violations.push(`Variant ${variant.sku}: use VND currency.`);
    }
    return [...new Set(violations)];
  }
}

function isPublicProductMedia(entry: CatalogMediaEntry): boolean {
  return entry.status === 'READY' && entry.visibility === 'PUBLIC' && entry.provider === 'cloudinary';
}

function serializePublicMedia(entry: CatalogMediaEntry, storage: StoragePort) {
  return {
    id: entry.id,
    variantId: entry.variantId,
    mimeType: entry.mimeType,
    widthPx: entry.widthPx,
    heightPx: entry.heightPx,
    sortOrder: entry.sortOrder,
    isPrimary: entry.isPrimary,
    url: storage.getProductImageUrl(entry.storageKey, 'display'),
    thumbnailUrl: storage.getProductImageUrl(entry.storageKey, 'thumbnail'),
  };
}
