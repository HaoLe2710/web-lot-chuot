import { Type } from '@sinclair/typebox';
import type { Static } from '@sinclair/typebox';
import type { JsonValueSchema } from '../../core/database/schema/shared.js';

export const IdSchema = Type.String({ minLength: 3, maxLength: 32 });
export const CodeSchema = Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$' });
export const SlugSchema = Type.String({ minLength: 1, maxLength: 240, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' });
export const TimestampSchema = Type.String({ format: 'date-time' });
export const PageQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  search: Type.Optional(Type.String({ maxLength: 120 })),
  includeInactive: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

export const ProductTypeAttributeRoleSchema = Type.Union([
  Type.Literal('descriptive'),
  Type.Literal('stock_identity'),
  Type.Literal('customer_selectable'),
]);
export const ProductTypeAttributeRuleSchema = Type.Object({
  code: CodeSchema,
  required: Type.Boolean(),
  roles: Type.Array(ProductTypeAttributeRoleSchema, { minItems: 1, uniqueItems: true }),
}, { additionalProperties: false });
export const DefaultMetadataSchema = Type.Union([
  Type.Object({
    schemaVersion: Type.Literal(1),
    fields: Type.Array(CodeSchema, { uniqueItems: true, maxItems: 64 }),
  }, { additionalProperties: false }),
  Type.Object({
    schemaVersion: Type.Literal(2),
    attributes: Type.Array(ProductTypeAttributeRuleSchema, { uniqueItems: true, maxItems: 64 }),
  }, { additionalProperties: false }),
]);

const MetadataOptionSchema = Type.Object({
  value: Type.String({ minLength: 1, maxLength: 120 }),
  label: Type.String({ minLength: 1, maxLength: 160 }),
}, { additionalProperties: false });

export const MetadataConfigSchema = Type.Object({
  schemaVersion: Type.Literal(1),
  required: Type.Optional(Type.Boolean()),
  unit: Type.Optional(Type.String({ maxLength: 24 })),
  min: Type.Optional(Type.Number()),
  max: Type.Optional(Type.Number()),
  step: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
  precision: Type.Optional(Type.Integer({ minimum: 0, maximum: 12 })),
  minLength: Type.Optional(Type.Integer({ minimum: 0, maximum: 5000 })),
  maxLength: Type.Optional(Type.Integer({ minimum: 1, maximum: 5000 })),
  options: Type.Optional(Type.Array(MetadataOptionSchema, { minItems: 1, maxItems: 200 })),
}, { additionalProperties: false });

export const ProductOptionConfigSchema = Type.Object({
  schemaVersion: Type.Literal(1),
  options: Type.Array(Type.Object({
    code: CodeSchema,
    label: Type.String({ minLength: 1, maxLength: 120 }),
    values: Type.Array(Type.String({ minLength: 1, maxLength: 120 }), { maxItems: 200, uniqueItems: true }),
    valueLabels: Type.Optional(Type.Record(Type.String({ minLength: 1, maxLength: 120 }), Type.String({ minLength: 1, maxLength: 160 }))),
    required: Type.Optional(Type.Boolean()),
  }, { additionalProperties: false }), { maxItems: 32 }),
}, { additionalProperties: false });

export const ProductMetadataSchema = Type.Record(
  CodeSchema,
  Type.Union([
    Type.String({ maxLength: 5000 }),
    Type.Number(),
    Type.Boolean(),
    Type.Array(Type.String({ maxLength: 120 }), { maxItems: 200 }),
  ]),
);
export const VariantOptionValuesSchema = Type.Record(CodeSchema, Type.String({ maxLength: 120 }));
export const PrintConfigSchema = Type.Union([
  Type.Null(),
  Type.Object({
    schemaVersion: Type.Literal(1),
    notes: Type.Optional(Type.String({ maxLength: 1000 })),
  }, { additionalProperties: false }),
]);
export const VndPriceSchema = Type.String({ pattern: '^(0|[1-9]\\d{0,15})(?:\\.0{1,2})?$' });
export const ProductStatusSchema = Type.Union([
  Type.Literal('DRAFT'), Type.Literal('ACTIVE'), Type.Literal('ARCHIVED'),
]);
export const VariantStatusSchema = Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]);
export const CategoryStatusSchema = Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]);
export const MetadataTypeSchema = Type.Union([
  Type.Literal('text'), Type.Literal('number'), Type.Literal('boolean'), Type.Literal('select'), Type.Literal('multi_select'),
]);

const BaseTimestampsSchema = {
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
};

export const ProductTypeSchema = Type.Object({
  id: IdSchema,
  code: CodeSchema,
  name: Type.String(),
  description: Type.Union([Type.String(), Type.Null()]),
  defaultMetadata: DefaultMetadataSchema,
  isActive: Type.Boolean(),
  productCount: Type.Integer({ minimum: 0 }),
  inventoryItemCount: Type.Integer({ minimum: 0 }),
  ...BaseTimestampsSchema,
}, { additionalProperties: false });

export const MetadataDefinitionSchema = Type.Object({
  id: IdSchema,
  code: CodeSchema,
  name: Type.String(),
  dataType: MetadataTypeSchema,
  config: MetadataConfigSchema,
  isActive: Type.Boolean(),
  usage: Type.Object({ productTypes: Type.Integer({ minimum: 0 }), products: Type.Integer({ minimum: 0 }), inventoryItems: Type.Integer({ minimum: 0 }) }, { additionalProperties: false }),
  ...BaseTimestampsSchema,
}, { additionalProperties: false });

export const CategorySchema = Type.Object({
  id: IdSchema,
  parentId: Type.Union([IdSchema, Type.Null()]),
  name: Type.String(),
  slug: SlugSchema,
  description: Type.Union([Type.String(), Type.Null()]),
  sortOrder: Type.Integer(),
  status: CategoryStatusSchema,
  ...BaseTimestampsSchema,
}, { additionalProperties: false });

export const VariantSchema = Type.Object({
  id: IdSchema,
  productId: IdSchema,
  sku: Type.String(),
  optionValues: VariantOptionValuesSchema,
  variantKey: Type.String({ minLength: 64, maxLength: 64 }),
  price: VndPriceSchema,
  currency: Type.Literal('VND'),
  inventoryItemId: Type.Union([IdSchema, Type.Null()]),
  printConfig: Type.Union([PrintConfigSchema, Type.Null()]),
  artworkMediaId: Type.Union([IdSchema, Type.Null()]),
  isDefault: Type.Boolean(),
  status: VariantStatusSchema,
  ...BaseTimestampsSchema,
}, { additionalProperties: false });

export const ProductSchema = Type.Object({
  id: IdSchema,
  productTypeId: IdSchema,
  name: Type.String(),
  slug: SlugSchema,
  description: Type.Union([Type.String(), Type.Null()]),
  metadata: ProductMetadataSchema,
  optionConfig: ProductOptionConfigSchema,
  baseArtworkMediaId: Type.Union([IdSchema, Type.Null()]),
  status: ProductStatusSchema,
  ...BaseTimestampsSchema,
}, { additionalProperties: false });

export const AdminProductListItemSchema = Type.Object({
  ...ProductSchema.properties,
  productType: Type.Object({ id: IdSchema, code: CodeSchema, name: Type.String() }, { additionalProperties: false }),
  categories: Type.Array(CategorySchema),
  variantCount: Type.Integer({ minimum: 0 }),
  minPrice: Type.Union([VndPriceSchema, Type.Null()]),
  maxPrice: Type.Union([VndPriceSchema, Type.Null()]),
}, { additionalProperties: false });

export const PublicProductMediaSchema = Type.Object({
  id: IdSchema,
  variantId: Type.Union([IdSchema, Type.Null()]),
  mimeType: Type.String(),
  widthPx: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  heightPx: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  sortOrder: Type.Integer(),
  isPrimary: Type.Boolean(),
  url: Type.String({ format: 'uri' }),
  thumbnailUrl: Type.String({ format: 'uri' }),
}, { additionalProperties: false });

export const AdminProductDetailSchema = Type.Object({
  product: ProductSchema,
  productType: ProductTypeSchema,
  categories: Type.Array(Type.Intersect([CategorySchema, Type.Object({ isPrimary: Type.Boolean() })])),
  variants: Type.Array(VariantSchema),
  media: Type.Array(Type.Object({
    id: IdSchema,
    mimeType: Type.String(),
    widthPx: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    heightPx: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    sortOrder: Type.Integer(),
    isPrimary: Type.Boolean(),
  }, { additionalProperties: false })),
}, { additionalProperties: false });

export const PublicProductSchema = Type.Object({
  id: IdSchema,
  name: Type.String(),
  slug: SlugSchema,
  description: Type.Union([Type.String(), Type.Null()]),
  status: Type.Literal('ACTIVE'),
  productType: Type.Object({ id: IdSchema, code: CodeSchema, name: Type.String() }, { additionalProperties: false }),
  categories: Type.Array(Type.Pick(CategorySchema, ['id', 'name', 'slug'])),
  metadata: Type.Array(Type.Object({
    code: CodeSchema,
    name: Type.String(),
    dataType: MetadataTypeSchema,
    value: Type.Union([Type.String(), Type.Number(), Type.Boolean(), Type.Array(Type.String())]),
    unit: Type.Optional(Type.String()),
  }, { additionalProperties: false })),
  optionConfig: ProductOptionConfigSchema,
  variants: Type.Array(Type.Object({
    id: IdSchema,
    sku: Type.Union([Type.String(), Type.Null()]),
    optionValues: VariantOptionValuesSchema,
    price: Type.Union([VndPriceSchema, Type.Null()]),
    currency: Type.Union([Type.Literal('VND'), Type.Null()]),
    isDefault: Type.Boolean(),
    status: VariantStatusSchema,
    availability: Type.Union([Type.Literal('AVAILABLE'), Type.Literal('OUT_OF_STOCK'), Type.Literal('UNAVAILABLE')]),
    media: Type.Array(PublicProductMediaSchema, { maxItems: 20 }),
  }, { additionalProperties: false })),
  media: Type.Array(PublicProductMediaSchema, { maxItems: 20 }),
}, { additionalProperties: false });

export const ProductTypeInputSchema = Type.Object({
  code: CodeSchema,
  name: Type.String({ minLength: 1, maxLength: 160 }),
  description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  defaultMetadata: Type.Optional(DefaultMetadataSchema),
}, { additionalProperties: false });
export const ProductTypePatchSchema = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
  description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  defaultMetadata: Type.Optional(DefaultMetadataSchema),
  isActive: Type.Optional(Type.Boolean()),
}, { additionalProperties: false, minProperties: 1 });
export const MetadataInputSchema = Type.Object({
  code: CodeSchema,
  name: Type.String({ minLength: 1, maxLength: 160 }),
  dataType: MetadataTypeSchema,
  config: MetadataConfigSchema,
}, { additionalProperties: false });
export const MetadataPatchSchema = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
  config: Type.Optional(MetadataConfigSchema),
  isActive: Type.Optional(Type.Boolean()),
}, { additionalProperties: false, minProperties: 1 });
export const CategoryInputSchema = Type.Object({
  parentId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  name: Type.String({ minLength: 1, maxLength: 160 }),
  slug: SlugSchema,
  description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  sortOrder: Type.Optional(Type.Integer({ minimum: -100_000, maximum: 100_000 })),
  status: Type.Optional(CategoryStatusSchema),
}, { additionalProperties: false });
export const CategoryPatchSchema = Type.Object({
  parentId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
  slug: Type.Optional(SlugSchema),
  description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  sortOrder: Type.Optional(Type.Integer({ minimum: -100_000, maximum: 100_000 })),
  status: Type.Optional(CategoryStatusSchema),
}, { additionalProperties: false, minProperties: 1 });
export const VariantInputSchema = Type.Object({
  sku: Type.String({ minLength: 1, maxLength: 100 }),
  optionValues: Type.Optional(VariantOptionValuesSchema),
  price: VndPriceSchema,
  currency: Type.Optional(Type.Literal('VND')),
  inventoryItemId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  printConfig: Type.Optional(PrintConfigSchema),
  artworkMediaId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  isDefault: Type.Optional(Type.Boolean()),
  status: Type.Optional(VariantStatusSchema),
}, { additionalProperties: false });
export const VariantPatchSchema = Type.Object({
  sku: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
  optionValues: Type.Optional(VariantOptionValuesSchema),
  price: Type.Optional(VndPriceSchema),
  currency: Type.Optional(Type.Literal('VND')),
  inventoryItemId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  printConfig: Type.Optional(PrintConfigSchema),
  artworkMediaId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  status: Type.Optional(VariantStatusSchema),
}, { additionalProperties: false, minProperties: 1 });
export const CategoryAssignmentsSchema = Type.Object({
  assignments: Type.Array(Type.Object({ categoryId: IdSchema, isPrimary: Type.Boolean() }, { additionalProperties: false }), { maxItems: 64 }),
}, { additionalProperties: false });
export const ProductInputSchema = Type.Object({
  productTypeId: IdSchema,
  name: Type.String({ minLength: 1, maxLength: 240 }),
  slug: SlugSchema,
  description: Type.Optional(Type.Union([Type.String({ maxLength: 10000 }), Type.Null()])),
  metadata: Type.Optional(ProductMetadataSchema),
  optionConfig: Type.Optional(ProductOptionConfigSchema),
  baseArtworkMediaId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  categories: Type.Optional(CategoryAssignmentsSchema.properties.assignments),
  variants: Type.Optional(Type.Array(VariantInputSchema, { maxItems: 200 })),
}, { additionalProperties: false });
export const ProductPatchSchema = Type.Object({
  productTypeId: Type.Optional(IdSchema),
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 240 })),
  slug: Type.Optional(SlugSchema),
  description: Type.Optional(Type.Union([Type.String({ maxLength: 10000 }), Type.Null()])),
  metadata: Type.Optional(ProductMetadataSchema),
  optionConfig: Type.Optional(ProductOptionConfigSchema),
  baseArtworkMediaId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
}, { additionalProperties: false, minProperties: 1 });
export const ProductAggregateVariantSchema = Type.Object({
  id: Type.Optional(IdSchema),
  sku: Type.String({ minLength: 1, maxLength: 100 }),
  optionValues: Type.Optional(VariantOptionValuesSchema),
  price: VndPriceSchema,
  currency: Type.Optional(Type.Literal('VND')),
  inventoryItemId: Type.Union([IdSchema, Type.Null()]),
  printConfig: Type.Optional(PrintConfigSchema),
  artworkMediaId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  isDefault: Type.Boolean(),
  status: VariantStatusSchema,
}, { additionalProperties: false });
export const ProductAggregateSaveSchema = Type.Object({
  expectedUpdatedAt: TimestampSchema,
  productTypeId: IdSchema,
  name: Type.String({ minLength: 1, maxLength: 240 }),
  slug: SlugSchema,
  description: Type.Optional(Type.Union([Type.String({ maxLength: 10000 }), Type.Null()])),
  metadata: Type.Optional(ProductMetadataSchema),
  baseArtworkMediaId: Type.Optional(Type.Union([IdSchema, Type.Null()])),
  categories: CategoryAssignmentsSchema.properties.assignments,
  variants: Type.Array(ProductAggregateVariantSchema, { maxItems: 200 }),
}, { additionalProperties: false });
export const PublishSchema = Type.Object({
  violations: Type.Optional(Type.Array(Type.String())),
});
export const ProblemSchema = Type.Object({
  type: Type.String(),
  title: Type.String(),
  status: Type.Integer(),
  detail: Type.String(),
  code: Type.String(),
  requestId: Type.String(),
  violations: Type.Optional(Type.Array(Type.String())),
}, { additionalProperties: false });

export type ProductTypeInput = Static<typeof ProductTypeInputSchema>;
export type ProductTypePatch = Static<typeof ProductTypePatchSchema>;
export type MetadataInput = Static<typeof MetadataInputSchema>;
export type MetadataPatch = Static<typeof MetadataPatchSchema>;
export type CategoryInput = Static<typeof CategoryInputSchema>;
export type CategoryPatch = Static<typeof CategoryPatchSchema>;
export type VariantInput = Static<typeof VariantInputSchema>;
export type VariantPatch = Static<typeof VariantPatchSchema>;
export type ProductInput = Static<typeof ProductInputSchema>;
export type ProductPatch = Static<typeof ProductPatchSchema>;
export type ProductAggregateSave = Static<typeof ProductAggregateSaveSchema>;
export type MetadataValues = Static<typeof ProductMetadataSchema>;
export type ProductOptions = Static<typeof ProductOptionConfigSchema>;
export type ProductPrintConfig = Static<typeof PrintConfigSchema>;
export type JsonValueContract = Static<typeof JsonValueSchema>;
