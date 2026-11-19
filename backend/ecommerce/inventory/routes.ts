import { Type, type Static, type TSchema } from '@sinclair/typebox';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { IdentityService } from '../../identity/identity-service.js';
import { DomainError } from '../../core/shared/domain-error.js';
import {
  InventoryAdjustmentSchema,
  InventoryDetailEnvelopeSchema,
  InventoryIdempotencyHeadersSchema,
  InventoryItemInputSchema,
  InventoryItemPatchSchema,
  InventoryItemQuerySchema,
  InventoryItemSchema,
  InventoryIdentityCheckSchema,
  InventoryIdentityCheckResultSchema,
  InventoryMutationResultSchema,
  InventoryMovementPageEnvelopeSchema,
  InventoryPageEnvelope,
  InventoryProblemSchema,
  InventoryReceiptSchema,
} from './contracts.js';
import type { InventoryService } from './inventory-service.js';

const PageQuery = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
}, { additionalProperties: false });
const IdParams = Type.Object({ id: Type.String({ minLength: 3, maxLength: 32 }) }, { additionalProperties: false });
const AllErrors = {
  400: InventoryProblemSchema,
  401: InventoryProblemSchema,
  403: InventoryProblemSchema,
  404: InventoryProblemSchema,
  409: InventoryProblemSchema,
  422: InventoryProblemSchema,
  429: InventoryProblemSchema,
  500: InventoryProblemSchema,
  503: InventoryProblemSchema,
};
const Envelope = <T extends TSchema>(schema: T) => Type.Object({ data: schema }, { additionalProperties: false });

function bearer(value: string | undefined): string | undefined {
  return value?.startsWith('Bearer ') ? value.slice(7).trim() : undefined;
}

export interface InventoryRouteServices {
  inventory: InventoryService;
}

export function registerInventoryRoutes(
  app: FastifyInstance,
  services: InventoryRouteServices,
  identity: IdentityService,
  adminWritesEnabled = true,
): void {
  const actorIds = new WeakMap<FastifyRequest, string>();
  const permission = (code: string, write = false): preHandlerHookHandler => async (request) => {
    const principal = await identity.requirePermission(bearer(request.headers.authorization), code);
    if (write && !adminWritesEnabled) {
      throw new DomainError(503, 'ADMIN_WRITES_DISABLED', 'Service Unavailable', 'Inventory writes are disabled until the database runtime role is least-privileged.');
    }
    actorIds.set(request, principal.user.id);
  };
  const read = permission('inventory:read');
  const create = permission('inventory:create', true);
  const update = permission('inventory:update', true);
  const adjust = permission('inventory:adjust', true);
  const actorId = (request: FastifyRequest) => {
    const id = actorIds.get(request);
    if (!id) throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Valid administrator authentication is required.');
    return id;
  };

  app.get<{ Querystring: Static<typeof InventoryItemQuerySchema> }>('/api/v1/admin/inventory/items', {
    preHandler: read,
    schema: {
      operationId: 'adminListInventoryItems', tags: ['Admin Inventory'], summary: 'Search and paginate inventory items',
      querystring: InventoryItemQuerySchema, security: [{ bearerAuth: [] }],
      response: { 200: InventoryPageEnvelope(InventoryItemSchema), ...AllErrors },
    },
  }, async (request) => {
    const result = await services.inventory.list(request.query);
    return { data: result.data, meta: result.meta };
  });

  app.post<{ Body: Static<typeof InventoryIdentityCheckSchema> }>('/api/v1/admin/inventory/identity-check', {
    preHandler: read,
    schema: {
      operationId: 'adminCheckInventoryIdentity', tags: ['Admin Inventory'], summary: 'Check exact and similar physical blank identities',
      body: InventoryIdentityCheckSchema, security: [{ bearerAuth: [] }],
      response: { 200: Envelope(InventoryIdentityCheckResultSchema), ...AllErrors },
    },
  }, async (request) => ({ data: await services.inventory.checkIdentity(request.body) }));

  app.post<{ Body: Static<typeof InventoryItemInputSchema> }>('/api/v1/admin/inventory/items', {
    preHandler: create,
    schema: {
      operationId: 'adminCreateInventoryItem', tags: ['Admin Inventory'], summary: 'Create a zero-stock inventory item',
      body: InventoryItemInputSchema, security: [{ bearerAuth: [] }],
      response: { 201: Envelope(InventoryItemSchema), ...AllErrors },
    },
  }, async (request, reply) => reply.code(201).send({ data: await services.inventory.create(request.body) }));

  app.get<{ Params: Static<typeof IdParams> }>('/api/v1/admin/inventory/items/:id', {
    preHandler: read,
    schema: {
      operationId: 'adminGetInventoryItem', tags: ['Admin Inventory'], summary: 'Get an inventory item and linked variants',
      params: IdParams, security: [{ bearerAuth: [] }], response: { 200: InventoryDetailEnvelopeSchema, ...AllErrors },
    },
  }, async (request) => ({ data: await services.inventory.detail(request.params.id) }));

  app.patch<{ Params: Static<typeof IdParams>; Body: Static<typeof InventoryItemPatchSchema> }>('/api/v1/admin/inventory/items/:id', {
    preHandler: update,
    schema: {
      operationId: 'adminUpdateInventoryItem', tags: ['Admin Inventory'], summary: 'Update inventory item details or status',
      params: IdParams, body: InventoryItemPatchSchema, security: [{ bearerAuth: [] }],
      response: { 200: Envelope(InventoryItemSchema), ...AllErrors },
    },
  }, async (request) => ({ data: await services.inventory.update(request.params.id, request.body) }));

  app.get<{ Params: Static<typeof IdParams>; Querystring: Static<typeof PageQuery> }>('/api/v1/admin/inventory/items/:id/movements', {
    preHandler: read,
    schema: {
      operationId: 'adminListInventoryMovements', tags: ['Admin Inventory'], summary: 'Read append-only stock movement history',
      params: IdParams, querystring: PageQuery, security: [{ bearerAuth: [] }],
      response: { 200: InventoryMovementPageEnvelopeSchema, ...AllErrors },
    },
  }, async (request) => {
    const result = await services.inventory.movements(request.params.id, request.query.page ?? 1, request.query.pageSize ?? 25);
    return { data: result.data, meta: result.meta };
  });

  app.post<{
    Params: Static<typeof IdParams>;
    Body: Static<typeof InventoryReceiptSchema>;
    Headers: Static<typeof InventoryIdempotencyHeadersSchema>;
  }>('/api/v1/admin/inventory/items/:id/receipts', {
    preHandler: create,
    schema: {
      operationId: 'adminReceiveInventory', tags: ['Admin Inventory'], summary: 'Receive inventory with an idempotency key',
      params: IdParams, body: InventoryReceiptSchema, headers: InventoryIdempotencyHeadersSchema,
      security: [{ bearerAuth: [] }], response: { 201: InventoryMutationResultSchema, ...AllErrors },
    },
  }, async (request, reply) => reply.code(201).send({ data: await services.inventory.receive(
    request.params.id,
    request.body.quantity,
    request.headers['idempotency-key'],
    actorId(request),
    request.body.note,
  ) }));

  app.post<{
    Params: Static<typeof IdParams>;
    Body: Static<typeof InventoryAdjustmentSchema>;
    Headers: Static<typeof InventoryIdempotencyHeadersSchema>;
  }>('/api/v1/admin/inventory/items/:id/adjustments', {
    preHandler: adjust,
    schema: {
      operationId: 'adminAdjustInventory', tags: ['Admin Inventory'], summary: 'Adjust inventory with a required reason and idempotency key',
      params: IdParams, body: InventoryAdjustmentSchema, headers: InventoryIdempotencyHeadersSchema,
      security: [{ bearerAuth: [] }], response: { 201: InventoryMutationResultSchema, ...AllErrors },
    },
  }, async (request, reply) => reply.code(201).send({ data: await services.inventory.adjust(
    request.params.id,
    request.body.quantityDelta,
    request.body.reason,
    request.headers['idempotency-key'],
    actorId(request),
  ) }));
}
