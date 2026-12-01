import { Type, type Static, type TSchema } from '@sinclair/typebox';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { IdentityService, AdminPrincipal } from '../../identity/identity-service.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { CartService } from '../cart/cart-service.js';
import { createGuestCartToken, hashGuestCartToken } from '../cart/guest-cart-token.js';
import type { CheckoutService, CheckoutAddress, CheckoutContact, CreateGuestOrderInput } from '../checkout/checkout-service.js';
import type { OrderService, OrderAction } from '../orders/order-service.js';
import {
  AdminOrderDetailEnvelopeSchema,
  AdminOrderListEnvelopeSchema,
  AdminOrderQuerySchema,
  CancelOrderSchema,
  CartAddItemSchema,
  CartEnvelopeSchema,
  CartIdBodySchema,
  CartQuantitySchema,
  CheckoutCreateSchema,
  CheckoutIdempotencyHeadersSchema,
  CheckoutOptionsSchema,
  CheckoutQuoteSchema,
  CheckoutResultSchema,
  CommandResultEnvelopeSchema,
  EmptyCommandSchema,
  GuestOrderEnvelopeSchema,
  GuestOrderLookupSchema,
  OrderHistoryEnvelopeSchema,
  OrderIdParamsSchema,
  ProblemEnvelopeSchema,
} from './contracts.js';

export interface CartCheckoutOrderServices {
  cart: CartService;
  checkout: CheckoutService;
  orders: OrderService;
}

export interface CartCheckoutRouteOptions {
  allowedOrigins: string[];
  production: boolean;
  adminWritesEnabled: boolean;
}

const ErrorResponses = {
  400: ProblemEnvelopeSchema,
  401: ProblemEnvelopeSchema,
  403: ProblemEnvelopeSchema,
  404: ProblemEnvelopeSchema,
  409: ProblemEnvelopeSchema,
  413: ProblemEnvelopeSchema,
  422: ProblemEnvelopeSchema,
  428: ProblemEnvelopeSchema,
  429: ProblemEnvelopeSchema,
  500: ProblemEnvelopeSchema,
  503: ProblemEnvelopeSchema,
};
const Envelope = <T extends TSchema>(schema: T) => Type.Object({ data: schema }, { additionalProperties: false });
const CommandHeadersSchema = CheckoutIdempotencyHeadersSchema;

function bearer(value: string | undefined): string | undefined {
  return value?.startsWith('Bearer ') ? value.slice(7).trim() : undefined;
}

function asGuestTokenHash(request: FastifyRequest, reply: { header: (name: string, value: string) => unknown }, production: boolean, initialize: boolean): string {
  if (request.headers.authorization) {
    throw new DomainError(503, 'CUSTOMER_AUTH_UNAVAILABLE', 'Service Unavailable', 'Customer account authentication is not connected to this API yet. Use the guest cart session until customer identity is available.');
  }
  const cookieHeader = request.headers.cookie ?? '';
  let token: string | undefined;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== 'pod_guest_cart') continue;
    if (token !== undefined) throw new DomainError(400, 'GUEST_CART_COOKIE_INVALID', 'Bad Request', 'The guest cart cookie is invalid.');
    token = rest.join('=');
  }
  if (!token && !initialize) {
    throw new DomainError(428, 'GUEST_CART_SESSION_REQUIRED', 'Precondition Required', 'Initialize the guest cart before changing it.');
  }
  if (!token) {
    token = createGuestCartToken();
    const secure = production ? '; Secure' : '';
    reply.header('set-cookie', `pod_guest_cart=${token}; Path=/api/v1; HttpOnly; SameSite=Lax${secure}`);
  }
  return hashGuestCartToken(token);
}

function requireCustomerOrigin(request: FastifyRequest, allowedOrigins: string[]): void {
  const origin = request.headers.origin;
  if (!origin || !allowedOrigins.includes(origin)) {
    throw new DomainError(403, 'CSRF_REJECTED', 'Forbidden', 'This request did not come from an approved storefront origin.');
  }
}

function principal(request: FastifyRequest, principals: WeakMap<FastifyRequest, AdminPrincipal>): AdminPrincipal {
  const value = principals.get(request);
  if (!value) throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Valid administrator authentication is required.');
  return value;
}

function cleanDateRange(from: string | undefined, to: string | undefined): { from?: Date; to?: Date } {
  const createdFrom = from ? new Date(from) : undefined;
  const createdTo = to ? new Date(to) : undefined;
  if (createdFrom && createdTo && createdFrom.getTime() > createdTo.getTime()) {
    throw new DomainError(400, 'INVALID_DATE_RANGE', 'Bad Request', 'The start date must be earlier than the end date.');
  }
  return {
    ...(createdFrom ? { from: createdFrom } : {}),
    ...(createdTo ? { to: createdTo } : {}),
  };
}

export function registerCartCheckoutOrderRoutes(
  app: FastifyInstance,
  services: CartCheckoutOrderServices,
  identity: IdentityService,
  options: CartCheckoutRouteOptions,
): void {
  const principals = new WeakMap<FastifyRequest, AdminPrincipal>();
  const adminPermission = (permissionCode: string, write = false): preHandlerHookHandler => async (request) => {
    const value = await identity.requirePermission(bearer(request.headers.authorization), permissionCode);
    if (write && !options.adminWritesEnabled) {
      throw new DomainError(503, 'ADMIN_WRITES_DISABLED', 'Service Unavailable', 'Order commands are disabled until the database runtime role is least-privileged.');
    }
    principals.set(request, value);
  };
  const readOrders = adminPermission('order:read');
  const confirmOrders = adminPermission('order:confirm', true);
  const cancelOrders = adminPermission('order:cancel', true);
  const fulfillOrders = adminPermission('order:fulfill', true);

  app.get('/api/v1/cart', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    schema: {
      operationId: 'getActiveCart', tags: ['Cart'], summary: 'Get or initialize the guest cart',
      response: { 200: CartEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, true);
    return { data: await services.cart.getGuestCart(tokenHash) };
  });

  app.post<{ Body: Static<typeof CartAddItemSchema> }>('/api/v1/cart/items', {
    config: { rateLimit: { max: 40, timeWindow: '1 minute' } },
    schema: {
      operationId: 'addCartItem', tags: ['Cart'], summary: 'Add a variant to the guest cart',
      body: CartAddItemSchema, response: { 200: CartEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    return { data: await services.cart.addItem(tokenHash, request.body.variantId, request.body.quantity) };
  });

  app.patch<{ Params: Static<typeof OrderIdParamsSchema>; Body: Static<typeof CartQuantitySchema> }>('/api/v1/cart/items/:id', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    schema: {
      operationId: 'updateCartItemQuantity', tags: ['Cart'], summary: 'Update a guest cart item quantity',
      params: OrderIdParamsSchema, body: CartQuantitySchema, response: { 200: CartEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    return { data: await services.cart.updateItem(tokenHash, request.params.id, request.body.quantity) };
  });

  app.delete<{ Params: Static<typeof OrderIdParamsSchema> }>('/api/v1/cart/items/:id', {
    schema: {
      operationId: 'removeCartItem', tags: ['Cart'], summary: 'Remove a guest cart item',
      params: OrderIdParamsSchema, response: { 200: CartEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    return { data: await services.cart.removeItem(tokenHash, request.params.id) };
  });

  app.delete('/api/v1/cart/items', {
    schema: {
      operationId: 'clearCartItems', tags: ['Cart'], summary: 'Remove all items from the guest cart',
      response: { 200: CartEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    return { data: await services.cart.clear(tokenHash) };
  });

  app.post<{ Body: Static<typeof CartIdBodySchema> }>('/api/v1/cart/validate', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      operationId: 'validateGuestCart', tags: ['Cart'], summary: 'Validate cart prices and availability',
      body: CartIdBodySchema, response: { 200: CartEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    const cart = await services.cart.getGuestCart(tokenHash);
    if (cart.id !== request.body.cartId) throw new DomainError(404, 'CART_NOT_FOUND', 'Not Found', 'The active cart was not found.');
    return { data: cart };
  });

  app.get('/api/v1/checkout/options', {
    schema: {
      operationId: 'getCheckoutOptions', tags: ['Checkout'], summary: 'Get configured checkout methods',
      response: { 200: Envelope(CheckoutOptionsSchema), ...ErrorResponses },
    },
  }, async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { data: await services.checkout.options() };
  });

  app.post<{ Body: Static<typeof CartIdBodySchema> }>('/api/v1/checkout/quote', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      operationId: 'quoteGuestCheckout', tags: ['Checkout'], summary: 'Validate cart and calculate a checkout quote',
      body: CartIdBodySchema, response: { 200: Envelope(CheckoutQuoteSchema), ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    return { data: await services.checkout.quoteGuestCart(tokenHash, request.body.cartId) };
  });

  app.post<{ Body: Static<typeof CheckoutCreateSchema>; Headers: Static<typeof CheckoutIdempotencyHeadersSchema> }>('/api/v1/checkout', {
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    schema: {
      operationId: 'createGuestCheckoutOrder', tags: ['Checkout'], summary: 'Create an order from a confirmed guest checkout quote',
      body: CheckoutCreateSchema, headers: CheckoutIdempotencyHeadersSchema, response: { 201: Envelope(CheckoutResultSchema), ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    const input: CreateGuestOrderInput = {
      cartId: request.body.cartId,
      quoteVersion: request.body.quoteVersion,
      paymentMethod: request.body.paymentMethod,
      contact: request.body.contact as CheckoutContact,
      shippingAddress: request.body.shippingAddress as CheckoutAddress,
    };
    return reply.code(201).send({ data: await services.checkout.createGuestOrder(tokenHash, input, request.headers['idempotency-key']) });
  });

  app.post<{ Body: Static<typeof GuestOrderLookupSchema> }>('/api/v1/orders/lookup', {
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    schema: {
      operationId: 'lookupGuestOrder', tags: ['Customer Orders'], summary: 'Look up a guest order using its guest session credential',
      body: GuestOrderLookupSchema, response: { 200: GuestOrderEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request, reply) => {
    requireCustomerOrigin(request, options.allowedOrigins);
    reply.header('cache-control', 'no-store');
    const tokenHash = asGuestTokenHash(request, reply, options.production, false);
    return services.orders.getGuestOrderByNumber(request.body.orderNumber, tokenHash);
  });

  app.get<{ Querystring: Static<typeof AdminOrderQuerySchema> }>('/api/v1/admin/orders', {
    preHandler: readOrders,
    schema: {
      operationId: 'adminListOrders', tags: ['Admin Orders'], summary: 'Search and paginate orders',
      querystring: AdminOrderQuerySchema, security: [{ bearerAuth: [] }],
      response: { 200: AdminOrderListEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request) => {
    const current = principal(request, principals);
    const query = request.query;
    if (query.customerSearch && !current.permissions.includes('order:search_contact')) {
      throw new DomainError(403, 'FORBIDDEN', 'Forbidden', 'Your account does not have permission to search customer contact information.');
    }
    const range = cleanDateRange(query.createdFrom, query.createdTo);
    return services.orders.listAdmin({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
      sort: query.sort ?? '-createdAt',
      ...(query.search ? { search: query.search.trim() } : {}),
      ...(query.customerSearch ? { customerSearch: query.customerSearch.trim() } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(range.from ? { createdFrom: range.from } : {}),
      ...(range.to ? { createdTo: range.to } : {}),
    }, current.permissions.includes('order:read_contact'));
  });

  app.get<{ Params: Static<typeof OrderIdParamsSchema> }>('/api/v1/admin/orders/:id', {
    preHandler: readOrders,
    schema: {
      operationId: 'adminGetOrder', tags: ['Admin Orders'], summary: 'Get order detail and available actions',
      params: OrderIdParamsSchema, security: [{ bearerAuth: [] }],
      response: { 200: AdminOrderDetailEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request) => {
    const current = principal(request, principals);
    return services.orders.getAdminDetail(request.params.id, current.permissions, current.permissions.includes('order:read_contact'));
  });

  app.get<{ Params: Static<typeof OrderIdParamsSchema> }>('/api/v1/admin/orders/:id/history', {
    preHandler: readOrders,
    schema: {
      operationId: 'adminGetOrderHistory', tags: ['Admin Orders'], summary: 'Get immutable order history',
      params: OrderIdParamsSchema, security: [{ bearerAuth: [] }], response: { 200: OrderHistoryEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request) => services.orders.getAdminHistory(request.params.id));

  app.post<{ Params: Static<typeof OrderIdParamsSchema>; Headers: Static<typeof CommandHeadersSchema>; Body: Static<typeof EmptyCommandSchema> }>('/api/v1/admin/orders/:id/confirm', {
    preHandler: confirmOrders,
    schema: {
      operationId: 'adminConfirmOrder', tags: ['Admin Orders'], summary: 'Confirm a pending COD order without changing its payment state',
      params: OrderIdParamsSchema, headers: CommandHeadersSchema, body: EmptyCommandSchema, security: [{ bearerAuth: [] }],
      response: { 200: CommandResultEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request) => {
    const current = principal(request, principals);
    return { data: await services.orders.confirmCodOrder(request.params.id, current.user.id, request.headers['idempotency-key'], request.id) };
  });

  app.post<{ Params: Static<typeof OrderIdParamsSchema>; Headers: Static<typeof CommandHeadersSchema>; Body: Static<typeof CancelOrderSchema> }>('/api/v1/admin/orders/:id/cancel', {
    preHandler: cancelOrders,
    schema: {
      operationId: 'adminCancelOrder', tags: ['Admin Orders'], summary: 'Cancel an eligible order and release held reservations atomically',
      params: OrderIdParamsSchema, headers: CommandHeadersSchema, body: CancelOrderSchema, security: [{ bearerAuth: [] }],
      response: { 200: CommandResultEnvelopeSchema, ...ErrorResponses },
    },
  }, async (request) => {
    const current = principal(request, principals);
    const reason = request.body.reason.trim();
    if (reason.length < 3) throw new DomainError(400, 'CANCELLATION_REASON_REQUIRED', 'Bad Request', 'Enter a cancellation reason.');
    return { data: await services.orders.cancelOrder(request.params.id, current.user.id, reason, request.headers['idempotency-key'], request.id) };
  });

  const unavailable = (action: Extract<OrderAction, 'start-processing' | 'ship' | 'complete'>) => async (
    request: FastifyRequest<{ Params: Static<typeof OrderIdParamsSchema>; Headers: Static<typeof CommandHeadersSchema>; Body: Static<typeof EmptyCommandSchema> }>,
  ) => {
    await services.orders.unavailableTransition(action);
    return { data: { id: request.params.id, orderNumber: '', status: '' } };
  };
  const unavailableRoute = (
    action: Extract<OrderAction, 'start-processing' | 'ship' | 'complete'>,
    path: string,
    operationId: string,
    summary: string,
  ) => app.post<{ Params: Static<typeof OrderIdParamsSchema>; Headers: Static<typeof CommandHeadersSchema>; Body: Static<typeof EmptyCommandSchema> }>(path, {
    preHandler: fulfillOrders,
    schema: {
      operationId, tags: ['Admin Orders'], summary,
      params: OrderIdParamsSchema, headers: CommandHeadersSchema, body: EmptyCommandSchema,
      security: [{ bearerAuth: [] }], response: { 200: CommandResultEnvelopeSchema, ...ErrorResponses },
    },
  }, unavailable(action));

  unavailableRoute('start-processing', '/api/v1/admin/orders/:id/start-processing', 'adminStartOrderProcessing', 'Start processing when an approved production job is ready');
  unavailableRoute('ship', '/api/v1/admin/orders/:id/ship', 'adminShipOrder', 'Record shipment when shipping integration is available');
  unavailableRoute('complete', '/api/v1/admin/orders/:id/complete', 'adminCompleteOrder', 'Complete an order when delivery confirmation is supported');
}
