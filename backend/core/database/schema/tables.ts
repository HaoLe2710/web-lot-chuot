import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  timestamp,
  text,
  unique,
  uniqueIndex,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { JsonObject, JsonValue } from './shared.js';
import { createdAt, updatedAt } from './shared.js';

const entityId = () => varchar('id', { length: 32 }).primaryKey();
const money = (name: string) => numeric(name, { precision: 18, scale: 2, mode: 'string' });
const jsonObject = (name: string) => jsonb(name).$type<JsonObject>();
const jsonValue = (name: string) => jsonb(name).$type<JsonValue>();

export const users = pgTable(
  'users',
  {
    id: entityId(),
    email: varchar('email', { length: 320 }).notNull(),
    displayName: varchar('display_name', { length: 160 }),
    phone: varchar('phone', { length: 32 }),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true, mode: 'date' }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${table.email})`),
    index('users_status_idx').on(table.status),
    check('users_status_ck', sql`${table.status} IN ('ACTIVE', 'BLOCKED', 'DISABLED')`),
  ],
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: entityId(),
    provider: varchar('provider', { length: 32 }).notNull(),
    storageKey: text('storage_key').notNull(),
    assetFolder: text('asset_folder'),
    mediaPurpose: varchar('media_purpose', { length: 32 }),
    targetProductId: varchar('target_product_id', { length: 32 }).references((): AnyPgColumn => products.id, {
      onDelete: 'restrict',
    }),
    targetVariantId: varchar('target_variant_id', { length: 32 }).references((): AnyPgColumn => productVariants.id, {
      onDelete: 'restrict',
    }),
    kind: varchar('kind', { length: 32 }).notNull(),
    visibility: varchar('visibility', { length: 16 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    byteSize: bigint('byte_size', { mode: 'bigint' }).notNull(),
    widthPx: integer('width_px'),
    heightPx: integer('height_px'),
    ownerUserId: varchar('owner_user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    sha256: char('sha256', { length: 64 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('media_assets_provider_storage_uq').on(table.provider, table.storageKey),
    index('media_assets_owner_created_idx').on(table.ownerUserId, table.createdAt.desc()),
    index('media_assets_kind_status_idx').on(table.kind, table.status),
    check('media_assets_byte_size_ck', sql`${table.byteSize} >= 0`),
    check('media_assets_width_ck', sql`${table.widthPx} IS NULL OR ${table.widthPx} > 0`),
    check('media_assets_height_ck', sql`${table.heightPx} IS NULL OR ${table.heightPx} > 0`),
    check('media_assets_target_variant_product_ck', sql`${table.targetVariantId} IS NULL OR ${table.targetProductId} IS NOT NULL`),
    check('media_assets_designed_target_ck', sql`${table.mediaPurpose} IS DISTINCT FROM 'designed' OR ${table.targetProductId} IS NOT NULL`),
    check(
      'media_assets_kind_ck',
      sql`${table.kind} IN ('PRODUCT', 'UPLOAD', 'PREVIEW', 'ARTWORK', 'PRINT_OUTPUT')`,
    ),
    check('media_assets_visibility_ck', sql`${table.visibility} IN ('PUBLIC', 'PRIVATE')`),
    check('media_assets_status_ck', sql`${table.status} IN ('UPLOADING', 'READY', 'FAILED', 'DELETED')`),
  ],
);

export const productTypes = pgTable(
  'product_types',
  {
    id: entityId(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    description: text('description'),
    defaultMetadata: jsonValue('default_metadata').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex('product_types_code_uq').on(table.code)],
);

export const productMetadata = pgTable(
  'product_metadata',
  {
    id: entityId(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    dataType: varchar('data_type', { length: 24 }).notNull(),
    config: jsonObject('config').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('product_metadata_code_uq').on(table.code),
    check(
      'product_metadata_data_type_ck',
      sql`${table.dataType} IN ('text', 'number', 'boolean', 'select', 'multi_select')`,
    ),
  ],
);

export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: entityId(),
    code: varchar('code', { length: 120 }).notNull(),
    name: varchar('name', { length: 240 }).notNull(),
    itemType: varchar('item_type', { length: 80 }).notNull(),
    productTypeId: varchar('product_type_id', { length: 32 }).references(() => productTypes.id, { onDelete: 'restrict' }),
    specifications: jsonObject('specifications').notNull().default({}),
    legacySpecifications: jsonObject('legacy_specifications'),
    stockIdentityKey: char('stock_identity_key', { length: 64 }),
    onHandQty: integer('on_hand_qty').notNull().default(0),
    reservedQty: integer('reserved_qty').notNull().default(0),
    unit: varchar('unit', { length: 24 }).notNull().default('piece'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('inventory_items_code_uq').on(table.code),
    uniqueIndex('inventory_items_stock_identity_uq')
      .on(table.productTypeId, table.stockIdentityKey)
      .where(sql`${table.stockIdentityKey} IS NOT NULL`),
    index('inventory_items_type_status_idx').on(table.itemType, table.status),
    index('inventory_items_product_type_status_idx').on(table.productTypeId, table.status),
    check('inventory_items_on_hand_ck', sql`${table.onHandQty} >= 0`),
    check('inventory_items_reserved_ck', sql`${table.reservedQty} >= 0`),
    check('inventory_items_available_ck', sql`${table.reservedQty} <= ${table.onHandQty}`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: entityId(),
    productTypeId: varchar('product_type_id', { length: 32 })
      .notNull()
      .references(() => productTypes.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 240 }).notNull(),
    slug: varchar('slug', { length: 240 }).notNull(),
    description: text('description'),
    metadata: jsonObject('metadata').notNull().default({}),
    optionConfig: jsonObject('option_config').notNull().default({}),
    baseArtworkMediaId: varchar('base_artwork_media_id', { length: 32 }).references(
      () => mediaAssets.id,
      { onDelete: 'restrict' },
    ),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('products_slug_uq').on(table.slug),
    index('products_type_status_idx').on(table.productTypeId, table.status),
    index('products_status_created_idx').on(table.status, table.createdAt.desc()),
    check('products_status_ck', sql`${table.status} IN ('DRAFT', 'ACTIVE', 'ARCHIVED')`),
  ],
);

export const productVariants = pgTable(
  'product_variants',
  {
    id: entityId(),
    productId: varchar('product_id', { length: 32 })
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    sku: varchar('sku', { length: 100 }).notNull(),
    optionValues: jsonObject('option_values').notNull().default({}),
    variantKey: char('variant_key', { length: 64 }).notNull(),
    price: money('price').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('VND'),
    inventoryItemId: varchar('inventory_item_id', { length: 32 }).references(
      () => inventoryItems.id,
      { onDelete: 'restrict' },
    ),
    printConfig: jsonObject('print_config'),
    artworkMediaId: varchar('artwork_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    isDefault: boolean('is_default').notNull().default(false),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('product_variants_sku_uq').on(table.sku),
    uniqueIndex('product_variants_product_key_uq').on(table.productId, table.variantKey),
    unique('product_variants_product_id_uq').on(table.productId, table.id),
    uniqueIndex('product_variants_default_uq')
      .on(table.productId)
      .where(sql`${table.isDefault} = true`),
    index('product_variants_product_status_idx').on(table.productId, table.status),
    index('product_variants_inventory_item_idx').on(table.inventoryItemId),
    check('product_variants_price_ck', sql`${table.price} >= 0`),
  ],
);

export const categories = pgTable(
  'categories',
  {
    id: entityId(),
    parentId: varchar('parent_id', { length: 32 }).references((): AnyPgColumn => categories.id, {
      onDelete: 'restrict',
    }),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 240 }).notNull(),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('categories_slug_uq').on(table.slug),
    index('categories_parent_sort_idx').on(table.parentId, table.sortOrder),
    index('categories_status_idx').on(table.status),
    check('categories_no_self_parent_ck', sql`${table.parentId} IS DISTINCT FROM ${table.id}`),
  ],
);

export const productCategories = pgTable(
  'product_categories',
  {
    productId: varchar('product_id', { length: 32 })
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    categoryId: varchar('category_id', { length: 32 })
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.categoryId], name: 'product_categories_pk' }),
    uniqueIndex('product_categories_primary_uq')
      .on(table.productId)
      .where(sql`${table.isPrimary} = true`),
    index('product_categories_category_product_idx').on(table.categoryId, table.productId),
  ],
);

export const productMedia = pgTable(
  'product_media',
  {
    id: entityId(),
    productId: varchar('product_id', { length: 32 }).notNull(),
    variantId: varchar('variant_id', { length: 32 }),
    mediaId: varchar('media_id', { length: 32 })
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull().default(0),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (table) => [
    foreignKey({
      name: 'product_media_product_fk',
      columns: [table.productId],
      foreignColumns: [products.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_media_variant_product_fk',
      columns: [table.productId, table.variantId],
      foreignColumns: [productVariants.productId, productVariants.id],
    }).onDelete('restrict'),
    uniqueIndex('product_media_product_media_uq')
      .on(table.productId, table.mediaId)
      .where(sql`${table.variantId} IS NULL`),
    uniqueIndex('product_media_variant_media_uq')
      .on(table.variantId, table.mediaId)
      .where(sql`${table.variantId} IS NOT NULL`),
    uniqueIndex('product_media_product_primary_uq')
      .on(table.productId)
      .where(sql`${table.variantId} IS NULL AND ${table.isPrimary} = true`),
    uniqueIndex('product_media_variant_primary_uq')
      .on(table.variantId)
      .where(sql`${table.variantId} IS NOT NULL AND ${table.isPrimary} = true`),
    index('product_media_product_variant_sort_idx').on(
      table.productId,
      table.variantId,
      table.sortOrder,
    ),
  ],
);

export const userCredentials = pgTable('user_credentials', {
  userId: varchar('user_id', { length: 32 })
    .primaryKey()
    .references(() => users.id, { onDelete: 'restrict' }),
  passwordHash: text('password_hash').notNull(),
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true, mode: 'date' }).notNull(),
});

export const userAuthProviders = pgTable(
  'user_auth_providers',
  {
    id: entityId(),
    userId: varchar('user_id', { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerSubject: varchar('provider_subject', { length: 255 }).notNull(),
    linkedAt: createdAt('linked_at'),
  },
  (table) => [
    uniqueIndex('user_auth_providers_subject_uq').on(table.provider, table.providerSubject),
    index('user_auth_providers_user_idx').on(table.userId),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: entityId(),
    userId: varchar('user_id', { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    familyId: varchar('family_id', { length: 32 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    replacedById: varchar('replaced_by_id', { length: 32 }).references(
      (): AnyPgColumn => refreshTokens.id,
      { onDelete: 'restrict' },
    ),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('refresh_tokens_token_hash_uq').on(table.tokenHash),
    index('refresh_tokens_user_expires_idx').on(table.userId, table.expiresAt),
    index('refresh_tokens_family_idx').on(table.familyId),
  ],
);

export const authActionTokens = pgTable(
  'auth_action_tokens',
  {
    id: entityId(),
    userId: varchar('user_id', { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    purpose: varchar('purpose', { length: 32 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('auth_action_tokens_token_hash_uq').on(table.tokenHash),
    index('auth_action_tokens_user_purpose_expires_idx').on(
      table.userId,
      table.purpose,
      table.expiresAt,
    ),
    check('auth_action_tokens_purpose_ck', sql`${table.purpose} IN ('VERIFY_EMAIL', 'RESET_PASSWORD')`),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: entityId(),
    code: varchar('code', { length: 60 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [uniqueIndex('roles_code_uq').on(table.code)],
);

export const permissions = pgTable(
  'permissions',
  {
    id: entityId(),
    code: varchar('code', { length: 100 }).notNull(),
    description: text('description'),
  },
  (table) => [uniqueIndex('permissions_code_uq').on(table.code)],
);

export const userRoles = pgTable(
  'user_roles',
  {
    userId: varchar('user_id', { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: varchar('role_id', { length: 32 })
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedBy: varchar('assigned_by', { length: 32 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    assignedAt: createdAt('assigned_at'),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.roleId], name: 'user_roles_pk' }),
    index('user_roles_role_user_idx').on(table.roleId, table.userId),
  ],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: varchar('role_id', { length: 32 })
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: varchar('permission_id', { length: 32 })
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.permissionId], name: 'role_permissions_pk' }),
    index('role_permissions_permission_role_idx').on(table.permissionId, table.roleId),
  ],
);

export const carts = pgTable(
  'carts',
  {
    id: entityId(),
    userId: varchar('user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    guestTokenHash: char('guest_token_hash', { length: 64 }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('carts_active_user_uq')
      .on(table.userId)
      .where(sql`${table.status} = 'ACTIVE' AND ${table.userId} IS NOT NULL`),
    uniqueIndex('carts_active_guest_token_uq')
      .on(table.guestTokenHash)
      .where(sql`${table.status} = 'ACTIVE' AND ${table.guestTokenHash} IS NOT NULL`),
    index('carts_expires_idx').on(table.expiresAt),
    check(
      'carts_owner_ck',
      sql`${table.status} <> 'ACTIVE' OR ((${table.userId} IS NOT NULL) <> (${table.guestTokenHash} IS NOT NULL))`,
    ),
    check('carts_status_ck', sql`${table.status} IN ('ACTIVE', 'CHECKED_OUT', 'ABANDONED')`),
  ],
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: entityId(),
    cartId: varchar('cart_id', { length: 32 })
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    variantId: varchar('variant_id', { length: 32 })
      .notNull()
      .references(() => productVariants.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    sourceMediaId: varchar('source_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    previewMediaId: varchar('preview_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    customization: jsonObject('customization'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('cart_items_cart_idx').on(table.cartId),
    index('cart_items_variant_idx').on(table.variantId),
    check('cart_items_quantity_ck', sql`${table.quantity} > 0`),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: entityId(),
    orderNumber: varchar('order_number', { length: 64 }).notNull(),
    userId: varchar('user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    guestAccessTokenHash: char('guest_access_token_hash', { length: 64 }),
    status: varchar('status', { length: 20 }).notNull(),
    contactInfo: jsonObject('contact_info').notNull(),
    shippingAddress: jsonObject('shipping_address').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('VND'),
    subtotalAmount: money('subtotal_amount').notNull(),
    discountAmount: money('discount_amount').notNull().default('0'),
    shippingFee: money('shipping_fee').notNull().default('0'),
    taxAmount: money('tax_amount').notNull().default('0'),
    totalAmount: money('total_amount').notNull(),
    paymentDueAt: timestamp('payment_due_at', { withTimezone: true, mode: 'date' }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    shippedAt: timestamp('shipped_at', { withTimezone: true, mode: 'date' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    cancellationReason: text('cancellation_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('orders_order_number_uq').on(table.orderNumber),
    index('orders_user_created_idx').on(table.userId, table.createdAt.desc()),
    index('orders_guest_token_created_idx').on(table.guestAccessTokenHash, table.createdAt.desc())
      .where(sql`${table.guestAccessTokenHash} IS NOT NULL`),
    index('orders_status_created_idx').on(table.status, table.createdAt.desc()),
    index('orders_status_payment_due_idx').on(table.status, table.paymentDueAt),
    check(
      'orders_status_ck',
      sql`${table.status} IN ('PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED', 'CANCELLED')`,
    ),
    check('orders_subtotal_ck', sql`${table.subtotalAmount} >= 0`),
    check('orders_discount_ck', sql`${table.discountAmount} >= 0`),
    check('orders_shipping_fee_ck', sql`${table.shippingFee} >= 0`),
    check('orders_tax_ck', sql`${table.taxAmount} >= 0`),
    check('orders_total_ck', sql`${table.totalAmount} >= 0`),
    check(
      'orders_total_equation_ck',
      sql`${table.totalAmount} = ${table.subtotalAmount} - ${table.discountAmount} + ${table.shippingFee} + ${table.taxAmount}`,
    ),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: entityId(),
    orderId: varchar('order_id', { length: 32 })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    variantId: varchar('variant_id', { length: 32 })
      .notNull()
      .references(() => productVariants.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPrice: money('unit_price').notNull(),
    lineTotal: money('line_total').notNull(),
    productSnapshot: jsonObject('product_snapshot').notNull(),
    customization: jsonObject('customization'),
    sourceMediaId: varchar('source_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    previewMediaId: varchar('preview_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index('order_items_order_idx').on(table.orderId),
    index('order_items_variant_idx').on(table.variantId),
    check('order_items_quantity_ck', sql`${table.quantity} > 0`),
    check('order_items_unit_price_ck', sql`${table.unitPrice} >= 0`),
    check('order_items_line_total_ck', sql`${table.lineTotal} >= 0`),
    check(
      'order_items_line_equation_ck',
      sql`${table.lineTotal} = ${table.unitPrice} * ${table.quantity}`,
    ),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: entityId(),
    orderId: varchar('order_id', { length: 32 })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    method: varchar('method', { length: 32 }).notNull(),
    provider: varchar('provider', { length: 40 }),
    status: varchar('status', { length: 20 }).notNull(),
    amount: money('amount').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    providerReference: varchar('provider_reference', { length: 200 }),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    amountMinorUnits: numeric('amount_minor_units', { precision: 18, scale: 0, mode: 'string' }),
    failureReason: varchar('failure_reason', { length: 80 }),
    confirmedBy: varchar('confirmed_by', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('payments_order_created_idx').on(table.orderId, table.createdAt.desc()),
    index('payments_status_expires_idx').on(table.status, table.expiresAt),
    uniqueIndex('payments_provider_reference_uq')
      .on(table.provider, table.providerReference)
      .where(sql`${table.provider} IS NOT NULL AND ${table.providerReference} IS NOT NULL`),
    uniqueIndex('payments_order_idempotency_key_uq')
      .on(table.orderId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    uniqueIndex('payments_one_success_per_order_uq')
      .on(table.orderId)
      .where(sql`${table.status} = 'SUCCEEDED'`),
    check('payments_amount_ck', sql`${table.amount} > 0`),
    check('payments_method_ck', sql`${table.method} IN ('COD', 'BANK_TRANSFER', 'ONLINE', 'MOCK_PAYMENT')`),
    check(
      'payments_mock_method_ck',
      sql`${table.method} <> 'MOCK_PAYMENT' OR (${table.provider} = 'mock-payment' AND ${table.providerReference} IS NOT NULL AND ${table.amountMinorUnits} IS NOT NULL)`,
    ),
    check(
      'payments_amount_minor_units_ck',
      sql`${table.amountMinorUnits} IS NULL OR (${table.amountMinorUnits} > 0 AND ${table.currency} = 'VND' AND ${table.amountMinorUnits} = ${table.amount})`,
    ),
    check(
      'payments_status_ck',
      sql`${table.status} IN ('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED')`,
    ),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: entityId(),
    paymentId: varchar('payment_id', { length: 32 })
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerEventId: varchar('provider_event_id', { length: 200 }).notNull(),
    eventType: varchar('event_type', { length: 40 }).notNull(),
    eventAt: timestamp('event_at', { withTimezone: true, mode: 'date' }).notNull(),
    previousStatus: varchar('previous_status', { length: 20 }).notNull(),
    newStatus: varchar('new_status', { length: 20 }),
    processingResult: varchar('processing_result', { length: 20 }).notNull(),
    resultCode: varchar('result_code', { length: 80 }),
    actorUserId: varchar('actor_user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    source: varchar('source', { length: 24 }).notNull(),
    amountMinorUnits: numeric('amount_minor_units', { precision: 18, scale: 0, mode: 'string' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    transactionReference: varchar('transaction_reference', { length: 200 }).notNull(),
    failureReason: varchar('failure_reason', { length: 80 }),
    payloadHash: char('payload_hash', { length: 64 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('payment_events_provider_event_uq').on(table.provider, table.providerEventId),
    index('payment_events_payment_created_idx').on(table.paymentId, table.createdAt, table.id),
    check('payment_events_provider_ck', sql`${table.provider} = 'mock-payment'`),
    check('payment_events_source_ck', sql`${table.source} = 'ADMIN_MOCK'`),
    check('payment_events_result_ck', sql`${table.processingResult} IN ('APPLIED', 'REJECTED')`),
    check('payment_events_amount_ck', sql`${table.amountMinorUnits} > 0`),
    check('payment_events_type_ck', sql`${table.eventType} IN ('SUCCEEDED', 'FAILED', 'EXPIRED')`),
    check('payment_events_previous_status_ck', sql`${table.previousStatus} IN ('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED')`),
    check('payment_events_new_status_ck', sql`${table.newStatus} IS NULL OR ${table.newStatus} IN ('SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED')`),
    check('payment_events_currency_ck', sql`${table.currency} ~ '^[A-Z]{3}$'`),
  ],
);

export const shipments = pgTable(
  'shipments',
  {
    id: entityId(),
    orderId: varchar('order_id', { length: 32 })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    trackingNumber: varchar('tracking_number', { length: 80 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    failureReason: varchar('failure_reason', { length: 80 }),
    pickedUpAt: timestamp('picked_up_at', { withTimezone: true, mode: 'date' }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('shipments_order_uq').on(table.orderId),
    uniqueIndex('shipments_tracking_number_uq').on(table.trackingNumber),
    index('shipments_status_created_idx').on(table.status, table.createdAt),
    check('shipments_provider_ck', sql`${table.provider} = 'mock-shipment'`),
    check(
      'shipments_status_ck',
      sql`${table.status} IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')`,
    ),
  ],
);

export const shipmentEvents = pgTable(
  'shipment_events',
  {
    id: entityId(),
    shipmentId: varchar('shipment_id', { length: 32 })
      .notNull()
      .references(() => shipments.id, { onDelete: 'restrict' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerEventId: varchar('provider_event_id', { length: 200 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull(),
    description: varchar('description', { length: 160 }).notNull(),
    location: varchar('location', { length: 120 }),
    previousStatus: varchar('previous_status', { length: 24 }).notNull(),
    newStatus: varchar('new_status', { length: 24 }),
    processingResult: varchar('processing_result', { length: 20 }).notNull(),
    resultCode: varchar('result_code', { length: 80 }),
    actorUserId: varchar('actor_user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    source: varchar('source', { length: 24 }).notNull(),
    payloadHash: char('payload_hash', { length: 64 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('shipment_events_provider_event_uq').on(table.provider, table.providerEventId),
    index('shipment_events_shipment_occurred_idx').on(table.shipmentId, table.occurredAt, table.id),
    check('shipment_events_provider_ck', sql`${table.provider} = 'mock-shipment'`),
    check('shipment_events_source_ck', sql`${table.source} = 'ADMIN_MOCK'`),
    check('shipment_events_result_ck', sql`${table.processingResult} IN ('APPLIED', 'REJECTED')`),
    check('shipment_events_previous_status_ck', sql`${table.previousStatus} IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')`),
    check('shipment_events_new_status_ck', sql`${table.newStatus} IS NULL OR ${table.newStatus} IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')`),
    check('shipment_events_location_ck', sql`${table.location} IS NULL OR ${table.location} LIKE 'MOCK: %'`),
    check(
      'shipment_events_status_ck',
      sql`${table.status} IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')`,
    ),
  ],
);

export const stockReservations = pgTable(
  'stock_reservations',
  {
    id: entityId(),
    orderItemId: varchar('order_item_id', { length: 32 })
      .notNull()
      .references(() => orderItems.id, { onDelete: 'restrict' }),
    inventoryItemId: varchar('inventory_item_id', { length: 32 })
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
    consumedAt: timestamp('consumed_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('stock_reservations_order_item_uq').on(table.orderItemId),
    index('stock_reservations_item_status_idx').on(table.inventoryItemId, table.status),
    index('stock_reservations_status_expires_idx').on(table.status, table.expiresAt),
    check('stock_reservations_quantity_ck', sql`${table.quantity} > 0`),
    check('stock_reservations_status_ck', sql`${table.status} IN ('HELD', 'RELEASED', 'CONSUMED')`),
  ],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: entityId(),
    inventoryItemId: varchar('inventory_item_id', { length: 32 })
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'restrict' }),
    movementType: varchar('movement_type', { length: 24 }).notNull(),
    quantityDelta: integer('quantity_delta').notNull(),
    referenceType: varchar('reference_type', { length: 50 }),
    referenceId: varchar('reference_id', { length: 32 }),
    operationKey: varchar('operation_key', { length: 160 }).notNull(),
    actorUserId: varchar('actor_user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    note: text('note'),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('stock_movements_operation_key_uq').on(table.operationKey),
    index('stock_movements_item_created_idx').on(table.inventoryItemId, table.createdAt.desc()),
    check('stock_movements_nonzero_ck', sql`${table.quantityDelta} <> 0`),
    check(
      'stock_movements_type_ck',
      sql`${table.movementType} IN ('RECEIPT', 'CONSUME', 'ADJUSTMENT', 'RETURN')`,
    ),
  ],
);

export const productionJobs = pgTable(
  'production_jobs',
  {
    id: entityId(),
    orderItemId: varchar('order_item_id', { length: 32 })
      .notNull()
      .references(() => orderItems.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    outputMediaId: varchar('output_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    approvedBy: varchar('approved_by', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    reviewNote: text('review_note'),
    errorCode: varchar('error_code', { length: 80 }),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('production_jobs_order_item_uq').on(table.orderItemId),
    index('production_jobs_status_created_idx').on(table.status, table.createdAt),
    check('production_jobs_quantity_ck', sql`${table.quantity} > 0`),
    check(
      'production_jobs_status_ck',
      sql`${table.status} IN ('PENDING', 'NEEDS_REVIEW', 'READY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
    ),
    check(
      'production_jobs_manual_approval_ck',
      sql`${table.status} NOT IN ('READY', 'IN_PROGRESS', 'COMPLETED') OR (${table.approvedBy} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`,
    ),
  ],
);

export const blogCategories = pgTable(
  'blog_categories',
  {
    id: entityId(),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 240 }).notNull(),
    description: text('description'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex('blog_categories_slug_uq').on(table.slug)],
);

export const blogPosts = pgTable(
  'blog_posts',
  {
    id: entityId(),
    categoryId: varchar('category_id', { length: 32 }).references(() => blogCategories.id, {
      onDelete: 'restrict',
    }),
    authorUserId: varchar('author_user_id', { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    coverMediaId: varchar('cover_media_id', { length: 32 }).references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    title: varchar('title', { length: 240 }).notNull(),
    slug: varchar('slug', { length: 240 }).notNull(),
    excerpt: text('excerpt'),
    content: jsonObject('content').notNull(),
    seoTitle: varchar('seo_title', { length: 240 }),
    seoDescription: varchar('seo_description', { length: 500 }),
    status: varchar('status', { length: 20 }).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('blog_posts_slug_uq').on(table.slug),
    index('blog_posts_status_published_idx').on(table.status, table.publishedAt.desc()),
    index('blog_posts_category_status_idx').on(table.categoryId, table.status),
    check('blog_posts_status_ck', sql`${table.status} IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')`),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: entityId(),
    actorUserId: varchar('actor_user_id', { length: 32 }).references(() => users.id, {
      onDelete: 'restrict',
    }),
    action: varchar('action', { length: 120 }).notNull(),
    resourceType: varchar('resource_type', { length: 80 }).notNull(),
    resourceId: varchar('resource_id', { length: 32 }).notNull(),
    requestId: varchar('request_id', { length: 120 }),
    details: jsonObject('details').notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    index('audit_logs_resource_created_idx').on(
      table.resourceType,
      table.resourceId,
      table.createdAt.desc(),
    ),
    index('audit_logs_actor_created_idx').on(table.actorUserId, table.createdAt.desc()),
    index('audit_logs_request_idx').on(table.requestId),
  ],
);

export const idempotencyRecords = pgTable(
  'idempotency_records',
  {
    id: entityId(),
    scope: varchar('scope', { length: 160 }).notNull(),
    key: varchar('key', { length: 160 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonValue('response_body'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('idempotency_records_scope_key_uq').on(table.scope, table.key),
    index('idempotency_records_expires_idx').on(table.expiresAt),
    check(
      'idempotency_records_status_ck',
      sql`${table.status} IN ('PROCESSING', 'COMPLETED', 'FAILED')`,
    ),
  ],
);

export const integrationEvents = pgTable(
  'integration_events',
  {
    id: entityId(),
    provider: varchar('provider', { length: 60 }).notNull(),
    eventId: varchar('event_id', { length: 200 }).notNull(),
    eventType: varchar('event_type', { length: 120 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    payload: jsonValue('payload'),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }),
    lastError: text('last_error'),
  },
  (table) => [
    uniqueIndex('integration_events_provider_event_uq').on(table.provider, table.eventId),
    index('integration_events_status_received_idx').on(table.status, table.receivedAt),
    index('integration_events_provider_received_idx').on(table.provider, table.receivedAt.desc()),
    check(
      'integration_events_status_ck',
      sql`${table.status} IN ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED')`,
    ),
  ],
);
