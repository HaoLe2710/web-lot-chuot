import { Type, type Static } from '@sinclair/typebox';
import { JsonValueSchema } from '../../core/database/schema/shared.js';
import { IdSchema, TimestampSchema, ProblemSchema } from '../catalog/contracts.js';

const InventoryCodeSchema = Type.String({ minLength: 2, maxLength: 120, pattern: '^[A-Z0-9]+(?:-[A-Z0-9]+)*$' });
const InventoryNameSchema = Type.String({ minLength: 1, maxLength: 240 });
const ItemTypeSchema = Type.String({ minLength: 1, maxLength: 80 });
const specificationsSchema = () => Type.Record(Type.String({ minLength: 1, maxLength: 80 }), JsonValueSchema, { maxProperties: 50 });
const legacySpecificationsSchema = () => Type.Record(Type.String({ minLength: 1, maxLength: 80 }), Type.Unknown(), { maxProperties: 50 });
const ItemStatusSchema = Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]);

export const InventoryItemSchema = Type.Object({
  id: IdSchema,
  code: InventoryCodeSchema,
  name: InventoryNameSchema,
  itemType: ItemTypeSchema,
  productTypeId: Type.Union([Type.String({ minLength: 3, maxLength: 32 }), Type.Null()]),
  productType: Type.Union([Type.Object({ id: Type.String({ minLength: 3, maxLength: 32 }), code: Type.String(), name: Type.String() }, { additionalProperties: false }), Type.Null()]),
  specifications: specificationsSchema(),
  legacySpecifications: Type.Union([legacySpecificationsSchema(), Type.Null()]),
  configurationStatus: Type.Union([Type.Literal('READY'), Type.Literal('LEGACY'), Type.Literal('NEEDS_REVIEW')]),
  configurationIssues: Type.Array(Type.String()),
  onHandQty: Type.Integer({ minimum: 0 }),
  reservedQty: Type.Integer({ minimum: 0 }),
  availableQty: Type.Integer({ minimum: 0 }),
  unit: Type.Literal('piece'),
  status: ItemStatusSchema,
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
}, { additionalProperties: false });

export const InventoryItemInputSchema = Type.Object({
  code: InventoryCodeSchema,
  name: InventoryNameSchema,
  productTypeId: Type.Optional(IdSchema),
  /** Deprecated compatibility input. It must identify an existing Product Type code. */
  itemType: Type.Optional(ItemTypeSchema),
  specifications: Type.Optional(specificationsSchema()),
  unit: Type.Optional(Type.Literal('piece')),
}, { additionalProperties: false });

export const InventoryItemPatchSchema = Type.Object({
  code: Type.Optional(InventoryCodeSchema),
  name: Type.Optional(InventoryNameSchema),
  productTypeId: Type.Optional(IdSchema),
  /** Deprecated compatibility input. */
  itemType: Type.Optional(ItemTypeSchema),
  specifications: Type.Optional(specificationsSchema()),
  legacyFieldMappings: Type.Optional(Type.Record(Type.String({ minLength: 1, maxLength: 80 }), Type.String({ minLength: 1, maxLength: 64 }))),
  unit: Type.Optional(Type.Literal('piece')),
  status: Type.Optional(ItemStatusSchema),
}, { additionalProperties: false, minProperties: 1 });

export const InventoryItemQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  search: Type.Optional(Type.String({ maxLength: 120 })),
  itemType: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  productTypeId: Type.Optional(IdSchema),
  specificationCode: Type.Optional(Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$' })),
  specificationValue: Type.Optional(Type.String({ maxLength: 120 })),
  status: Type.Optional(ItemStatusSchema),
  sort: Type.Optional(Type.Union([
    Type.Literal('code'), Type.Literal('-code'), Type.Literal('name'), Type.Literal('-name'),
    Type.Literal('available'), Type.Literal('-available'), Type.Literal('onHand'), Type.Literal('-onHand'),
    Type.Literal('createdAt'), Type.Literal('-createdAt'), Type.Literal('updatedAt'), Type.Literal('-updatedAt'),
  ])),
}, { additionalProperties: false });

export const InventoryVariantLinkSchema = Type.Object({
  id: IdSchema,
  sku: Type.String(),
  productId: IdSchema,
  productName: Type.String(),
  productSlug: Type.String(),
  status: Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]),
}, { additionalProperties: false });

export const InventoryDetailSchema = Type.Object({
  item: InventoryItemSchema,
  variants: Type.Array(InventoryVariantLinkSchema),
}, { additionalProperties: false });

export const InventoryIdentityCheckSchema = Type.Object({
  productTypeId: IdSchema,
  specifications: specificationsSchema(),
  excludeItemId: Type.Optional(IdSchema),
}, { additionalProperties: false });

const identityItem = () => Type.Object({
  id: Type.String({ minLength: 3, maxLength: 32 }),
  code: InventoryCodeSchema,
  name: InventoryNameSchema,
  productTypeId: Type.Union([Type.String({ minLength: 3, maxLength: 32 }), Type.Null()]),
  productType: Type.Union([Type.Object({ id: Type.String({ minLength: 3, maxLength: 32 }), code: Type.String(), name: Type.String() }, { additionalProperties: false }), Type.Null()]),
  onHandQty: Type.Integer({ minimum: 0 }),
  reservedQty: Type.Integer({ minimum: 0 }),
  availableQty: Type.Integer({ minimum: 0 }),
  status: ItemStatusSchema,
  configurationStatus: Type.Union([Type.Literal('READY'), Type.Literal('LEGACY'), Type.Literal('NEEDS_REVIEW')]),
}, { additionalProperties: false });
export const InventoryIdentityCandidateSchema = Type.Object({
  item: identityItem(),
  matchingAttributes: Type.Array(Type.String()),
  differingAttributes: Type.Array(Type.String()),
}, { additionalProperties: false });
export const InventoryIdentityCheckResultSchema = Type.Object({
  identityKey: Type.String({ minLength: 64, maxLength: 64 }),
  exactMatches: Type.Array(identityItem()),
  similarMatches: Type.Array(InventoryIdentityCandidateSchema),
}, { additionalProperties: false });

export const StockMovementSchema = Type.Object({
  id: IdSchema,
  inventoryItemId: IdSchema,
  movementType: Type.Union([
    Type.Literal('RECEIPT'), Type.Literal('CONSUME'), Type.Literal('ADJUSTMENT'), Type.Literal('RETURN'),
  ]),
  quantityDelta: Type.Integer(),
  referenceType: Type.Union([Type.String(), Type.Null()]),
  referenceId: Type.Union([IdSchema, Type.Null()]),
  operationKey: Type.String(),
  actor: Type.Union([
    Type.Null(),
    Type.Object({ id: IdSchema, email: Type.String({ format: 'email' }), displayName: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false }),
  ]),
  note: Type.Union([Type.String(), Type.Null()]),
  createdAt: TimestampSchema,
}, { additionalProperties: false });

export const InventoryReceiptSchema = Type.Object({
  quantity: Type.Integer({ minimum: 1, maximum: 2_147_483_647 }),
  note: Type.Optional(Type.String({ maxLength: 1000 })),
}, { additionalProperties: false });

export const InventoryAdjustmentSchema = Type.Object({
  quantityDelta: Type.Union([
    Type.Integer({ minimum: -2_147_483_647, maximum: -1 }),
    Type.Integer({ minimum: 1, maximum: 2_147_483_647 }),
  ]),
  reason: Type.String({ minLength: 1, maxLength: 1000 }),
}, { additionalProperties: false });

export const InventoryIdempotencyHeadersSchema = Type.Object({
  'idempotency-key': Type.String({ minLength: 8, maxLength: 160 }),
}, { additionalProperties: true });

export const InventoryPageMetaSchema = Type.Object({
  page: Type.Integer({ minimum: 1 }),
  pageSize: Type.Integer({ minimum: 1 }),
  total: Type.Integer({ minimum: 0 }),
  totalPages: Type.Integer({ minimum: 0 }),
}, { additionalProperties: false });

export const InventoryProblemSchema = ProblemSchema;
export const InventoryEnvelope = (item: typeof InventoryItemSchema) => Type.Object({ data: item }, { additionalProperties: false });
export const InventoryDetailEnvelopeSchema = Type.Object({ data: InventoryDetailSchema }, { additionalProperties: false });
export const InventoryPageEnvelope = (item: typeof InventoryItemSchema) => Type.Object({
  data: Type.Array(item), meta: InventoryPageMetaSchema,
}, { additionalProperties: false });
export const InventoryMovementPageEnvelopeSchema = Type.Object({
  data: Type.Array(StockMovementSchema), meta: InventoryPageMetaSchema,
}, { additionalProperties: false });
export const InventoryMutationResultSchema = Type.Object({
  data: Type.Object({ item: InventoryItemSchema, movement: StockMovementSchema }, { additionalProperties: false }),
}, { additionalProperties: false });

export type InventoryItemInput = Static<typeof InventoryItemInputSchema>;
export type InventoryItemPatch = Static<typeof InventoryItemPatchSchema>;
export type InventoryItemQuery = Static<typeof InventoryItemQuerySchema>;
export type InventoryReceiptInput = Static<typeof InventoryReceiptSchema>;
export type InventoryAdjustmentInput = Static<typeof InventoryAdjustmentSchema>;
