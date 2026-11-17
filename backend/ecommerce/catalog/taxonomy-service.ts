import type { JsonObject, JsonValue } from '../../core/database/schema/shared.js';
import type { CatalogPageQuery, CatalogStore, CatalogUnitOfWork } from '../../core/repositories/catalog-store.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { CategoryInput, CategoryPatch, MetadataInput, MetadataPatch, ProductTypeInput, ProductTypePatch } from './contracts.js';
import {
  conflict,
  normalizeDefaultMetadata,
  notFound,
  validateCode,
  validateDefaultMetadata,
  validateMetadataConfig,
  validateProductMetadata,
  validateSlug,
} from './rules.js';

const PAGE_SIZE_LIMIT = 100;

export function normalizePageQuery(query: { page?: number; pageSize?: number; search?: string; includeInactive?: boolean }): CatalogPageQuery {
  const page = query.page ?? 1;
  const pageSize = Math.min(query.pageSize ?? 25, PAGE_SIZE_LIMIT);
  return {
    page: Math.max(1, page),
    pageSize,
    ...(query.search?.trim() ? { search: query.search.trim() } : {}),
    ...(query.includeInactive ? { includeInactive: true } : {}),
  };
}

export function pageMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

function timestamp(value: Date): string {
  return value.toISOString();
}

function normalizeDescription(value: string | null | undefined): string | null {
  const description = value?.trim() ?? '';
  return description || null;
}

function normalizeName(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError(400, 'INVALID_CATALOG_VALUE', 'Bad Request', `${label} is required.`);
  return normalized;
}

async function validateProductTypeDefaults(store: CatalogStore, value: JsonObject) {
  const normalized = normalizeDefaultMetadata(value);
  const definitions = await store.getMetadataByCodes(normalized.fields);
  return validateDefaultMetadata(value, definitions);
}

export class TaxonomyService {
  constructor(private readonly store: CatalogUnitOfWork) {}

  async listProductTypes(query: ReturnType<typeof normalizePageQuery>) {
    const result = await this.store.listProductTypes(query);
    const counts = await this.store.productCountsByType(result.items.map(({ id }) => id));
    const countByType = new Map(counts.map(({ productTypeId, count }) => [productTypeId, count]));
    return {
      data: result.items.map((item) => ({
        id: item.id,
        code: item.code,
        name: item.name,
        description: item.description,
        defaultMetadata: normalizeDefaultMetadata(item.defaultMetadata),
        isActive: item.isActive,
        productCount: countByType.get(item.id) ?? 0,
        createdAt: timestamp(item.createdAt),
        updatedAt: timestamp(item.updatedAt),
      })),
      total: result.total,
    };
  }

  async getProductType(id: string) {
    const item = await this.store.getProductType(id);
    if (!item) notFound('Product type');
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      description: item.description,
      defaultMetadata: normalizeDefaultMetadata(item.defaultMetadata),
      isActive: item.isActive,
      productCount: await this.store.countProductsByType(item.id),
      createdAt: timestamp(item.createdAt),
      updatedAt: timestamp(item.updatedAt),
    };
  }

  async createProductType(input: ProductTypeInput) {
    const code = validateCode(input.code, 'Product type code');
    const defaultMetadata = await validateProductTypeDefaults(this.store, (input.defaultMetadata ?? { schemaVersion: 1, fields: [] }) as JsonObject);
    const row = await this.store.createProductType({
      code,
      name: normalizeName(input.name, 'Product type name'),
      description: normalizeDescription(input.description),
      defaultMetadata: defaultMetadata as unknown as JsonValue,
      isActive: true,
    });
    return this.getProductType(row.id);
  }

  async updateProductType(id: string, input: ProductTypePatch) {
    const current = await this.store.getProductType(id);
    if (!current) notFound('Product type');
    const patch: Parameters<CatalogStore['updateProductType']>[1] = {};
    if (input.name !== undefined) patch.name = normalizeName(input.name, 'Product type name');
    if (input.description !== undefined) patch.description = normalizeDescription(input.description);
    if (input.defaultMetadata !== undefined) {
      const defaults = await validateProductTypeDefaults(this.store, input.defaultMetadata as JsonObject);
      const products = await this.store.productsForType(id);
      const definitions = await this.store.getMetadataByCodes(defaults.fields);
      for (const product of products) {
        try {
          validateProductMetadata(product.metadata, defaults, definitions);
        } catch {
          conflict('The product type metadata change would make an existing product invalid.', 'METADATA_IN_USE');
        }
      }
      patch.defaultMetadata = defaults as unknown as JsonValue;
    }
    if (input.isActive !== undefined) {
      if (!input.isActive && await this.store.countActiveProductsByType(id) > 0) {
        conflict('This product type is used by active products and cannot be deactivated.', 'PRODUCT_TYPE_IN_USE');
      }
      patch.isActive = input.isActive;
    }
    const row = await this.store.updateProductType(id, patch);
    if (!row) notFound('Product type');
    return this.getProductType(id);
  }

  async listMetadata(query: ReturnType<typeof normalizePageQuery>) {
    const result = await this.store.listMetadata(query);
    const data = await Promise.all(result.items.map(async (item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      dataType: item.dataType,
      config: validateMetadataConfig(item.dataType as MetadataInput['dataType'], item.config),
      isActive: item.isActive,
      usage: await this.store.metadataUsage(item.code),
      createdAt: timestamp(item.createdAt),
      updatedAt: timestamp(item.updatedAt),
    })));
    return { data, total: result.total };
  }

  async getMetadata(id: string) {
    const item = await this.store.getMetadata(id);
    if (!item) notFound('Metadata definition');
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      dataType: item.dataType,
      config: validateMetadataConfig(item.dataType as MetadataInput['dataType'], item.config),
      isActive: item.isActive,
      usage: await this.store.metadataUsage(item.code),
      createdAt: timestamp(item.createdAt),
      updatedAt: timestamp(item.updatedAt),
    };
  }

  async createMetadata(input: MetadataInput) {
    const code = validateCode(input.code, 'Metadata code');
    const config = validateMetadataConfig(input.dataType, input.config);
    const row = await this.store.createMetadata({
      code,
      name: normalizeName(input.name, 'Metadata name'),
      dataType: input.dataType,
      config: config as unknown as JsonObject,
      isActive: true,
    });
    return this.getMetadata(row.id);
  }

  async updateMetadata(id: string, input: MetadataPatch) {
    const current = await this.store.getMetadata(id);
    if (!current) notFound('Metadata definition');
    const usage = await this.store.metadataUsage(current.code);
    const patch: Parameters<CatalogStore['updateMetadata']>[1] = {};
    if (input.name !== undefined) patch.name = normalizeName(input.name, 'Metadata name');
    if (input.config !== undefined) {
      const config = validateMetadataConfig(current.dataType as MetadataInput['dataType'], input.config);
      await this.assertConfigCompatible(current.code, current.dataType as MetadataInput['dataType'], config);
      patch.config = config as unknown as JsonObject;
    }
    if (input.isActive !== undefined) {
      if (!input.isActive && usage.productTypes + usage.products > 0) {
        conflict('This metadata definition is referenced by products or product types and cannot be deactivated.', 'METADATA_IN_USE');
      }
      patch.isActive = input.isActive;
    }
    const row = await this.store.updateMetadata(id, patch);
    if (!row) notFound('Metadata definition');
    return this.getMetadata(id);
  }

  private async assertConfigCompatible(code: string, dataType: MetadataInput['dataType'], config: MetadataInput['config']) {
    const productTypes = await this.store.listProductTypes({ page: 1, pageSize: 100, includeInactive: true });
    for (const productType of productTypes.items) {
      const defaults = normalizeDefaultMetadata(productType.defaultMetadata);
      if (!defaults.fields.includes(code)) continue;
      const definitions = await this.store.getMetadataByCodes(defaults.fields);
      const changed = definitions.map((definition) => definition.code === code ? { ...definition, dataType, config } : definition);
      for (const product of await this.store.productsForType(productType.id)) {
        try {
          validateProductMetadata(product.metadata, defaults, changed);
        } catch {
          conflict('The metadata change would make an existing product invalid.', 'METADATA_IN_USE');
        }
      }
    }
  }

  async listCategories(query: ReturnType<typeof normalizePageQuery>) {
    const result = await this.store.listCategories(query);
    return { data: result.items.map((item) => this.serializeCategory(item)), total: result.total };
  }

  async getCategory(id: string) {
    const item = await this.store.getCategory(id);
    if (!item) notFound('Category');
    return this.serializeCategory(item);
  }

  async createCategory(input: CategoryInput) {
    const parentId = input.parentId ?? null;
    if (parentId) {
      const parent = await this.store.getCategory(parentId);
      if (!parent) notFound('Parent category');
      if (parent.status !== 'ACTIVE') conflict('A category cannot be created below an inactive parent.', 'INACTIVE_PARENT_CATEGORY');
    }
    const row = await this.store.createCategory({
      parentId,
      name: normalizeName(input.name, 'Category name'),
      slug: validateSlug(input.slug, 'Category slug'),
      description: normalizeDescription(input.description),
      sortOrder: input.sortOrder ?? 0,
      status: input.status ?? 'ACTIVE',
    });
    return this.serializeCategory(row);
  }

  async updateCategory(id: string, input: CategoryPatch) {
    const current = await this.store.getCategory(id);
    if (!current) notFound('Category');
    const patch: Parameters<CatalogStore['updateCategory']>[1] = {};
    if (input.name !== undefined) patch.name = normalizeName(input.name, 'Category name');
    if (input.slug !== undefined) patch.slug = validateSlug(input.slug, 'Category slug');
    if (input.description !== undefined) patch.description = normalizeDescription(input.description);
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
    if (input.status !== undefined) {
      if (input.status === 'INACTIVE' && current.status !== 'INACTIVE') {
        const [categories, productCount] = await Promise.all([
          this.store.allCategories(),
          this.store.countProductsByCategory(id),
        ]);
        if (categories.some((category) => category.parentId === id && category.status === 'ACTIVE')) {
          conflict('Move or deactivate child categories before hiding this category.', 'CATEGORY_HAS_ACTIVE_CHILDREN');
        }
        if (productCount > 0) {
          conflict('Reassign products before hiding this category.', 'CATEGORY_IN_USE');
        }
      }
      patch.status = input.status;
    }
    const requestedParentId = input.parentId;
    if (requestedParentId !== undefined) {
      await this.store.transaction(async (store) => {
        await store.lockCategoryTree();
        const categories = await store.allCategories();
        const byId = new Map(categories.map((category) => [category.id, category]));
        let parentId = requestedParentId;
        const visited = new Set<string>();
        while (parentId) {
          if (parentId === id) conflict('A category cannot be its own ancestor.', 'CATEGORY_CYCLE');
          if (visited.has(parentId)) conflict('The category hierarchy already contains a cycle.', 'CATEGORY_CYCLE');
          visited.add(parentId);
          const parent = byId.get(parentId);
          if (!parent) notFound('Parent category');
          parentId = parent.parentId;
        }
        if (requestedParentId) {
          const parent = byId.get(requestedParentId);
          if (!parent) notFound('Parent category');
          if (parent.status !== 'ACTIVE') conflict('A category cannot be moved below an inactive parent.', 'INACTIVE_PARENT_CATEGORY');
        }
        patch.parentId = requestedParentId;
        const updated = await store.updateCategory(id, patch);
        if (!updated) notFound('Category');
      });
      return this.getCategory(id);
    }
    const row = await this.store.updateCategory(id, patch);
    if (!row) notFound('Category');
    return this.serializeCategory(row);
  }

  private serializeCategory(item: Awaited<ReturnType<CatalogStore['getCategory']>> & {}) {
    return {
      id: item.id,
      parentId: item.parentId,
      name: item.name,
      slug: item.slug,
      description: item.description,
      sortOrder: item.sortOrder,
      status: item.status,
      createdAt: timestamp(item.createdAt),
      updatedAt: timestamp(item.updatedAt),
    };
  }
}
