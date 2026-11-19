import { Type, type Static, type TSchema } from '@sinclair/typebox';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { IdentityService } from '../../identity/identity-service.js';
import { DomainError } from '../../core/shared/domain-error.js';
import { ProblemSchema } from './contracts.js';
import {
  AdminProductDetailSchema,
  AdminProductListItemSchema,
  CategoryAssignmentsSchema,
  CategoryInputSchema,
  CategoryPatchSchema,
  CategorySchema,
  MetadataDefinitionSchema,
  MetadataInputSchema,
  MetadataPatchSchema,
  PageQuerySchema,
  ProductInputSchema,
  ProductPatchSchema,
  ProductAggregateSaveSchema,
  ProductTypeInputSchema,
  ProductTypePatchSchema,
  ProductTypeSchema,
  PublicProductMediaSchema,
  PublicProductSchema,
  VariantInputSchema,
  VariantPatchSchema,
  VariantSchema,
} from './contracts.js';
import { normalizePageQuery, pageMeta } from './taxonomy-service.js';
import type { TaxonomyService } from './taxonomy-service.js';
import type { ProductCatalogService } from './product-service.js';
import type { ProductPageQuery } from '../../core/repositories/catalog-store.js';

const PaginationMetaSchema = Type.Object({
  page: Type.Integer({ minimum: 1 }), pageSize: Type.Integer({ minimum: 1 }), total: Type.Integer({ minimum: 0 }), totalPages: Type.Integer({ minimum: 0 }),
}, { additionalProperties: false });
const PageEnvelope = (item: TSchema) => Type.Object({
  data: item,
  meta: PaginationMetaSchema,
}, { additionalProperties: false });
const Envelope = (item: TSchema) => Type.Object({ data: item }, { additionalProperties: false });
const IdParamsSchema = Type.Object({ id: Type.String({ minLength: 3, maxLength: 32 }) }, { additionalProperties: false });
const ProductVariantParamsSchema = Type.Object({
  id: Type.String({ minLength: 3, maxLength: 32 }), variantId: Type.String({ minLength: 3, maxLength: 32 }),
}, { additionalProperties: false });
const PublicProductQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  search: Type.Optional(Type.String({ maxLength: 120 })),
  categoryId: Type.Optional(Type.String({ minLength: 3, maxLength: 32 })),
  productTypeId: Type.Optional(Type.String({ minLength: 3, maxLength: 32 })),
  sort: Type.Optional(Type.Union([
    Type.Literal('name'), Type.Literal('-name'), Type.Literal('createdAt'), Type.Literal('-createdAt'), Type.Literal('price'), Type.Literal('-price'),
  ])),
}, { additionalProperties: false });
const AdminProductQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  search: Type.Optional(Type.String({ maxLength: 120 })),
  status: Type.Optional(Type.Union([Type.Literal('DRAFT'), Type.Literal('ACTIVE'), Type.Literal('ARCHIVED')])),
  productTypeId: Type.Optional(Type.String({ minLength: 3, maxLength: 32 })),
  categoryId: Type.Optional(Type.String({ minLength: 3, maxLength: 32 })),
  sort: Type.Optional(Type.Union([
    Type.Literal('name'), Type.Literal('-name'), Type.Literal('createdAt'), Type.Literal('-createdAt'), Type.Literal('updatedAt'), Type.Literal('-updatedAt'), Type.Literal('price'), Type.Literal('-price'),
  ])),
}, { additionalProperties: false });
const PublishChecklistSchema = Type.Object({ publishable: Type.Boolean(), violations: Type.Array(Type.String()) }, { additionalProperties: false });
const ProductListPublicSchema = Type.Object({
  id: Type.String(), name: Type.String(), slug: Type.String(), description: Type.Union([Type.String(), Type.Null()]),
  productType: Type.Object({ id: Type.String(), code: Type.String(), name: Type.String() }, { additionalProperties: false }),
  categories: Type.Array(Type.Object({ id: Type.String(), name: Type.String(), slug: Type.String() }, { additionalProperties: false })),
  minPrice: Type.Union([Type.String(), Type.Null()]), maxPrice: Type.Union([Type.String(), Type.Null()]),
  media: Type.Array(PublicProductMediaSchema, { maxItems: 1 }),
}, { additionalProperties: false });
const AllErrors = {
  400: ProblemSchema, 401: ProblemSchema, 403: ProblemSchema, 404: ProblemSchema, 409: ProblemSchema, 422: ProblemSchema, 429: ProblemSchema, 500: ProblemSchema,
};

function bearer(value: string | undefined): string | undefined {
  return value?.startsWith('Bearer ') ? value.slice(7).trim() : undefined;
}

function pageParams(query: { page?: number; pageSize?: number; search?: string; includeInactive?: boolean }) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 25;
  return { page, pageSize, meta: (total: number) => pageMeta(page, pageSize, total) };
}

function permission(identity: IdentityService, code: string, adminWritesEnabled: boolean): preHandlerHookHandler {
  return async (request) => {
    await identity.requirePermission(bearer(request.headers.authorization), code);
    if (code !== 'catalog:read' && !adminWritesEnabled) {
      throw new DomainError(503, 'ADMIN_WRITES_DISABLED', 'Service Unavailable', 'Admin catalog writes are disabled until the database runtime role is least-privileged.');
    }
  };
}

export interface CatalogRouteServices {
  taxonomy: TaxonomyService;
  products: ProductCatalogService;
}

export function registerCatalogRoutes(app: FastifyInstance, services: CatalogRouteServices, identity: IdentityService, adminWritesEnabled = true): void {
  const read = permission(identity, 'catalog:read', adminWritesEnabled);
  const create = permission(identity, 'catalog:create', adminWritesEnabled);
  const update = permission(identity, 'catalog:update', adminWritesEnabled);
  const publish = permission(identity, 'catalog:publish', adminWritesEnabled);
  const archive = permission(identity, 'catalog:archive', adminWritesEnabled);
  const metadataManage = permission(identity, 'catalog:metadata:manage', adminWritesEnabled);

  app.get<{ Querystring: Static<typeof PageQuerySchema> }>('/api/v1/admin/catalog/product-types', {
    preHandler: read,
    schema: { operationId: 'adminListProductTypes', tags: ['Admin Catalog'], summary: 'List product types', querystring: PageQuerySchema, security: [{ bearerAuth: [] }], response: { 200: PageEnvelope(Type.Array(ProductTypeSchema)), ...AllErrors } },
  }, async (request) => {
    const pagination = pageParams(request.query);
    const result = await services.taxonomy.listProductTypes(normalizePageQuery(request.query));
    return { data: result.data, meta: pagination.meta(result.total) };
  });

  app.post<{ Body: Static<typeof ProductTypeInputSchema> }>('/api/v1/admin/catalog/product-types', {
    preHandler: create,
    schema: { operationId: 'adminCreateProductType', tags: ['Admin Catalog'], summary: 'Create a product type', body: ProductTypeInputSchema, security: [{ bearerAuth: [] }], response: { 201: Envelope(ProductTypeSchema), ...AllErrors } },
  }, async (request, reply) => reply.code(201).send({ data: await services.taxonomy.createProductType(request.body) }));

  app.get<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/product-types/:id', {
    preHandler: read,
    schema: { operationId: 'adminGetProductType', tags: ['Admin Catalog'], summary: 'Get a product type', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(ProductTypeSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.taxonomy.getProductType(request.params.id) }));

  app.patch<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof ProductTypePatchSchema> }>('/api/v1/admin/catalog/product-types/:id', {
    preHandler: update,
    schema: { operationId: 'adminUpdateProductType', tags: ['Admin Catalog'], summary: 'Update a product type', params: IdParamsSchema, body: ProductTypePatchSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(ProductTypeSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.taxonomy.updateProductType(request.params.id, request.body) }));

  app.get<{ Querystring: Static<typeof PageQuerySchema> }>('/api/v1/admin/catalog/metadata', {
    preHandler: read,
    schema: { operationId: 'adminListProductMetadata', tags: ['Admin Catalog'], summary: 'List metadata definitions and usage', querystring: PageQuerySchema, security: [{ bearerAuth: [] }], response: { 200: PageEnvelope(Type.Array(MetadataDefinitionSchema)), ...AllErrors } },
  }, async (request) => {
    const pagination = pageParams(request.query);
    const result = await services.taxonomy.listMetadata(normalizePageQuery(request.query));
    return { data: result.data, meta: pagination.meta(result.total) };
  });

  app.post<{ Body: Static<typeof MetadataInputSchema> }>('/api/v1/admin/catalog/metadata', {
    preHandler: metadataManage,
    schema: { operationId: 'adminCreateProductMetadata', tags: ['Admin Catalog'], summary: 'Create a metadata definition', body: MetadataInputSchema, security: [{ bearerAuth: [] }], response: { 201: Envelope(MetadataDefinitionSchema), ...AllErrors } },
  }, async (request, reply) => reply.code(201).send({ data: await services.taxonomy.createMetadata(request.body) }));

  app.get<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/metadata/:id', {
    preHandler: read,
    schema: { operationId: 'adminGetProductMetadata', tags: ['Admin Catalog'], summary: 'Get a metadata definition', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(MetadataDefinitionSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.taxonomy.getMetadata(request.params.id) }));

  app.patch<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof MetadataPatchSchema> }>('/api/v1/admin/catalog/metadata/:id', {
    preHandler: metadataManage,
    schema: { operationId: 'adminUpdateProductMetadata', tags: ['Admin Catalog'], summary: 'Update a metadata definition', params: IdParamsSchema, body: MetadataPatchSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(MetadataDefinitionSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.taxonomy.updateMetadata(request.params.id, request.body) }));

  app.get<{ Querystring: Static<typeof PageQuerySchema> }>('/api/v1/admin/catalog/categories', {
    preHandler: read,
    schema: { operationId: 'adminListCategories', tags: ['Admin Catalog'], summary: 'List categories for the admin tree', querystring: PageQuerySchema, security: [{ bearerAuth: [] }], response: { 200: PageEnvelope(Type.Array(CategorySchema)), ...AllErrors } },
  }, async (request) => {
    const pagination = pageParams(request.query);
    const result = await services.taxonomy.listCategories({ ...normalizePageQuery(request.query), includeInactive: true });
    return { data: result.data, meta: pagination.meta(result.total) };
  });

  app.post<{ Body: Static<typeof CategoryInputSchema> }>('/api/v1/admin/catalog/categories', {
    preHandler: create,
    schema: { operationId: 'adminCreateCategory', tags: ['Admin Catalog'], summary: 'Create a category', body: CategoryInputSchema, security: [{ bearerAuth: [] }], response: { 201: Envelope(CategorySchema), ...AllErrors } },
  }, async (request, reply) => reply.code(201).send({ data: await services.taxonomy.createCategory(request.body) }));

  app.get<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/categories/:id', {
    preHandler: read,
    schema: { operationId: 'adminGetCategory', tags: ['Admin Catalog'], summary: 'Get a category', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(CategorySchema), ...AllErrors } },
  }, async (request) => ({ data: await services.taxonomy.getCategory(request.params.id) }));

  app.patch<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof CategoryPatchSchema> }>('/api/v1/admin/catalog/categories/:id', {
    preHandler: update,
    schema: { operationId: 'adminUpdateCategory', tags: ['Admin Catalog'], summary: 'Update a category and its position in the tree', params: IdParamsSchema, body: CategoryPatchSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(CategorySchema), ...AllErrors } },
  }, async (request) => ({ data: await services.taxonomy.updateCategory(request.params.id, request.body) }));

  app.get<{ Querystring: Static<typeof AdminProductQuerySchema> }>('/api/v1/admin/catalog/products', {
    preHandler: read,
    schema: { operationId: 'adminListProducts', tags: ['Admin Catalog'], summary: 'Search, filter and sort products', querystring: AdminProductQuerySchema, security: [{ bearerAuth: [] }], response: { 200: PageEnvelope(Type.Array(AdminProductListItemSchema)), ...AllErrors } },
  }, async (request) => {
    const pagination = pageParams(request.query);
    const result = await services.products.listAdmin(request.query as ProductPageQuery);
    return { data: result.data, meta: pagination.meta(result.total) };
  });

  app.post<{ Body: Static<typeof ProductInputSchema> }>('/api/v1/admin/catalog/products', {
    preHandler: create,
    schema: { operationId: 'adminCreateProduct', tags: ['Admin Catalog'], summary: 'Create a draft product with optional variants and categories', body: ProductInputSchema, security: [{ bearerAuth: [] }], response: { 201: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request, reply) => reply.code(201).send({ data: await services.products.create(request.body) }));

  app.get<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/products/:id', {
    preHandler: read,
    schema: { operationId: 'adminGetProduct', tags: ['Admin Catalog'], summary: 'Get a product and its variants', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.getAdmin(request.params.id) }));

  app.patch<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof ProductPatchSchema> }>('/api/v1/admin/catalog/products/:id', {
    preHandler: update,
    schema: { operationId: 'adminUpdateProduct', tags: ['Admin Catalog'], summary: 'Update a product', params: IdParamsSchema, body: ProductPatchSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.update(request.params.id, request.body) }));

  app.put<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof ProductAggregateSaveSchema> }>('/api/v1/admin/catalog/products/:id/aggregate', {
    preHandler: update,
    schema: { operationId: 'adminSaveProductAggregate', tags: ['Admin Catalog'], summary: 'Save product details, categories, and variants atomically', params: IdParamsSchema, body: ProductAggregateSaveSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.saveAggregate(request.params.id, request.body) }));

  app.put<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof CategoryAssignmentsSchema> }>('/api/v1/admin/catalog/products/:id/categories', {
    preHandler: update,
    schema: { operationId: 'adminAssignProductCategories', tags: ['Admin Catalog'], summary: 'Replace product category assignments', params: IdParamsSchema, body: CategoryAssignmentsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.assignCategories(request.params.id, request.body.assignments) }));

  app.get<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/products/:id/variants', {
    preHandler: read,
    schema: { operationId: 'adminListProductVariants', tags: ['Admin Catalog'], summary: 'List variants for a product', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(Type.Array(VariantSchema)), ...AllErrors } },
  }, async (request) => ({ data: await services.products.listVariants(request.params.id) }));

  app.post<{ Params: Static<typeof IdParamsSchema>; Body: Static<typeof VariantInputSchema> }>('/api/v1/admin/catalog/products/:id/variants', {
    preHandler: update,
    schema: { operationId: 'adminCreateProductVariant', tags: ['Admin Catalog'], summary: 'Create a variant; its variant key is generated by the API', params: IdParamsSchema, body: VariantInputSchema, security: [{ bearerAuth: [] }], response: { 201: Envelope(VariantSchema), ...AllErrors } },
  }, async (request, reply) => reply.code(201).send({ data: await services.products.createVariant(request.params.id, request.body) }));

  app.patch<{ Params: Static<typeof ProductVariantParamsSchema>; Body: Static<typeof VariantPatchSchema> }>('/api/v1/admin/catalog/products/:id/variants/:variantId', {
    preHandler: update,
    schema: { operationId: 'adminUpdateProductVariant', tags: ['Admin Catalog'], summary: 'Update a variant', params: ProductVariantParamsSchema, body: VariantPatchSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(VariantSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.updateVariant(request.params.id, request.params.variantId, request.body) }));

  app.post<{ Params: Static<typeof ProductVariantParamsSchema> }>('/api/v1/admin/catalog/products/:id/variants/:variantId/set-default', {
    preHandler: update,
    schema: { operationId: 'adminSetDefaultProductVariant', tags: ['Admin Catalog'], summary: 'Set the active default variant', params: ProductVariantParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(VariantSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.setDefaultVariant(request.params.id, request.params.variantId) }));

  app.get<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/products/:id/publish-checklist', {
    preHandler: read,
    schema: { operationId: 'adminGetProductPublishChecklist', tags: ['Admin Catalog'], summary: 'Check whether the product can be published', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(PublishChecklistSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.publishChecklist(request.params.id) }));

  app.post<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/products/:id/publish', {
    preHandler: publish,
    schema: { operationId: 'adminPublishProduct', tags: ['Admin Catalog'], summary: 'Publish a product after backend validation', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.publish(request.params.id) }));

  app.post<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/products/:id/unpublish', {
    preHandler: publish,
    schema: { operationId: 'adminUnpublishProduct', tags: ['Admin Catalog'], summary: 'Return an active product to draft', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.unpublish(request.params.id) }));

  app.post<{ Params: Static<typeof IdParamsSchema> }>('/api/v1/admin/catalog/products/:id/archive', {
    preHandler: archive,
    schema: { operationId: 'adminArchiveProduct', tags: ['Admin Catalog'], summary: 'Archive a product without deleting its history', params: IdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: Envelope(AdminProductDetailSchema), ...AllErrors } },
  }, async (request) => ({ data: await services.products.archive(request.params.id) }));

  app.get<{ Querystring: Static<typeof PublicProductQuerySchema> }>('/api/v1/products', {
    schema: { operationId: 'publicListProducts', tags: ['Catalog'], summary: 'List active products; category filters match the exact category only', querystring: PublicProductQuerySchema, response: { 200: PageEnvelope(Type.Array(ProductListPublicSchema)), 400: ProblemSchema, 500: ProblemSchema } },
  }, async (request) => {
    const query = request.query;
    const pagination = pageParams(query);
    const result = await services.products.listPublic({
      page: pagination.page,
      pageSize: pagination.pageSize,
      ...(query.search ? { search: query.search } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.productTypeId ? { productTypeId: query.productTypeId } : {}),
      ...(query.sort ? { sort: query.sort as ProductPageQuery['sort'] } : {}),
    });
    return { data: result.data, meta: pagination.meta(result.total) };
  });

  app.get<{ Params: { slug: string } }>('/api/v1/products/:slug', {
    schema: { operationId: 'publicGetProductBySlug', tags: ['Catalog'], summary: 'Get an active product by SEO slug', params: Type.Object({ slug: Type.String({ minLength: 1, maxLength: 240 }) }, { additionalProperties: false }), response: { 200: Envelope(PublicProductSchema), 400: ProblemSchema, 404: ProblemSchema, 500: ProblemSchema } },
  }, async (request) => ({ data: await services.products.getPublicBySlug(request.params.slug) }));

  app.get<{ Querystring: Static<typeof PageQuerySchema> }>('/api/v1/categories', {
    schema: { operationId: 'publicListCategories', tags: ['Catalog'], summary: 'List active categories as parent-linked rows', querystring: PageQuerySchema, response: { 200: PageEnvelope(Type.Array(CategorySchema)), 400: ProblemSchema, 500: ProblemSchema } },
  }, async (request) => {
    const pagination = pageParams(request.query);
    const result = await services.taxonomy.listCategories({ ...normalizePageQuery(request.query), includeInactive: false });
    return { data: result.data, meta: pagination.meta(result.total) };
  });

  app.get<{ Querystring: Static<typeof PageQuerySchema> }>('/api/v1/product-types', {
    schema: { operationId: 'publicListProductTypes', tags: ['Catalog'], summary: 'List active product types', querystring: PageQuerySchema, response: { 200: PageEnvelope(Type.Array(ProductTypeSchema)), 400: ProblemSchema, 500: ProblemSchema } },
  }, async (request) => {
    const pagination = pageParams(request.query);
    const result = await services.taxonomy.listProductTypes({ ...normalizePageQuery(request.query), includeInactive: false });
    return { data: result.data, meta: pagination.meta(result.total) };
  });
}
