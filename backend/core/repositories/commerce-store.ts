import type {
  auditLogs,
  cartItems,
  carts,
  idempotencyRecords,
  orderItems,
  orders,
  payments,
  stockReservations,
} from '../database/schema/tables.js';
import type { JsonObject } from '../database/schema/shared.js';
import type { InventoryStore } from './inventory-store.js';

export type CartRow = typeof carts.$inferSelect;
export type CartItemRow = typeof cartItems.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type PaymentRow = typeof payments.$inferSelect;
export type ReservationRow = typeof stockReservations.$inferSelect;
export type IdempotencyRecordRow = typeof idempotencyRecords.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;

export interface CartSaleLine {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  productStatus: string;
  productTypeId: string;
  productTypeName: string;
  productTypeCode: string;
  productTypeActive: boolean;
  optionConfig: JsonObject;
  variantSku: string;
  variantOptionValues: JsonObject;
  variantPrice: string;
  variantCurrency: string;
  variantStatus: string;
  variantInventoryItemId: string | null;
  inventoryItemName: string | null;
  inventoryItemCode: string | null;
  inventorySpecifications: JsonObject | null;
  inventoryUnit: string | null;
  inventoryStatus: string | null;
  onHandQty: number | null;
  reservedQty: number | null;
  artworkMediaId: string | null;
}

export interface PublicProductMediaCandidate {
  productId: string;
  variantId: string | null;
  mediaId: string;
  storageKey: string;
  isPrimary: boolean;
  sortOrder: number;
}

export interface CreateOrderInput {
  orderNumber: string;
  userId: string | null;
  guestAccessTokenHash: string | null;
  status: 'PENDING';
  contactInfo: JsonObject;
  shippingAddress: JsonObject;
  currency: 'VND';
  subtotalAmount: string;
  discountAmount: string;
  shippingFee: string;
  taxAmount: string;
  totalAmount: string;
  paymentDueAt: Date | null;
}

export interface CreateOrderItemInput {
  orderId: string;
  variantId: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  productSnapshot: JsonObject;
  customization: JsonObject | null;
  sourceMediaId: string | null;
  previewMediaId: string | null;
}

export interface AdminOrderQuery {
  page: number;
  pageSize: number;
  search?: string;
  customerSearch?: string;
  status?: OrderRow['status'];
  paymentStatus?: PaymentRow['status'];
  paymentMethod?: PaymentRow['method'];
  createdFrom?: Date;
  createdTo?: Date;
  sort: 'createdAt' | '-createdAt' | 'orderNumber' | '-orderNumber' | 'total' | '-total';
}

export interface CommerceTransaction {
  commerce: CommerceStore;
  inventory: InventoryStore;
}

export interface CommerceStore {
  transaction<T>(work: (transaction: CommerceTransaction) => Promise<T>): Promise<T>;

  findActiveGuestCart(tokenHash: string, lock?: boolean): Promise<CartRow | null>;
  createGuestCart(tokenHash: string): Promise<CartRow>;
  getCart(id: string, lock?: boolean): Promise<CartRow | null>;
  listCartItems(cartId: string, lock?: boolean): Promise<CartItemRow[]>;
  listCartSaleLines(variantIds: string[]): Promise<CartSaleLine[]>;
  listPublicProductMedia(productIds: string[], variantIds: string[]): Promise<PublicProductMediaCandidate[]>;
  findMergeableCartItems(cartId: string, variantId: string, lock?: boolean): Promise<CartItemRow[]>;
  createCartItem(cartId: string, variantId: string, quantity: number): Promise<CartItemRow>;
  touchCart(cartId: string): Promise<void>;
  updateCartItemQuantity(cartId: string, itemId: string, quantity: number): Promise<CartItemRow | null>;
  removeCartItem(cartId: string, itemId: string): Promise<boolean>;
  clearCartItems(cartId: string): Promise<void>;
  setCartStatus(cartId: string, status: CartRow['status']): Promise<CartRow | null>;

  variantProductIds(variantIds: string[]): Promise<Array<{ variantId: string; productId: string }>>;
  lockProducts(ids: string[]): Promise<void>;
  lockVariants(ids: string[]): Promise<void>;

  findIdempotencyRecord(scope: string, key: string, lock?: boolean): Promise<IdempotencyRecordRow | null>;
  createIdempotencyRecord(input: Pick<IdempotencyRecordRow, 'scope' | 'key' | 'requestHash' | 'status' | 'responseStatus' | 'responseBody' | 'expiresAt'>): Promise<IdempotencyRecordRow>;
  completeIdempotencyRecord(scope: string, key: string, responseStatus: number, responseBody: JsonObject): Promise<void>;

  createOrder(input: CreateOrderInput): Promise<OrderRow>;
  createOrderItem(input: CreateOrderItemInput): Promise<OrderItemRow>;
  createPayment(input: Pick<PaymentRow, 'orderId' | 'method' | 'provider' | 'status' | 'amount' | 'currency' | 'expiresAt'>): Promise<PaymentRow>;
  getOrder(id: string, lock?: boolean): Promise<OrderRow | null>;
  getOrderByNumberForGuest(orderNumber: string, tokenHash: string): Promise<OrderRow | null>;
  listOrders(query: AdminOrderQuery): Promise<{ items: OrderRow[]; total: number }>;
  listOrderItems(orderIds: string[]): Promise<OrderItemRow[]>;
  listPayments(orderIds: string[]): Promise<PaymentRow[]>;
  listReservations(orderId: string, lock?: boolean): Promise<ReservationRow[]>;
  listAuditHistory(orderId: string): Promise<Array<{ log: AuditLogRow; actor: { id: string; email: string; displayName: string | null } | null }>>;
  createAuditLog(input: Pick<AuditLogRow, 'actorUserId' | 'action' | 'resourceType' | 'resourceId' | 'requestId' | 'details'>): Promise<AuditLogRow>;
  transitionOrder(id: string, input: Partial<Pick<OrderRow, 'status' | 'confirmedAt' | 'shippedAt' | 'completedAt' | 'cancelledAt' | 'cancellationReason'>>): Promise<OrderRow | null>;
}
