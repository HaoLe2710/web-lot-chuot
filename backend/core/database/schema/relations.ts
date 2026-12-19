import { relations } from 'drizzle-orm';
import {
  auditLogs,
  authActionTokens,
  blogCategories,
  blogPosts,
  cartItems,
  carts,
  categories,
  inventoryItems,
  mediaAssets,
  orderItems,
  orders,
  paymentEvents,
  payments,
  permissions,
  productCategories,
  productMedia,
  productMetadata,
  productTypes,
  productVariants,
  products,
  productionJobs,
  refreshTokens,
  rolePermissions,
  roles,
  stockMovements,
  stockReservations,
  shipmentEvents,
  shipments,
  userAuthProviders,
  userCredentials,
  userRoles,
  users,
} from './tables.js';

export const usersRelations = relations(users, ({ many, one }) => ({
  credentials: one(userCredentials),
  authProviders: many(userAuthProviders),
  refreshTokens: many(refreshTokens),
  actionTokens: many(authActionTokens),
  userRoles: many(userRoles, { relationName: 'user_role' }),
  assignedRoles: many(userRoles, { relationName: 'user_role_assigned_by' }),
  carts: many(carts),
  orders: many(orders),
  ownedMedia: many(mediaAssets),
  confirmedPayments: many(payments, { relationName: 'payment_confirmer' }),
  stockMovements: many(stockMovements),
  approvedProductionJobs: many(productionJobs),
  blogPosts: many(blogPosts),
  auditLogs: many(auditLogs),
}));

export const userCredentialsRelations = relations(userCredentials, ({ one }) => ({
  user: one(users, { fields: [userCredentials.userId], references: [users.id] }),
}));

export const userAuthProvidersRelations = relations(userAuthProviders, ({ one }) => ({
  user: one(users, { fields: [userAuthProviders.userId], references: [users.id] }),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
  replacedBy: one(refreshTokens, {
    fields: [refreshTokens.replacedById],
    references: [refreshTokens.id],
    relationName: 'refresh_token_replacement',
  }),
}));

export const authActionTokensRelations = relations(authActionTokens, ({ one }) => ({
  user: one(users, { fields: [authActionTokens.userId], references: [users.id] }),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(userRoles, { relationName: 'user_role' }),
  permissions: many(rolePermissions),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  roles: many(rolePermissions),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, {
    fields: [userRoles.userId],
    references: [users.id],
    relationName: 'user_role',
  }),
  role: one(roles, { fields: [userRoles.roleId], references: [roles.id] }),
  assignedByUser: one(users, {
    fields: [userRoles.assignedBy],
    references: [users.id],
    relationName: 'user_role_assigned_by',
  }),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, { fields: [rolePermissions.roleId], references: [roles.id] }),
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id],
  }),
}));

export const mediaAssetsRelations = relations(mediaAssets, ({ many, one }) => ({
  owner: one(users, { fields: [mediaAssets.ownerUserId], references: [users.id] }),
  productArtwork: many(products, { relationName: 'product_base_artwork' }),
  variantArtwork: many(productVariants, { relationName: 'variant_artwork' }),
  productMedia: many(productMedia),
  sourceCartItems: many(cartItems, { relationName: 'cart_item_source_media' }),
  previewCartItems: many(cartItems, { relationName: 'cart_item_preview_media' }),
  sourceOrderItems: many(orderItems, { relationName: 'order_item_source_media' }),
  previewOrderItems: many(orderItems, { relationName: 'order_item_preview_media' }),
  productionOutputs: many(productionJobs),
  blogCovers: many(blogPosts, { relationName: 'blog_cover_media' }),
}));

export const productTypesRelations = relations(productTypes, ({ many }) => ({
  products: many(products),
}));

export const productMetadataRelations = relations(productMetadata, () => ({}));

export const productsRelations = relations(products, ({ many, one }) => ({
  productType: one(productTypes, {
    fields: [products.productTypeId],
    references: [productTypes.id],
  }),
  baseArtwork: one(mediaAssets, {
    fields: [products.baseArtworkMediaId],
    references: [mediaAssets.id],
    relationName: 'product_base_artwork',
  }),
  variants: many(productVariants),
  categories: many(productCategories),
  media: many(productMedia),
}));

export const productVariantsRelations = relations(productVariants, ({ many, one }) => ({
  product: one(products, { fields: [productVariants.productId], references: [products.id] }),
  inventoryItem: one(inventoryItems, {
    fields: [productVariants.inventoryItemId],
    references: [inventoryItems.id],
  }),
  artwork: one(mediaAssets, {
    fields: [productVariants.artworkMediaId],
    references: [mediaAssets.id],
    relationName: 'variant_artwork',
  }),
  media: many(productMedia),
  cartItems: many(cartItems),
  orderItems: many(orderItems),
}));

export const categoriesRelations = relations(categories, ({ many, one }) => ({
  parent: one(categories, {
    fields: [categories.parentId],
    references: [categories.id],
    relationName: 'category_parent',
  }),
  children: many(categories, { relationName: 'category_parent' }),
  products: many(productCategories),
}));

export const productCategoriesRelations = relations(productCategories, ({ one }) => ({
  product: one(products, {
    fields: [productCategories.productId],
    references: [products.id],
  }),
  category: one(categories, {
    fields: [productCategories.categoryId],
    references: [categories.id],
  }),
}));

export const productMediaRelations = relations(productMedia, ({ one }) => ({
  product: one(products, { fields: [productMedia.productId], references: [products.id] }),
  variant: one(productVariants, {
    fields: [productMedia.productId, productMedia.variantId],
    references: [productVariants.productId, productVariants.id],
  }),
  media: one(mediaAssets, { fields: [productMedia.mediaId], references: [mediaAssets.id] }),
}));

export const inventoryItemsRelations = relations(inventoryItems, ({ many }) => ({
  variants: many(productVariants),
  reservations: many(stockReservations),
  movements: many(stockMovements),
}));

export const cartsRelations = relations(carts, ({ many, one }) => ({
  user: one(users, { fields: [carts.userId], references: [users.id] }),
  items: many(cartItems),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, { fields: [cartItems.cartId], references: [carts.id] }),
  variant: one(productVariants, {
    fields: [cartItems.variantId],
    references: [productVariants.id],
  }),
  sourceMedia: one(mediaAssets, {
    fields: [cartItems.sourceMediaId],
    references: [mediaAssets.id],
    relationName: 'cart_item_source_media',
  }),
  previewMedia: one(mediaAssets, {
    fields: [cartItems.previewMediaId],
    references: [mediaAssets.id],
    relationName: 'cart_item_preview_media',
  }),
}));

export const ordersRelations = relations(orders, ({ many, one }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  items: many(orderItems),
  payments: many(payments),
  shipments: many(shipments),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  variant: one(productVariants, {
    fields: [orderItems.variantId],
    references: [productVariants.id],
  }),
  sourceMedia: one(mediaAssets, {
    fields: [orderItems.sourceMediaId],
    references: [mediaAssets.id],
    relationName: 'order_item_source_media',
  }),
  previewMedia: one(mediaAssets, {
    fields: [orderItems.previewMediaId],
    references: [mediaAssets.id],
    relationName: 'order_item_preview_media',
  }),
  reservation: one(stockReservations),
  productionJob: one(productionJobs),
}));

export const paymentsRelations = relations(payments, ({ many, one }) => ({
  order: one(orders, { fields: [payments.orderId], references: [orders.id] }),
  events: many(paymentEvents),
  confirmedBy: one(users, {
    fields: [payments.confirmedBy],
    references: [users.id],
    relationName: 'payment_confirmer',
  }),
}));

export const paymentEventsRelations = relations(paymentEvents, ({ one }) => ({
  payment: one(payments, { fields: [paymentEvents.paymentId], references: [payments.id] }),
  actor: one(users, { fields: [paymentEvents.actorUserId], references: [users.id] }),
}));

export const shipmentsRelations = relations(shipments, ({ many, one }) => ({
  order: one(orders, { fields: [shipments.orderId], references: [orders.id] }),
  events: many(shipmentEvents),
}));

export const shipmentEventsRelations = relations(shipmentEvents, ({ one }) => ({
  shipment: one(shipments, { fields: [shipmentEvents.shipmentId], references: [shipments.id] }),
  actor: one(users, { fields: [shipmentEvents.actorUserId], references: [users.id] }),
}));

export const stockReservationsRelations = relations(stockReservations, ({ one }) => ({
  orderItem: one(orderItems, {
    fields: [stockReservations.orderItemId],
    references: [orderItems.id],
  }),
  inventoryItem: one(inventoryItems, {
    fields: [stockReservations.inventoryItemId],
    references: [inventoryItems.id],
  }),
}));

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  inventoryItem: one(inventoryItems, {
    fields: [stockMovements.inventoryItemId],
    references: [inventoryItems.id],
  }),
  actor: one(users, { fields: [stockMovements.actorUserId], references: [users.id] }),
}));

export const productionJobsRelations = relations(productionJobs, ({ one }) => ({
  orderItem: one(orderItems, {
    fields: [productionJobs.orderItemId],
    references: [orderItems.id],
  }),
  outputMedia: one(mediaAssets, {
    fields: [productionJobs.outputMediaId],
    references: [mediaAssets.id],
  }),
  approver: one(users, {
    fields: [productionJobs.approvedBy],
    references: [users.id],
  }),
}));

export const blogCategoriesRelations = relations(blogCategories, ({ many }) => ({
  posts: many(blogPosts),
}));

export const blogPostsRelations = relations(blogPosts, ({ one }) => ({
  category: one(blogCategories, {
    fields: [blogPosts.categoryId],
    references: [blogCategories.id],
  }),
  author: one(users, { fields: [blogPosts.authorUserId], references: [users.id] }),
  coverMedia: one(mediaAssets, {
    fields: [blogPosts.coverMediaId],
    references: [mediaAssets.id],
    relationName: 'blog_cover_media',
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, { fields: [auditLogs.actorUserId], references: [users.id] }),
}));
