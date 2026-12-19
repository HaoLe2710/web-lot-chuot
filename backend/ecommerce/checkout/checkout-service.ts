import { createHash, randomBytes } from 'node:crypto';
import type { CommerceStore, CreateOrderInput, CartSaleLine, OrderRow, PaymentSummaryRow } from '../../core/repositories/commerce-store.js';
import type { JsonObject } from '../../core/database/schema/shared.js';
import { DomainError } from '../../core/shared/domain-error.js';
import { addMoneyMinorUnits, formatMoneyMinorUnits, multiplyMoneyMinorUnits, parseMoneyMinorUnits, parseVndDong } from '../../core/shared/money.js';
import type { InventoryService } from '../inventory/inventory-service.js';
import type { CartService, CartView } from '../cart/cart-service.js';
import type { PaymentProvider } from '../payments/payment-provider.js';

const IDEMPOTENCY_EXPIRY = new Date('9999-12-31T23:59:59.999Z');

export interface CheckoutPolicy {
  codEnabled: boolean;
  mockPaymentEnabled?: boolean;
  flatShippingFeeVnd: string | null;
  taxAmountVnd: string | null;
  cancellationEnabled: boolean;
}

export interface CheckoutContact {
  recipientName: string;
  phone: string;
  email?: string;
}

export interface CheckoutAddress {
  line1: string;
  ward: string;
  district: string;
  province: string;
  postalCode?: string;
  country: 'VN';
}

export interface CreateGuestOrderInput {
  cartId: string;
  quoteVersion: string;
  paymentMethod: 'COD' | 'MOCK_PAYMENT';
  contact: CheckoutContact;
  shippingAddress: CheckoutAddress;
}

export interface CheckoutQuote {
  cartId: string;
  quoteVersion: string;
  canCheckout: boolean;
  currency: 'VND';
  subtotalAmount: string | null;
  discountAmount: string;
  shippingFee: string | null;
  taxAmount: string | null;
  totalAmount: string | null;
  paymentMethods: Array<'COD' | 'MOCK_PAYMENT'>;
  blockers: Array<{ code: string; message: string }>;
  items: Array<{
    itemId: string;
    productName: string;
    variantSku: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    availability: CartView['items'][number]['availability'];
  }>;
}

export interface CheckoutResult {
  id: string;
  orderNumber: string;
  status: string;
  currency: string;
  totalAmount: string;
  payment: {
    id: string;
    method: string;
    status: string;
    provider: string | null;
    transactionReference: string | null;
    amount: string;
    currency: string;
  } | null;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function domain(status: number, code: string, title: string, message: string): DomainError {
  return new DomainError(status, code, title, message);
}

function blocker(code: string, message: string) {
  return { code, message };
}

function validateTokenHash(tokenHash: string): void {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) {
    throw domain(401, 'GUEST_CART_TOKEN_INVALID', 'Unauthorized', 'A valid guest cart session is required.');
  }
}

function lineSaleBlocker(view: CartView): Array<{ code: string; message: string }> {
  return view.validationIssues.map(({ code, message }) => blocker(code, message));
}

export function buildQuote(cart: CartView, policy: CheckoutPolicy): CheckoutQuote {
  const blockers = lineSaleBlocker(cart);
  if (cart.items.length === 0) blockers.push(blocker('CART_EMPTY', 'Giỏ hàng chưa có sản phẩm.'));
  const paymentMethods: Array<'COD' | 'MOCK_PAYMENT'> = [];
  if (policy.codEnabled) paymentMethods.push('COD');
  if (policy.mockPaymentEnabled === true) paymentMethods.push('MOCK_PAYMENT');
  if (policy.flatShippingFeeVnd === null) blockers.push(blocker('SHIPPING_POLICY_UNCONFIGURED', 'Chưa cấu hình phí vận chuyển.'));
  if (policy.taxAmountVnd === null) blockers.push(blocker('TAX_POLICY_UNCONFIGURED', 'Chưa cấu hình cách tính thuế.'));

  let subtotalAmount: string | null = cart.estimatedSubtotal;
  let shippingFee: string | null = null;
  let taxAmount: string | null = null;
  let totalAmount: string | null = null;
  if (subtotalAmount !== null && policy.flatShippingFeeVnd !== null && policy.taxAmountVnd !== null) {
    try {
      const subtotal = parseMoneyMinorUnits(subtotalAmount);
      const shipping = parseMoneyMinorUnits(policy.flatShippingFeeVnd);
      const tax = parseMoneyMinorUnits(policy.taxAmountVnd);
      const total = addMoneyMinorUnits(addMoneyMinorUnits(subtotal, shipping), tax);
      shippingFee = formatMoneyMinorUnits(shipping);
      taxAmount = formatMoneyMinorUnits(tax);
      totalAmount = formatMoneyMinorUnits(total);
      if (total <= 0n) blockers.push(blocker('INVALID_ORDER_AMOUNT', 'Đơn hàng cần có tổng tiền lớn hơn 0.'));
    } catch {
      subtotalAmount = null;
      blockers.push(blocker('PRICE_UNAVAILABLE', 'Không thể tính giá chính xác cho giỏ hàng hiện tại.'));
    }
  }
  if (policy.mockPaymentEnabled === true && paymentMethods.includes('MOCK_PAYMENT') && totalAmount !== null) {
    try {
      parseVndDong(totalAmount);
    } catch {
      paymentMethods.splice(paymentMethods.indexOf('MOCK_PAYMENT'), 1);
    }
  }
  if (paymentMethods.length === 0) blockers.push(blocker('PAYMENT_METHODS_UNAVAILABLE', 'Chưa có phương thức thanh toán được bật cho tổng tiền hiện tại.'));
  const quotePayload = {
    cartId: cart.id,
    updatedAt: cart.updatedAt,
    items: cart.items.map(({ id, quantity, currentUnitPrice, availability }) => ({ id, quantity, currentUnitPrice, availability })),
    shippingFee,
    taxAmount,
    paymentMethods,
  };
  const quoteVersion = sha256(stableJson(quotePayload));
  return {
    cartId: cart.id,
    quoteVersion,
    canCheckout: blockers.length === 0 && totalAmount !== null,
    currency: 'VND',
    subtotalAmount,
    discountAmount: '0.00',
    shippingFee,
    taxAmount,
    totalAmount,
    paymentMethods,
    blockers: [...new Map(blockers.map((item) => [item.code, item])).values()],
    items: cart.items.flatMap((item) => item.product && item.variant && item.currentUnitPrice !== null && item.lineTotal !== null
      ? [{
          itemId: item.id,
          productName: item.product.name,
          variantSku: item.variant.sku,
          quantity: item.quantity,
          unitPrice: item.currentUnitPrice,
          lineTotal: item.lineTotal,
          availability: item.availability,
        }]
      : []),
  };
}

function paymentSummary(payment: PaymentSummaryRow | null) {
  return payment ? {
    id: payment.id,
    method: payment.method,
    status: payment.status,
    provider: payment.provider,
    transactionReference: payment.providerReference,
    amount: payment.amount,
    currency: payment.currency.trim(),
  } : null;
}

function orderResult(order: OrderRow, payment: PaymentSummaryRow | null): CheckoutResult {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    currency: order.currency.trim(),
    totalAmount: order.totalAmount,
    payment: paymentSummary(payment),
  };
}

function orderNumber(): string {
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  return `ORD-${date}-${randomBytes(6).toString('hex').toUpperCase()}`;
}

function snapshot(line: CartSaleLine, cartItem: CartView['items'][number] | undefined, unitPrice: string, quantity: number, lineTotal: string): JsonObject {
  return {
    schemaVersion: 1,
    product: {
      id: line.productId,
      name: line.productName,
      slug: line.productSlug,
      productType: { id: line.productTypeId, name: line.productTypeName, code: line.productTypeCode },
    },
    variant: {
      id: line.variantId,
      sku: line.variantSku,
      optionValues: line.variantOptionValues,
      optionLabels: cartItem?.variant?.options.map(({ code, label, value }) => ({ code, label, value })) ?? [],
      inventoryItemId: line.variantInventoryItemId,
      inventoryItemName: line.inventoryItemName,
      inventoryItemCode: line.inventoryItemCode,
      inventorySpecifications: line.inventorySpecifications,
      inventoryUnit: line.inventoryUnit,
      artworkMediaId: line.artworkMediaId,
    },
    publicThumbnailMediaId: cartItem?.thumbnail?.mediaId ?? null,
    publicThumbnailUrl: cartItem?.thumbnail?.url ?? null,
    sale: { currency: line.variantCurrency.trim(), unitPrice, quantity, lineTotal },
  };
}

export class CheckoutService {
  constructor(
    private readonly store: CommerceStore,
    private readonly cartService: CartService,
    private readonly inventory: InventoryService,
    private readonly policy: CheckoutPolicy,
    private readonly paymentProvider?: PaymentProvider,
  ) {}

  async quoteGuestCart(tokenHash: string, cartId: string): Promise<CheckoutQuote> {
    validateTokenHash(tokenHash);
    const cart = await this.store.findActiveGuestCart(tokenHash);
    if (!cart || cart.id !== cartId) throw domain(404, 'CART_NOT_FOUND', 'Not Found', 'The active cart was not found.');
    return buildQuote(await this.cartService.buildView(this.store, cart, tokenHash), this.policy);
  }

  async createGuestOrder(tokenHash: string, input: CreateGuestOrderInput, idempotencyKey: string): Promise<CheckoutResult> {
    validateTokenHash(tokenHash);
    if (!/^[A-Za-z0-9._:-]{8,160}$/.test(idempotencyKey)) {
      throw domain(400, 'IDEMPOTENCY_KEY_INVALID', 'Bad Request', 'Idempotency-Key must be 8 to 160 safe characters.');
    }
    if ((!this.policy.codEnabled && this.policy.mockPaymentEnabled !== true) || this.policy.flatShippingFeeVnd === null || this.policy.taxAmountVnd === null) {
      throw domain(503, 'CHECKOUT_UNAVAILABLE', 'Service Unavailable', 'Checkout is not configured for an approved payment, shipping, and tax policy.');
    }
    if (input.paymentMethod === 'COD' && !this.policy.codEnabled) {
      throw domain(409, 'PAYMENT_METHOD_UNSUPPORTED', 'Conflict', 'This payment method is not currently supported.');
    }
    if (input.paymentMethod === 'MOCK_PAYMENT' && this.policy.mockPaymentEnabled !== true) {
      throw domain(409, 'PAYMENT_METHOD_UNSUPPORTED', 'Conflict', 'This payment method is not currently supported.');
    }
    const paymentProvider = this.paymentProvider;

    const scope = `checkout:${input.cartId}:${tokenHash}`;
    const requestHash = sha256(stableJson(input));
    try {
      return await this.store.transaction(async ({ commerce, inventory }) => {
        const previous = await commerce.findIdempotencyRecord(scope, idempotencyKey, true);
        if (previous) return this.replay(commerce, previous, requestHash, tokenHash);
        await commerce.createIdempotencyRecord({
          scope,
          key: idempotencyKey,
          requestHash,
          status: 'PROCESSING',
          responseStatus: null,
          responseBody: null,
          expiresAt: IDEMPOTENCY_EXPIRY,
        });

        const cart = await commerce.getCart(input.cartId, true);
        if (!cart || cart.guestTokenHash !== tokenHash) throw domain(404, 'CART_NOT_FOUND', 'Not Found', 'The active cart was not found.');
        if (cart.status !== 'ACTIVE') throw domain(409, 'CART_ALREADY_CHECKED_OUT', 'Conflict', 'This cart has already been checked out.');
        const items = await commerce.listCartItems(cart.id, true);
        if (items.length === 0) throw domain(409, 'CART_EMPTY', 'Conflict', 'Add a product before placing an order.');
        if (items.some((item) => item.customization !== null || item.sourceMediaId !== null || item.previewMediaId !== null)) {
          throw domain(409, 'CUSTOMIZATION_NOT_SUPPORTED', 'Conflict', 'Customized items cannot be checked out until the customization workflow is approved.');
        }

        const variantIds = [...new Set(items.map(({ variantId }) => variantId))].sort();
        const variantProducts = await commerce.variantProductIds(variantIds);
        if (variantProducts.length !== variantIds.length) throw domain(409, 'VARIANT_NOT_AVAILABLE', 'Conflict', 'A cart variant is no longer available.');
        await commerce.lockProducts([...new Set(variantProducts.map(({ productId }) => productId))].sort());
        await commerce.lockVariants(variantIds);
        const sales = await commerce.listCartSaleLines(variantIds);
        const saleByVariant = new Map(sales.map((sale) => [sale.variantId, sale]));
        const inventoryIds = [...new Set(sales.flatMap((sale) => sale.variantInventoryItemId ? [sale.variantInventoryItemId] : []))].sort();
        for (const id of inventoryIds) await inventory.getItem(id, true);

        const view = await this.cartService.buildView(commerce, cart, tokenHash);
        const quote = buildQuote(view, this.policy);
        if (quote.quoteVersion !== input.quoteVersion) {
          throw domain(409, 'PRICING_CHANGED', 'Conflict', 'The cart or current pricing changed. Request a new quote and confirm it before checkout.');
        }
        if (!quote.canCheckout || quote.totalAmount === null || quote.subtotalAmount === null || quote.shippingFee === null || quote.taxAmount === null) {
          throw domain(409, 'CART_REQUIRES_CHANGES', 'Conflict', 'Resolve the cart issues shown before placing the order.');
        }
        if (!quote.paymentMethods.includes(input.paymentMethod)) {
          throw domain(409, 'PAYMENT_METHOD_UNSUPPORTED', 'Conflict', 'This payment method is not available for the current quote.');
        }

        const subtotalMinor = parseMoneyMinorUnits(quote.subtotalAmount);
        const totalMinor = parseMoneyMinorUnits(quote.totalAmount);
        const orderInput: CreateOrderInput = {
          orderNumber: orderNumber(),
          userId: null,
          guestAccessTokenHash: tokenHash,
          status: 'PENDING',
          contactInfo: {
            recipientName: input.contact.recipientName,
            phone: input.contact.phone,
            ...(input.contact.email ? { email: input.contact.email } : {}),
          },
          shippingAddress: {
            line1: input.shippingAddress.line1,
            ward: input.shippingAddress.ward,
            district: input.shippingAddress.district,
            province: input.shippingAddress.province,
            ...(input.shippingAddress.postalCode ? { postalCode: input.shippingAddress.postalCode } : {}),
            country: input.shippingAddress.country,
          },
          currency: 'VND',
          subtotalAmount: formatMoneyMinorUnits(subtotalMinor),
          discountAmount: '0.00',
          shippingFee: quote.shippingFee,
          taxAmount: quote.taxAmount,
          totalAmount: formatMoneyMinorUnits(totalMinor),
          paymentDueAt: null,
        };
        const order = await commerce.createOrder(orderInput);
        const cartItemById = new Map(view.items.map((item) => [item.id, item]));
        for (const item of items) {
          const line = saleByVariant.get(item.variantId);
          if (!line) throw domain(409, 'VARIANT_NOT_AVAILABLE', 'Conflict', 'A cart variant is no longer available.');
          const unitMinor = parseMoneyMinorUnits(line.variantPrice);
          const lineMinor = multiplyMoneyMinorUnits(unitMinor, item.quantity);
          const unitPrice = formatMoneyMinorUnits(unitMinor);
          const lineTotal = formatMoneyMinorUnits(lineMinor);
          const orderItem = await commerce.createOrderItem({
            orderId: order.id,
            variantId: line.variantId,
            quantity: item.quantity,
            unitPrice,
            lineTotal,
            productSnapshot: snapshot(line, cartItemById.get(item.id), unitPrice, item.quantity, lineTotal),
            customization: null,
            sourceMediaId: null,
            previewMediaId: null,
          });
          const reservation = await this.inventory.reserveForOrderItemInTransaction(inventory, orderItem.id, null);
          await commerce.createAuditLog({
            actorUserId: null,
            action: 'order.reservation_held',
            resourceType: 'order',
            resourceId: order.id,
            requestId: null,
            details: { reservationId: reservation.id, orderItemId: orderItem.id, quantity: reservation.quantity, status: reservation.status },
          });
        }
        const paymentInput = {
          orderId: order.id,
          method: input.paymentMethod,
          provider: null as string | null,
          status: 'PENDING',
          amount: order.totalAmount,
          currency: order.currency,
          expiresAt: null,
        };
        let payment: PaymentSummaryRow;
        if (input.paymentMethod === 'MOCK_PAYMENT') {
          if (!paymentProvider) {
            throw domain(503, 'MOCK_PAYMENT_UNAVAILABLE', 'Service Unavailable', 'Mock payment has not been composed for this environment.');
          }
          let amountMinorUnits: string;
          try {
            amountMinorUnits = parseVndDong(order.totalAmount).toString();
          } catch {
            throw domain(409, 'PAYMENT_AMOUNT_UNSUPPORTED', 'Conflict', 'Mock Payment accepts whole VND đồng amounts only.');
          }
          const transaction = await paymentProvider.createTransaction({
            orderId: order.id,
            amountMinorUnits,
            currency: 'VND',
            idempotencyKey,
          });
          payment = await commerce.createPayment({
            ...paymentInput,
            provider: transaction.provider,
            providerReference: transaction.providerReference,
            idempotencyKey,
            amountMinorUnits,
          });
        } else {
          payment = await commerce.createPayment(paymentInput);
        }
        await commerce.setCartStatus(cart.id, 'CHECKED_OUT');
        await commerce.createAuditLog({
          actorUserId: null,
          action: 'order.created',
          resourceType: 'order',
          resourceId: order.id,
          requestId: null,
          details: { status: order.status, paymentStatus: payment.status, itemCount: items.length, totalAmount: order.totalAmount, currency: order.currency },
        });
        const result = orderResult(order, payment);
        await commerce.completeIdempotencyRecord(scope, idempotencyKey, 201, { orderId: order.id });
        return result;
      });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const previous = await this.store.findIdempotencyRecord(scope, idempotencyKey);
      if (!previous) throw domain(409, 'CHECKOUT_CONFLICT', 'Conflict', 'The cart changed during checkout. Request a fresh quote and retry.');
      return this.replay(this.store, previous, requestHash, tokenHash);
    }
  }

  async options(): Promise<{ checkoutAvailable: boolean; paymentMethods: Array<{ code: 'COD' | 'MOCK_PAYMENT'; label: string }> }> {
    const enabled = (this.policy.codEnabled || this.policy.mockPaymentEnabled === true) &&
      this.policy.flatShippingFeeVnd !== null && this.policy.taxAmountVnd !== null;
    const paymentMethods: Array<{ code: 'COD' | 'MOCK_PAYMENT'; label: string }> = [];
    if (enabled && this.policy.codEnabled) paymentMethods.push({ code: 'COD', label: 'Thanh toán khi nhận hàng' });
    if (enabled && this.policy.mockPaymentEnabled === true) paymentMethods.push({ code: 'MOCK_PAYMENT', label: 'Mock Payment (Dev)' });
    return { checkoutAvailable: paymentMethods.length > 0, paymentMethods };
  }

  private async replay(
    commerce: CommerceStore,
    previous: NonNullable<Awaited<ReturnType<CommerceStore['findIdempotencyRecord']>>>,
    requestHash: string,
    tokenHash: string,
  ): Promise<CheckoutResult> {
    if (previous.requestHash !== requestHash) {
      throw domain(409, 'IDEMPOTENCY_KEY_REUSED', 'Conflict', 'Idempotency-Key was already used for a different checkout request.');
    }
    if (previous.status !== 'COMPLETED') {
      throw domain(409, 'IDEMPOTENCY_IN_PROGRESS', 'Conflict', 'A checkout using this key is still being processed. Retry with the same key shortly.');
    }
    const response = objectValue(previous.responseBody);
    const orderId = response?.orderId;
    if (typeof orderId !== 'string') throw new Error('Completed checkout idempotency record has no order reference.');
    const order = await commerce.getOrder(orderId);
    if (!order || order.guestAccessTokenHash !== tokenHash) {
      throw domain(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    }
    const payment = (await commerce.listPayments([order.id]))[0] ?? null;
    return orderResult(order, payment);
  }
}
