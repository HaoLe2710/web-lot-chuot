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
import type { ProductAggregateSave, ProductInput, ProductPatch, VariantInput, VariantPatch } from './contracts.js';
import { buildStockIdentity, deriveCustomerOptionValues, deriveProductOptionConfig, descriptiveProductMetadata, normalizeDefaultMetadata, normalizeOptionConfig, normalizeVndPrice, notFound, projectProductMetadataToOwnedFields, serializeDefaultMetadata, validateMetadataConfig, validateProductMetadata, validatePrintConfig, validateSlug, validateOptionValues } from './rules.js';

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
  const productMetadataRules = defaults.schemaVersion === 2 ? descriptiveProductMetadata(defaults) : defaults;
  const values = validateProductMetadata(projectProductMetadataToOwnedFields(metadata, productMetadataRules), productMetadataRules, definitions);
  const options = defaults.schemaVersion === 2 ? { schemaVersion: 1 as const, options: [] } : normalizeOptionConfig(optionConfig);
  return { productType, defaults, definitions, values, options };
}

function productOwnedMetadataRules(defaults: ReturnType<typeof normalizeDefaultMetadata>) {
  return defaults.schemaVersion === 2 ? descriptiveProductMetadata(defaults) : defaults;
}

function rejectNewUnownedMetadata(values: JsonObject, defaults: ReturnType<typeof normalizeDefaultMetadata>, legacyValues: JsonObject = {}) {
  const owned = new Set(productOwnedMetadataRules(defaults).fields);
  for (const [code, value] of Object.entries(values)) {
    if (!owned.has(code) && (!Object.hasOwn(legacyValues, code) || !sameRecord(value as JsonObject, legacyValues[code] as JsonObject))) {
      throw new DomainError(400, 'PRODUCT_METADATA_NOT_OWNED', 'Bad Request', `Metadata “${code}” comes from the selected physical blank and cannot be entered on the product.`);
    }
  }
}

function storedProductMetadata(current: JsonObject, values: JsonObject, defaults: ReturnType<typeof normalizeDefaultMetadata>): JsonObject {
  const owned = new Set(productOwnedMetadataRules(defaults).fields);
  const preservedLegacy = Object.fromEntries(Object.entries(current).filter(([code]) => !owned.has(code)));
  return { ...preservedLegacy, ...values };
}

function checkedVariant(optionConfig: JsonObject, input: VariantInput) {
  const { values, key } = validateOptionValues((input.optionValues ?? {}) as JsonObject, optionConfig);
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

function sameRecord(left: unknown, right: unknown): boolean {
  return stableJson(left) === stableJson(right);
}

function toVariantOptionValues(value: JsonObject): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [code, choice] of Object.entries(value)) {
    if (typeof choice !== 'string') throw new DomainError(409, 'INVALID_VARIANT_OPTIONS', 'Conflict', `Stored option “${code}” is not a single selectable value.`);
    result[code] = choice;
  }
  return result;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

async function checkedVariantForProduct(store: CatalogStore, context: Awaited<ReturnType<typeof getProductContext>>, input: VariantInput) {
  if (context.defaults.schemaVersion !== 2) return checkedVariant(context.options as unknown as JsonObject, input);
  if (!input.inventoryItemId) {
    throw new DomainError(400, 'VARIANT_INVENTORY_REQUIRED', 'Bad Request', 'Choose a physical blank for every V2 product variant.');
  }
  const inventory = await store.getInventoryItem(input.inventoryItemId, true);
  if (!inventory) throw new DomainError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Not Found', 'The linked inventory item was not found.');
  if (inventory.productTypeId !== context.productType.id) {
    throw new DomainError(409, 'VARIANT_PRODUCT_TYPE_MISMATCH', 'Conflict', 'The variant blank must use the same Product Type as the product.');
  }
  const identity = buildStockIdentity(context.productType.id, context.defaults, context.definitions, inventory.specifications);
  if (!inventory.stockIdentityKey || identity.identityKey !== inventory.stockIdentityKey) {
    throw new DomainError(409, 'INVENTORY_IDENTITY_INVALID', 'Conflict', 'The linked blank needs review before it can be used by a product.');
  }
  const optionValues = deriveCustomerOptionValues(inventory.specifications, context.defaults, context.definitions);
  if (input.optionValues && !sameRecord(input.optionValues as JsonObject, optionValues as JsonObject)) {
    throw new DomainError(400, 'VARIANT_OPTIONS_DERIVED', 'Bad Request', 'Customer options come from the selected blank and cannot be entered separately.');
  }
  return checkedVariant(deriveProductOptionConfig(context.defaults, context.definitions, [optionValues]) as unknown as JsonObject, { ...input, optionValues });
}

function typedProductOptionConfig(context: Awaited<ReturnType<typeof getProductContext>>, variants: Array<{ optionValues: JsonObject | Record<string, string> }>) {
  return context.defaults.schemaVersion === 2
    ? deriveProductOptionConfig(context.defaults, context.definitions, variants.map(({ optionValues }) => toVariantOptionValues(optionValues as JsonObject)))
    : context.options;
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

async function lockInventoryMappingsForAggregate(store: CatalogStore, inventoryItemIds: Array<string | null>): Promise<void> {
  const ids = [...new Set(inventoryItemIds.filter((id): id is string => id !== null))].sort();
  for (const id of ids) {
    if (!await store.getInventoryItem(id, true)) {
      throw new DomainError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Not Found', 'The linked inventory item was not found.');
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
    const context = await getProductContext(store, bundle.product.productTypeId, bundle.product.metadata, bundle.product.optionConfig);
    const product = serializeProduct(bundle.product);
    product.optionConfig = typedProductOptionConfig(context, bundle.variants) as unknown as typeof product.optionConfig;
    return {
      product,
      productType: {
        id: bundle.productType.id,
        code: bundle.productType.code,
        name: bundle.productType.name,
        description: bundle.productType.description,
        defaultMetadata: serializeDefaultMetadata(normalizeDefaultMetadata(bundle.productType.defaultMetadata)),
        isActive: bundle.productType.isActive,
        productCount,
        inventoryItemCount: await store.countInventoryItemsByType(bundle.productType.id),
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
      rejectNewUnownedMetadata(metadata, context.defaults);
      if (!context.productType.isActive) {
        throw new DomainError(409, 'INACTIVE_PRODUCT_TYPE', 'Conflict', 'New products must use an active product type.');
      }
      await ensureAssignableCategories(store, categoryAssignments);
      const variants = input.variants ?? [];
      if (variants.filter(({ isDefault }) => isDefault).length > 1) {
        throw new DomainError(400, 'MULTIPLE_DEFAULT_VARIANTS', 'Bad Request', 'A product can have only one default variant.');
      }
      const normalizedVariants = await Promise.all(variants.map((variant) => checkedVariantForProduct(store, context, variant)));
      const productOptions = typedProductOptionConfig(context, normalizedVariants);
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
        optionConfig: productOptions as unknown as JsonObject,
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
      const current = await store.getProduct(id, true);
      if (!current) notFound('Product');
      const productTypeId = input.productTypeId ?? current.productTypeId;
      const metadata = (input.metadata ?? current.metadata) as JsonObject;
      const optionConfig = (input.optionConfig ?? current.optionConfig) as JsonObject;
      const context = await getProductContext(store, productTypeId, metadata, optionConfig);
      rejectNewUnownedMetadata(metadata, context.defaults, current.metadata);
      const metadataToStore = storedProductMetadata(current.metadata, context.values, context.defaults);
      if (input.productTypeId !== undefined && !context.productType.isActive) {
        throw new DomainError(409, 'INACTIVE_PRODUCT_TYPE', 'Conflict', 'Products cannot be moved to an inactive product type.');
      }
      const existingVariants = await store.listVariants(id);
      let normalizedExisting: Awaited<ReturnType<typeof checkedVariant>>[] = [];
      if (context.defaults.schemaVersion === 2) {
        normalizedExisting = await Promise.all(existingVariants.map((variant) => checkedVariantForProduct(store, context, {
          sku: variant.sku,
          optionValues: toVariantOptionValues(variant.optionValues),
          price: variant.price,
          currency: 'VND',
          inventoryItemId: variant.inventoryItemId,
          printConfig: variant.printConfig as Exclude<VariantInput['printConfig'], undefined>,
          artworkMediaId: variant.artworkMediaId,
          isDefault: variant.isDefault,
          status: variant.status as 'ACTIVE' | 'INACTIVE',
        })));
      } else {
        for (const variant of existingVariants) {
          try {
            validateOptionValues(variant.optionValues, context.options as unknown as JsonObject);
          } catch {
            throw new DomainError(409, 'OPTION_CONFIG_IN_USE', 'Conflict', 'The option configuration change would make an existing variant invalid.');
          }
        }
      }
      const options = context.defaults.schemaVersion === 2 ? typedProductOptionConfig(context, normalizedExisting) : context.options;
      const patch: Parameters<CatalogStore['updateProduct']>[1] = {
        productTypeId,
        metadata: metadataToStore,
        optionConfig: options as unknown as JsonObject,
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

  async saveAggregate(id: string, input: ProductAggregateSave) {
    return this.store.transaction(async (store) => {
      const current = await store.getProduct(id, true);
      if (!current) notFound('Product');
      const productTypeId = input.productTypeId;
      const metadata = (input.metadata ?? current.metadata) as JsonObject;
      const context = await getProductContext(store, productTypeId, metadata, current.optionConfig);
      rejectNewUnownedMetadata(metadata, context.defaults, current.metadata);
      const metadataToStore = storedProductMetadata(current.metadata, context.values, context.defaults);
      if (productTypeId !== current.productTypeId && !context.productType.isActive) {
        throw new DomainError(409, 'INACTIVE_PRODUCT_TYPE', 'Conflict', 'Products cannot be moved to an inactive product type.');
      }
      const existingVariants = await store.listVariants(id);
      const existingById = new Map(existingVariants.map((variant) => [variant.id, variant]));
      const existingBySku = new Map(existingVariants.map((variant) => [variant.sku.toUpperCase(), variant]));
      await lockInventoryMappingsForAggregate(store, input.variants.map(({ inventoryItemId }) => inventoryItemId));
      const prepared = await Promise.all(input.variants.map(async (draft) => {
        const existing = draft.id ? existingById.get(draft.id) : existingBySku.get(draft.sku.trim().toUpperCase());
        if (draft.id && !existing) notFound('Variant');
        const printConfig = draft.printConfig !== undefined ? draft.printConfig : existing ? existing.printConfig as Exclude<VariantInput['printConfig'], undefined> : null;
        const artworkMediaId = draft.artworkMediaId !== undefined ? draft.artworkMediaId : existing?.artworkMediaId ?? null;
        const optionValues = draft.optionValues ?? (existing ? toVariantOptionValues(existing.optionValues) : undefined);
        const variantInput: VariantInput = {
          sku: draft.sku,
          price: draft.price,
          inventoryItemId: draft.inventoryItemId,
          printConfig,
          artworkMediaId,
          isDefault: draft.isDefault,
          status: draft.status,
          ...(draft.currency ? { currency: draft.currency } : {}),
          ...(optionValues ? { optionValues } : {}),
        };
        const value = await checkedVariantForProduct(store, context, variantInput);
        return { draft, existing: existing ?? null, value };
      }));
      const matchedExistingIds = new Set(prepared.flatMap(({ existing }) => existing ? [existing.id] : []));
      if (matchedExistingIds.size !== existingVariants.length || matchedExistingIds.size !== prepared.filter(({ existing }) => existing).length) {
        throw new DomainError(400, 'VARIANTS_MUST_BE_EXPLICITLY_RETIRED', 'Bad Request', 'Keep every existing variant in the save and mark removed combinations inactive. Variant history is retained.');
      }
      if (prepared.filter(({ value }) => value.isDefault && value.status === 'ACTIVE').length > 1) {
        throw new DomainError(400, 'MULTIPLE_DEFAULT_VARIANTS', 'Bad Request', 'A product can have only one active default variant.');
      }
      const keys = prepared.map(({ value }) => value.variantKey);
      if (new Set(keys).size !== keys.length) {
        throw new DomainError(409, 'DUPLICATE_VARIANT_OPTIONS', 'Conflict', 'This option combination appears more than once.');
      }
      await ensureAssignableCategories(store, assignments(input.categories));
      await ensureActiveInventoryMappings(store, prepared.filter(({ value }) => value.status === 'ACTIVE').map(({ value }) => value.inventoryItemId));
      const productOptions = typedProductOptionConfig(context, prepared.map(({ value }) => value));
      const name = cleanName(input.name, 'Product name');
      const slug = validateSlug(input.slug, 'Product slug');
      const description = cleanDescription(input.description !== undefined ? input.description : current.description);
      const baseArtworkMediaId = input.baseArtworkMediaId !== undefined ? input.baseArtworkMediaId : current.baseArtworkMediaId;
      const categoryAssignments = assignments(input.categories);

      if (current.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        const currentBundle = await store.getProductBundle(id);
        const categoriesMatch = currentBundle && stableJson(currentBundle.categories.map(({ id: categoryId, isPrimary }) => ({ categoryId, isPrimary })).sort((a, b) => a.categoryId.localeCompare(b.categoryId))) ===
          stableJson(categoryAssignments.slice().sort((a, b) => a.categoryId.localeCompare(b.categoryId)));
        const productMatches = current.productTypeId === productTypeId && current.name === name && current.slug === slug && current.description === description &&
          stableJson(current.metadata) === stableJson(metadataToStore) && current.baseArtworkMediaId === baseArtworkMediaId;
        const variantsMatch = currentBundle && currentBundle.variants.length === prepared.length && prepared.every(({ value, existing: matched }) => {
          const item = matched ?? currentBundle.variants.find((variant) => variant.sku.toUpperCase() === value.sku.toUpperCase());
          return item !== undefined && item.sku === value.sku && item.optionValues && stableJson(item.optionValues) === stableJson(value.optionValues) &&
            item.variantKey.trim() === value.variantKey && item.price === value.price && item.currency.trim() === value.currency &&
            item.inventoryItemId === value.inventoryItemId && stableJson(item.printConfig) === stableJson(value.printConfig) &&
            item.artworkMediaId === value.artworkMediaId && item.isDefault === value.isDefault && item.status === value.status;
        });
        if (productMatches && categoriesMatch && variantsMatch) return this.getAdminFrom(store, id);
        throw new DomainError(409, 'STALE_PRODUCT_EDIT', 'Conflict', 'This product changed after the form was opened. Reload it and review the latest values before saving.');
      }

      const updated = await store.updateProduct(id, {
        productTypeId,
        name,
        slug,
        description,
        metadata: metadataToStore,
        optionConfig: productOptions as unknown as JsonObject,
        baseArtworkMediaId,
      });
      if (!updated) notFound('Product');
      await store.replaceProductCategories(id, categoryAssignments);
      for (const { existing, value } of prepared) {
        const fields = {
          sku: value.sku,
          optionValues: value.optionValues as unknown as JsonObject,
          variantKey: value.variantKey,
          price: value.price,
          currency: value.currency,
          inventoryItemId: value.inventoryItemId,
          printConfig: value.printConfig,
          artworkMediaId: value.artworkMediaId,
          status: value.status,
        };
        if (existing) {
          const updatedVariant = await store.updateVariant(id, existing.id, fields);
          if (!updatedVariant) notFound('Variant');
        } else {
          await store.createVariant({ productId: id, ...fields, isDefault: false });
        }
      }
      await store.clearDefaultVariants(id);
      const defaultIndex = prepared.findIndex(({ value }) => value.isDefault && value.status === 'ACTIVE');
      if (defaultIndex >= 0) {
        const defaultVariantId = prepared[defaultIndex]!.existing?.id ?? (await store.listVariants(id)).find((variant) => variant.sku === prepared[defaultIndex]!.value.sku)?.id;
        if (!defaultVariantId || !await store.setVariantDefault(id, defaultVariantId)) notFound('Default variant');
      }
      if (current.status === 'ACTIVE') {
        const issues = await this.publishViolations(store, updated);
        if (issues.length > 0) throw new DomainError(409, 'ACTIVE_PRODUCT_INVALID', 'Conflict', 'The aggregate save would make the active product invalid.', { violations: issues });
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
      const context = await getProductContext(store, product.productTypeId, product.metadata, product.optionConfig);
      const variant = await checkedVariantForProduct(store, context, input);
      await ensureActiveInventoryMappings(store, [variant.inventoryItemId]);
      if (variant.isDefault) await store.clearDefaultVariants(productId);
      const created = await store.createVariant({ productId, ...variant });
      const options = typedProductOptionConfig(context, await store.listVariants(productId));
      await store.updateProduct(productId, { optionConfig: options as unknown as JsonObject });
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
      const context = await getProductContext(store, product.productTypeId, product.metadata, product.optionConfig);
      let checked: { values: Record<string, string>; key: string };
      if (context.defaults.schemaVersion === 2) {
        const checkedTyped = await checkedVariantForProduct(store, context, {
          sku: input.sku ?? current.sku,
          optionValues: input.optionValues ?? toVariantOptionValues(current.optionValues),
          price: input.price ?? current.price,
          currency: input.currency ?? 'VND',
          inventoryItemId: input.inventoryItemId !== undefined ? input.inventoryItemId : current.inventoryItemId,
          printConfig: input.printConfig !== undefined ? input.printConfig : current.printConfig as Exclude<VariantInput['printConfig'], undefined>,
          artworkMediaId: input.artworkMediaId !== undefined ? input.artworkMediaId : current.artworkMediaId,
          isDefault: current.isDefault,
          status: input.status ?? current.status as 'ACTIVE' | 'INACTIVE',
        });
        checked = { values: checkedTyped.optionValues, key: checkedTyped.variantKey };
      } else {
        checked = validateOptionValues((input.optionValues ?? current.optionValues) as JsonObject, product.optionConfig);
      }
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
      const options = typedProductOptionConfig(context, await store.listVariants(productId));
      await store.updateProduct(productId, { optionConfig: options as unknown as JsonObject });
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
    const typeDefaults = normalizeDefaultMetadata(bundle.productType.defaultMetadata);
    const defaults = typeDefaults.schemaVersion === 2 ? descriptiveProductMetadata(typeDefaults) : typeDefaults;
    const definitions = await this.store.getMetadataByCodes(typeDefaults.fields);
    const values = validateProductMetadata(projectProductMetadataToOwnedFields(bundle.product.metadata, defaults), defaults, definitions);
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
    const mediaStorage = this.mediaStorage;
    const publicVariants = await Promise.all(bundle.variants.map(async (variant) => {
      const inventory = variant.inventoryItemId ? await this.store.getInventoryItem(variant.inventoryItemId) : null;
      const activeVariant = variant.status === 'ACTIVE';
      const availability = !activeVariant || !inventory || inventory.status !== 'ACTIVE'
        ? 'UNAVAILABLE' as const
        : inventory.onHandQty - inventory.reservedQty > 0 ? 'AVAILABLE' as const : 'OUT_OF_STOCK' as const;
      return {
        id: variant.id,
        sku: activeVariant ? variant.sku : null,
        optionValues: variant.optionValues,
        price: activeVariant ? variant.price : null,
        currency: activeVariant ? variant.currency.trim() as 'VND' : null,
        isDefault: variant.isDefault,
        status: variant.status as 'ACTIVE' | 'INACTIVE',
        availability,
        media: activeVariant && mediaStorage
          ? bundle.variantMedia.filter((entry) => entry.variantId === variant.id && isPublicProductMedia(entry))
              .map((entry) => serializePublicMedia(entry, mediaStorage))
          : [],
      };
    }));
    const publicOptionConfig = typeDefaults.schemaVersion === 2
      ? deriveProductOptionConfig(typeDefaults, definitions, bundle.variants.map(({ optionValues }) => toVariantOptionValues(optionValues)))
      : normalizeOptionConfig(bundle.product.optionConfig);
    return {
      id: bundle.product.id,
      name: bundle.product.name,
      slug: bundle.product.slug,
      description: bundle.product.description,
      status: 'ACTIVE' as const,
      productType: { id: bundle.productType.id, code: bundle.productType.code, name: bundle.productType.name },
      categories: bundle.categories.map(({ id, name, slug }) => ({ id, name, slug })),
      metadata,
      optionConfig: publicOptionConfig,
      variants: publicVariants,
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
    const productTypeRow = await store.getProductType(product.productTypeId);
    if (!productTypeRow || !productTypeRow.isActive) violations.push('Select an active product type.');
    try {
      if (productTypeRow) {
        const normalized = normalizeDefaultMetadata(productTypeRow.defaultMetadata);
        const defaults = normalized.schemaVersion === 2 ? descriptiveProductMetadata(normalized) : normalized;
        const definitions = await store.getMetadataByCodes(defaults.fields);
        validateProductMetadata(projectProductMetadataToOwnedFields(product.metadata, defaults), defaults, definitions);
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
    const typeDefaults = productTypeRow ? normalizeDefaultMetadata(productTypeRow.defaultMetadata) : null;
    const definitions = typeDefaults ? await store.getMetadataByCodes(typeDefaults.fields) : [];
    const optionConfig = typeDefaults?.schemaVersion === 2
      ? deriveProductOptionConfig(typeDefaults, definitions, variants.map(({ optionValues }) => toVariantOptionValues(optionValues))) as unknown as JsonObject
      : product.optionConfig;
    for (const variant of active) {
      try {
        validateOptionValues(variant.optionValues, optionConfig);
        normalizeVndPrice(variant.price);
      } catch (error) {
        if (error instanceof DomainError) violations.push(`Variant ${variant.sku}: ${error.message}`);
      }
      if (variant.currency.trim() !== 'VND') violations.push(`Variant ${variant.sku}: use VND currency.`);
      if (typeDefaults?.schemaVersion === 2) {
        try {
          if (!variant.inventoryItemId) throw new DomainError(409, 'VARIANT_INVENTORY_REQUIRED', 'Conflict', 'Choose a physical blank.');
          const item = await store.getInventoryItem(variant.inventoryItemId);
          if (!item || item.productTypeId !== product.productTypeId || item.status !== 'ACTIVE') throw new DomainError(409, 'VARIANT_INVENTORY_INVALID', 'Conflict', 'Choose an active blank of this Product Type.');
          const identity = buildStockIdentity(product.productTypeId, typeDefaults, definitions, item.specifications);
          if (identity.identityKey !== item.stockIdentityKey) throw new DomainError(409, 'INVENTORY_IDENTITY_INVALID', 'Conflict', 'Review the blank identity.');
          const derivedValues = deriveCustomerOptionValues(item.specifications, typeDefaults, definitions);
          if (!sameRecord(variant.optionValues, derivedValues as JsonObject)) throw new DomainError(409, 'VARIANT_OPTIONS_DERIVED', 'Conflict', 'The variant options no longer match its selected blank.');
        } catch (error) {
          violations.push(`Variant ${variant.sku}: ${error instanceof DomainError ? error.message : 'The selected blank is not compatible.'}`);
        }
      }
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
