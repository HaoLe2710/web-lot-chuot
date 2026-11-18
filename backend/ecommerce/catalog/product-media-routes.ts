import { Type, type Static, type TSchema } from '@sinclair/typebox';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { IdentityService } from '../../identity/identity-service.js';
import { DomainError } from '../../core/shared/domain-error.js';
import { IdSchema, ProblemSchema } from './contracts.js';
import type { ProductMediaService } from './product-media-service.js';

const ProductParamsSchema = Type.Object({ id: IdSchema }, { additionalProperties: false });
const UploadParamsSchema = Type.Object({ id: IdSchema, mediaId: IdSchema }, { additionalProperties: false });
const UploadIntentInputSchema = Type.Object({
  mimeType: Type.Union([Type.Literal('image/jpeg'), Type.Literal('image/png'), Type.Literal('image/webp')]),
  byteSize: Type.Integer({ minimum: 1, maximum: 10 * 1024 * 1024 }),
  variantId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
}, { additionalProperties: false });
const GalleryInputSchema = Type.Object({
  variantId: Type.Union([IdSchema, Type.Null()]),
  mediaIds: Type.Array(IdSchema, { maxItems: 100, uniqueItems: true }),
}, { additionalProperties: false });
const UploadIntentSchema = Type.Object({
  mediaId: IdSchema,
  uploadUrl: Type.String({ format: 'uri' }),
  cloudName: Type.String(),
  apiKey: Type.String(),
  timestamp: Type.Integer(),
  signature: Type.String(),
  assetFolder: Type.String(),
  publicId: Type.String(),
  allowedFormats: Type.String(),
  uploadType: Type.Union([Type.Literal('upload'), Type.Literal('authenticated')]),
  overwrite: Type.Literal(false),
  expiresAt: Type.String({ format: 'date-time' }),
}, { additionalProperties: false });
const MediaItemSchema = Type.Object({
  id: IdSchema,
  variantId: Type.Union([IdSchema, Type.Null()]),
  mimeType: Type.String(),
  byteSize: Type.Integer({ minimum: 0 }),
  widthPx: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  heightPx: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  sortOrder: Type.Integer(),
  isPrimary: Type.Boolean(),
  status: Type.Union([Type.Literal('UPLOADING'), Type.Literal('READY'), Type.Literal('FAILED'), Type.Literal('DELETED')]),
  url: Type.Optional(Type.String({ format: 'uri' })),
  thumbnailUrl: Type.Optional(Type.String({ format: 'uri' })),
}, { additionalProperties: false });
const MediaItemsSchema = Type.Array(MediaItemSchema);
const Envelope = <T extends TSchema>(data: T) => Type.Object({ data }, { additionalProperties: false });
const Errors = {
  400: ProblemSchema,
  401: ProblemSchema,
  403: ProblemSchema,
  404: ProblemSchema,
  409: ProblemSchema,
  410: ProblemSchema,
  413: ProblemSchema,
  422: ProblemSchema,
  429: ProblemSchema,
  500: ProblemSchema,
  502: ProblemSchema,
  503: ProblemSchema,
};

function bearer(value: string | undefined): string | undefined {
  return value?.startsWith('Bearer ') ? value.slice(7).trim() : undefined;
}

function requirePermission(identity: IdentityService, code: string, adminWritesEnabled: boolean): preHandlerHookHandler {
  return async (request) => {
    await identity.requirePermission(bearer(request.headers.authorization), code);
    if (code !== 'catalog:read' && !adminWritesEnabled) {
      throw new DomainError(503, 'ADMIN_WRITES_DISABLED', 'Service Unavailable', 'Admin catalog writes are disabled until the database runtime role is least-privileged.');
    }
  };
}

async function principalUserId(identity: IdentityService, authorization: string | undefined): Promise<string> {
  const principal = await identity.authenticate(bearer(authorization));
  return principal.user.id;
}

export function registerProductMediaRoutes(
  app: FastifyInstance,
  service: ProductMediaService,
  identity: IdentityService,
  adminWritesEnabled = true,
): void {
  const read = requirePermission(identity, 'catalog:read', adminWritesEnabled);
  const update = requirePermission(identity, 'catalog:update', adminWritesEnabled);

  app.get<{ Params: Static<typeof ProductParamsSchema> }>('/api/v1/admin/catalog/products/:id/media', {
    preHandler: read,
    schema: {
      operationId: 'adminListProductMedia',
      tags: ['Product Media'],
      summary: 'List product and variant gallery images',
      params: ProductParamsSchema,
      security: [{ bearerAuth: [] }],
      response: { 200: Envelope(MediaItemsSchema), ...Errors },
    },
  }, async (request, reply) => reply
    .header('Cache-Control', 'private, no-store')
    .send({ data: await service.list(request.params.id) }));

  app.post<{
    Params: Static<typeof ProductParamsSchema>;
    Body: Static<typeof UploadIntentInputSchema>;
  }>('/api/v1/admin/catalog/products/:id/media/upload-intents', {
    preHandler: update,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: {
      operationId: 'adminCreateProductMediaUploadIntent',
      tags: ['Product Media'],
      summary: 'Create a short-lived signed image upload intent',
      params: ProductParamsSchema,
      body: UploadIntentInputSchema,
      security: [{ bearerAuth: [] }],
      response: { 201: Envelope(UploadIntentSchema), ...Errors },
    },
  }, async (request, reply) => {
    const ownerUserId = await principalUserId(identity, request.headers.authorization);
    const intent = await service.createUploadIntent({
      productId: request.params.id,
      variantId: request.body.variantId ?? null,
      ownerUserId,
      mimeType: request.body.mimeType,
      byteSize: request.body.byteSize,
    });
    return reply
      .header('Cache-Control', 'private, no-store')
      .code(201)
      .send({ data: intent });
  });

  app.post<{ Params: Static<typeof UploadParamsSchema> }>('/api/v1/admin/catalog/products/:id/media/upload-intents/:mediaId/complete', {
    preHandler: update,
    schema: {
      operationId: 'adminCompleteProductMediaUpload',
      tags: ['Product Media'],
      summary: 'Verify and finalize a direct product image upload',
      params: UploadParamsSchema,
      security: [{ bearerAuth: [] }],
      response: { 200: Envelope(MediaItemSchema), ...Errors },
    },
  }, async (request, reply) => {
    const ownerUserId = await principalUserId(identity, request.headers.authorization);
    const data = await service.completeUpload({ productId: request.params.id, mediaId: request.params.mediaId, ownerUserId });
    return reply.header('Cache-Control', 'private, no-store').send({ data });
  });

  app.post<{ Params: Static<typeof UploadParamsSchema> }>('/api/v1/admin/catalog/products/:id/media/upload-intents/:mediaId/cancel', {
    preHandler: update,
    schema: {
      operationId: 'adminCancelProductMediaUpload',
      tags: ['Product Media'],
      summary: 'Cancel an uncompleted product image upload',
      params: UploadParamsSchema,
      security: [{ bearerAuth: [] }],
      response: { 204: Type.Null(), ...Errors },
    },
  }, async (request, reply) => {
    const ownerUserId = await principalUserId(identity, request.headers.authorization);
    await service.cancelUpload({ productId: request.params.id, mediaId: request.params.mediaId, ownerUserId });
    return reply.code(204).send();
  });

  app.put<{
    Params: Static<typeof ProductParamsSchema>;
    Body: Static<typeof GalleryInputSchema>;
  }>('/api/v1/admin/catalog/products/:id/media/gallery', {
    preHandler: update,
    schema: {
      operationId: 'adminReplaceProductMediaGallery',
      tags: ['Product Media'],
      summary: 'Set image order and primary image for a product or variant gallery',
      params: ProductParamsSchema,
      body: GalleryInputSchema,
      security: [{ bearerAuth: [] }],
      response: { 200: Envelope(MediaItemsSchema), ...Errors },
    },
  }, async (request, reply) => reply
    .header('Cache-Control', 'private, no-store')
    .send({ data: await service.replaceGallery({
      productId: request.params.id,
      variantId: request.body.variantId,
      mediaIds: request.body.mediaIds,
    }) }));
}
