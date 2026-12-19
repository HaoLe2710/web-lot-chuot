import { Type } from '@sinclair/typebox';
import { ProblemSchema } from '../catalog/contracts.js';

// These values are already validated JSON objects at the domain boundary. An
// inline recursive TypeBox schema here creates duplicate generated `$ref` IDs
// when repeated in Fastify response schemas, so expose the JSON value shape as
// an open object at the transport boundary.
const JsonObjectSchema = Type.Record(Type.String(), Type.Unknown());

export const CartAddItemSchema = Type.Object({
  variantId: Type.String({ minLength: 3, maxLength: 32 }),
  quantity: Type.Integer({ minimum: 1, maximum: 2_147_483_647 }),
}, { additionalProperties: false });

export const CartQuantitySchema = Type.Object({
  quantity: Type.Integer({ minimum: 1, maximum: 2_147_483_647 }),
}, { additionalProperties: false });

const CartIssueSchema = Type.Object({
  code: Type.String(),
  itemId: Type.Optional(Type.String()),
  message: Type.String(),
}, { additionalProperties: false });

export const CartViewSchema = Type.Object({
  id: Type.String(),
  status: Type.Literal('ACTIVE'),
  items: Type.Array(Type.Object({
    id: Type.String(),
    product: Type.Union([Type.Null(), Type.Object({ id: Type.String(), name: Type.String(), slug: Type.String() }, { additionalProperties: false })]),
    variant: Type.Union([Type.Null(), Type.Object({
      id: Type.String(), sku: Type.String(),
      options: Type.Array(Type.Object({ code: Type.String(), label: Type.String(), value: Type.String() }, { additionalProperties: false })),
    }, { additionalProperties: false })]),
    thumbnail: Type.Union([Type.Null(), Type.Object({ mediaId: Type.String(), url: Type.String({ format: 'uri' }) }, { additionalProperties: false })]),
    quantity: Type.Integer({ minimum: 1 }),
    currentUnitPrice: Type.Union([Type.String(), Type.Null()]),
    lineTotal: Type.Union([Type.String(), Type.Null()]),
    currency: Type.Union([Type.String(), Type.Null()]),
    availability: Type.Union([Type.Literal('AVAILABLE'), Type.Literal('INSUFFICIENT_STOCK'), Type.Literal('UNAVAILABLE')]),
    issues: Type.Array(CartIssueSchema),
  }, { additionalProperties: false })),
  currency: Type.Literal('VND'),
  estimatedSubtotal: Type.Union([Type.String(), Type.Null()]),
  validationIssues: Type.Array(CartIssueSchema),
  updatedAt: Type.String({ format: 'date-time' }),
}, { additionalProperties: false });

export const CartEnvelopeSchema = Type.Object({ data: CartViewSchema }, { additionalProperties: false });

export const CartIdBodySchema = Type.Object({ cartId: Type.String({ minLength: 3, maxLength: 32 }) }, { additionalProperties: false });

const VndAmountSchema = Type.Union([Type.String({ pattern: '^\\d{1,16}\\.\\d{2}$' }), Type.Null()]);
export const CheckoutQuoteSchema = Type.Object({
  cartId: Type.String(),
  quoteVersion: Type.String({ minLength: 64, maxLength: 64 }),
  canCheckout: Type.Boolean(),
  currency: Type.Literal('VND'),
  subtotalAmount: VndAmountSchema,
  discountAmount: Type.String(),
  shippingFee: VndAmountSchema,
  taxAmount: VndAmountSchema,
  totalAmount: VndAmountSchema,
  paymentMethods: Type.Array(Type.Union([Type.Literal('COD'), Type.Literal('MOCK_PAYMENT')])),
  blockers: Type.Array(Type.Object({ code: Type.String(), message: Type.String() }, { additionalProperties: false })),
  items: Type.Array(Type.Object({
    itemId: Type.String(), productName: Type.String(), variantSku: Type.String(), quantity: Type.Integer(),
    unitPrice: Type.String(), lineTotal: Type.String(),
    availability: Type.Union([Type.Literal('AVAILABLE'), Type.Literal('INSUFFICIENT_STOCK'), Type.Literal('UNAVAILABLE')]),
  }, { additionalProperties: false })),
}, { additionalProperties: false });

export const CheckoutOptionsSchema = Type.Object({
  checkoutAvailable: Type.Boolean(),
  paymentMethods: Type.Array(Type.Object({ code: Type.Union([Type.Literal('COD'), Type.Literal('MOCK_PAYMENT')]), label: Type.String() }, { additionalProperties: false })),
}, { additionalProperties: false });

export const CheckoutCreateSchema = Type.Object({
  cartId: Type.String({ minLength: 3, maxLength: 32 }),
  quoteVersion: Type.String({ minLength: 64, maxLength: 64 }),
  paymentMethod: Type.Union([Type.Literal('COD'), Type.Literal('MOCK_PAYMENT')]),
  contact: Type.Object({
    recipientName: Type.String({ minLength: 1, maxLength: 160 }),
    phone: Type.String({ minLength: 7, maxLength: 32 }),
    email: Type.Optional(Type.String({ format: 'email', maxLength: 320 })),
  }, { additionalProperties: false }),
  shippingAddress: Type.Object({
    line1: Type.String({ minLength: 1, maxLength: 240 }),
    ward: Type.String({ minLength: 1, maxLength: 120 }),
    district: Type.String({ minLength: 1, maxLength: 120 }),
    province: Type.String({ minLength: 1, maxLength: 120 }),
    postalCode: Type.Optional(Type.String({ maxLength: 24 })),
    country: Type.Literal('VN'),
  }, { additionalProperties: false }),
}, { additionalProperties: false });

export const CheckoutIdempotencyHeadersSchema = Type.Object({
  'idempotency-key': Type.String({ minLength: 8, maxLength: 160, pattern: '^[A-Za-z0-9._:-]+$' }),
}, { additionalProperties: true });

export const CheckoutResultSchema = Type.Object({
  id: Type.String(), orderNumber: Type.String(), status: Type.String(), currency: Type.String(), totalAmount: Type.String(),
  payment: Type.Union([Type.Null(), Type.Object({
    id: Type.String(), method: Type.String(), status: Type.String(), provider: Type.Union([Type.String(), Type.Null()]),
    transactionReference: Type.Union([Type.String(), Type.Null()]), amount: Type.String(), currency: Type.String(),
  }, { additionalProperties: false })]),
}, { additionalProperties: false });

const PaymentSummarySchema = Type.Object({
  method: Type.String(), status: Type.String(), amount: Type.String(), currency: Type.String(),
  paidAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
}, { additionalProperties: false });

const PaymentAttemptSchema = Type.Object({
  id: Type.String(), method: Type.String(), provider: Type.Union([Type.String(), Type.Null()]), status: Type.String(),
  amount: Type.String(), currency: Type.String(), transactionReference: Type.Union([Type.String(), Type.Null()]),
  paidAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
}, { additionalProperties: false });

export const GuestOrderLookupSchema = Type.Object({
  orderNumber: Type.String({ minLength: 8, maxLength: 64 }),
}, { additionalProperties: false });

export const GuestOrderEnvelopeSchema = Type.Object({
  data: Type.Object({
    id: Type.String(), orderNumber: Type.String(), status: Type.String(),
    contact: Type.Object({ recipientName: Type.Union([Type.String(), Type.Null()]), phone: Type.Union([Type.String(), Type.Null()]), email: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false }),
    shippingAddress: JsonObjectSchema,
    pricing: Type.Object({ currency: Type.String(), subtotalAmount: Type.String(), discountAmount: Type.String(), shippingFee: Type.String(), taxAmount: Type.String(), totalAmount: Type.String() }, { additionalProperties: false }),
    items: Type.Array(Type.Object({ productSnapshot: JsonObjectSchema, quantity: Type.Integer(), unitPrice: Type.String(), lineTotal: Type.String() }, { additionalProperties: false })),
    payments: Type.Array(PaymentSummarySchema),
    createdAt: Type.String({ format: 'date-time' }),
  }, { additionalProperties: false }),
}, { additionalProperties: false });

export const AdminOrderQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  search: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  customerSearch: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  status: Type.Optional(Type.Union([Type.Literal('PENDING'), Type.Literal('CONFIRMED'), Type.Literal('PROCESSING'), Type.Literal('SHIPPED'), Type.Literal('COMPLETED'), Type.Literal('CANCELLED')])) ,
  paymentStatus: Type.Optional(Type.Union([Type.Literal('PENDING'), Type.Literal('SUCCEEDED'), Type.Literal('FAILED'), Type.Literal('EXPIRED'), Type.Literal('CANCELLED')])) ,
  paymentMethod: Type.Optional(Type.Union([Type.Literal('COD'), Type.Literal('BANK_TRANSFER'), Type.Literal('ONLINE'), Type.Literal('MOCK_PAYMENT')])) ,
  createdFrom: Type.Optional(Type.String({ format: 'date-time' })),
  createdTo: Type.Optional(Type.String({ format: 'date-time' })),
  sort: Type.Optional(Type.Union([Type.Literal('createdAt'), Type.Literal('-createdAt'), Type.Literal('orderNumber'), Type.Literal('-orderNumber'), Type.Literal('total'), Type.Literal('-total')])),
}, { additionalProperties: false });

export const OrderIdParamsSchema = Type.Object({ id: Type.String({ minLength: 3, maxLength: 32 }) }, { additionalProperties: false });

export const CancelOrderSchema = Type.Object({ reason: Type.String({ minLength: 3, maxLength: 500 }) }, { additionalProperties: false });
export const EmptyCommandSchema = Type.Object({}, { additionalProperties: false });

export const ContactSummarySchema = Type.Object({
  recipientName: Type.Union([Type.String(), Type.Null()]),
  phone: Type.Union([Type.String(), Type.Null()]),
  email: Type.Union([Type.String(), Type.Null()]),
}, { additionalProperties: false });

export const AdminOrderListEnvelopeSchema = Type.Object({
  data: Type.Array(Type.Object({
    id: Type.String(), orderNumber: Type.String(), customer: ContactSummarySchema, productSummary: Type.String(),
    itemCount: Type.Integer(), currency: Type.String(), totalAmount: Type.String(),
    paymentMethod: Type.Union([Type.String(), Type.Null()]), paymentStatus: Type.String(), status: Type.String(), createdAt: Type.String({ format: 'date-time' }),
  }, { additionalProperties: false })),
  meta: Type.Object({ page: Type.Integer(), pageSize: Type.Integer(), total: Type.Integer(), totalPages: Type.Integer() }, { additionalProperties: false }),
}, { additionalProperties: false });

const OrderActionStateSchema = Type.Object({
  action: Type.Union([Type.Literal('confirm'), Type.Literal('cancel'), Type.Literal('start-processing'), Type.Literal('ship'), Type.Literal('complete'), Type.Literal('reconcile-payment')]),
  allowed: Type.Boolean(), blocker: Type.Union([Type.String(), Type.Null()]),
}, { additionalProperties: false });

export const AdminOrderDetailEnvelopeSchema = Type.Object({
  data: Type.Object({
    id: Type.String(), orderNumber: Type.String(), status: Type.String(), customer: ContactSummarySchema,
    shippingAddress: JsonObjectSchema,
    pricing: Type.Object({ currency: Type.String(), subtotalAmount: Type.String(), discountAmount: Type.String(), shippingFee: Type.String(), taxAmount: Type.String(), totalAmount: Type.String() }, { additionalProperties: false }),
    items: Type.Array(Type.Object({ id: Type.String(), productSnapshot: JsonObjectSchema, quantity: Type.Integer(), unitPrice: Type.String(), lineTotal: Type.String(), reservation: Type.Union([Type.Null(), Type.Object({ id: Type.String(), status: Type.String(), quantity: Type.Integer() }, { additionalProperties: false })]) }, { additionalProperties: false })),
    payments: Type.Array(PaymentSummarySchema),
    reservationsByInventory: Type.Array(Type.Object({ inventoryItemId: Type.String(), code: Type.Union([Type.String(), Type.Null()]), name: Type.Union([Type.String(), Type.Null()]), unit: Type.Union([Type.String(), Type.Null()]), specifications: JsonObjectSchema, totalQuantity: Type.Integer(), heldQuantity: Type.Integer(), releasedQuantity: Type.Integer(), consumedQuantity: Type.Integer() }, { additionalProperties: false })),
    history: Type.Array(Type.Object({ id: Type.String(), action: Type.String(), at: Type.String({ format: 'date-time' }), actor: Type.Union([Type.Null(), Type.Object({ id: Type.String(), displayName: Type.Union([Type.String(), Type.Null()]), email: Type.String() }, { additionalProperties: false })]), details: JsonObjectSchema }, { additionalProperties: false })),
    allowedActions: Type.Array(Type.String()), actionStates: Type.Array(OrderActionStateSchema),
    createdAt: Type.String({ format: 'date-time' }), updatedAt: Type.String({ format: 'date-time' }),
  }, { additionalProperties: false }),
}, { additionalProperties: false });

export const OrderHistoryEnvelopeSchema = Type.Object({
  data: Type.Array(Type.Object({ id: Type.String(), action: Type.String(), at: Type.String({ format: 'date-time' }), actor: Type.Union([Type.Null(), Type.Object({ id: Type.String(), displayName: Type.Union([Type.String(), Type.Null()]), email: Type.String() }, { additionalProperties: false })]), details: JsonObjectSchema }, { additionalProperties: false })),
}, { additionalProperties: false });

export const MockPaymentEventSchema = Type.Object({
  eventId: Type.String({ minLength: 8, maxLength: 200, pattern: '^[A-Za-z0-9._:-]+$' }),
  transactionReference: Type.String({ minLength: 8, maxLength: 200 }),
  type: Type.Union([Type.Literal('SUCCEEDED'), Type.Literal('FAILED'), Type.Literal('EXPIRED')]),
  occurredAt: Type.String({ format: 'date-time' }),
  amountMinorUnits: Type.String({ pattern: '^[1-9][0-9]{0,17}$' }),
  currency: Type.String({ pattern: '^[A-Z]{3}$' }),
  failureReason: Type.Optional(Type.Union([Type.Literal('MOCK_DECLINED'), Type.Literal('MOCK_PROVIDER_ERROR')])),
}, {
  additionalProperties: false,
  examples: [{
    eventId: 'payment-event-0001', transactionReference: 'mockpay_reference_from_checkout', type: 'SUCCEEDED',
    occurredAt: '2026-12-20T12:00:00.000Z', amountMinorUnits: '125000', currency: 'VND',
  }],
});

export const MockShipmentEventSchema = Type.Object({
  eventId: Type.String({ minLength: 8, maxLength: 200, pattern: '^[A-Za-z0-9._:-]+$' }),
  status: Type.Union([
    Type.Literal('WAITING_PICKUP'), Type.Literal('PICKED_UP'), Type.Literal('IN_TRANSIT'),
    Type.Literal('OUT_FOR_DELIVERY'), Type.Literal('DELIVERED'), Type.Literal('DELIVERY_FAILED'),
  ]),
  occurredAt: Type.String({ format: 'date-time' }),
  location: Type.Optional(Type.String({ minLength: 7, maxLength: 120, pattern: '^MOCK: .+' })),
}, {
  additionalProperties: false,
  examples: [{
    eventId: 'shipment-event-0001', status: 'WAITING_PICKUP', occurredAt: '2026-12-20T12:00:00.000Z',
    location: 'MOCK: Fulfillment center',
  }],
});

export const PaymentsEnvelopeSchema = Type.Object({ data: Type.Array(PaymentAttemptSchema) }, { additionalProperties: false });

export const PaymentEventEnvelopeSchema = Type.Object({
  data: Type.Array(Type.Object({
    id: Type.String(), paymentId: Type.String(), provider: Type.String(), eventId: Type.String(), eventType: Type.String(),
    occurredAt: Type.String({ format: 'date-time' }), previousStatus: Type.String(), newStatus: Type.Union([Type.String(), Type.Null()]),
    processingResult: Type.String(), resultCode: Type.Union([Type.String(), Type.Null()]), source: Type.String(),
    amountMinorUnits: Type.String(), currency: Type.String(), transactionReference: Type.String(),
    failureReason: Type.Union([Type.String(), Type.Null()]), createdAt: Type.String({ format: 'date-time' }),
  }, { additionalProperties: false }))
}, { additionalProperties: false });

export const MockEventResultEnvelopeSchema = Type.Object({
  data: Type.Object({ id: Type.String(), processingResult: Type.String(), status: Type.String(), resultCode: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false }),
}, { additionalProperties: false });

const ShipmentSummarySchema = Type.Object({
  id: Type.String(), orderId: Type.String(), provider: Type.String(), trackingNumber: Type.String(), status: Type.String(),
  failureReason: Type.Union([Type.String(), Type.Null()]), pickedUpAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
  deliveredAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]), createdAt: Type.String({ format: 'date-time' }),
  updatedAt: Type.String({ format: 'date-time' }), isMockData: Type.Literal(true),
}, { additionalProperties: false });

export const ShipmentEnvelopeSchema = Type.Object({ data: Type.Union([ShipmentSummarySchema, Type.Null()]) }, { additionalProperties: false });

export const ShipmentEventEnvelopeSchema = Type.Object({
  data: Type.Array(Type.Object({
    id: Type.String(), shipmentId: Type.String(), eventId: Type.String(), status: Type.String(),
    occurredAt: Type.String({ format: 'date-time' }), description: Type.String(), location: Type.Union([Type.String(), Type.Null()]),
    previousStatus: Type.String(), newStatus: Type.Union([Type.String(), Type.Null()]), processingResult: Type.String(),
    resultCode: Type.Union([Type.String(), Type.Null()]), source: Type.String(), createdAt: Type.String({ format: 'date-time' }),
    isMockData: Type.Literal(true),
  }, { additionalProperties: false }))
}, { additionalProperties: false });

export const CommandResultEnvelopeSchema = Type.Object({ data: Type.Object({ id: Type.String(), orderNumber: Type.String(), status: Type.String() }, { additionalProperties: false }) }, { additionalProperties: false });
export const ProblemEnvelopeSchema = ProblemSchema;
