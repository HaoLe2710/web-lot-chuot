import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { Type, type Static } from '@sinclair/typebox';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import { asDomainError, DomainError } from '../core/shared/domain-error.js';
import type { IdentityService } from '../identity/identity-service.js';
import { registerIdentityRoutes } from '../identity/identity-routes.js';
import type { CatalogRouteServices } from '../ecommerce/catalog/routes.js';
import { registerCatalogRoutes } from '../ecommerce/catalog/routes.js';
import type { ProductMediaService } from '../ecommerce/catalog/product-media-service.js';
import { registerProductMediaRoutes } from '../ecommerce/catalog/product-media-routes.js';
import type { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import { registerInventoryRoutes } from '../ecommerce/inventory/routes.js';
import type { CartCheckoutOrderServices } from '../ecommerce/cart-checkout-orders/routes.js';
import { registerCartCheckoutOrderRoutes } from '../ecommerce/cart-checkout-orders/routes.js';

const LivenessSchema = Type.Object(
  {
    data: Type.Object(
      {
        status: Type.Literal('ok'),
        service: Type.Literal('pod-api'),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

const ReadinessSchema = Type.Object(
  {
    data: Type.Object(
      {
        status: Type.Literal('ready'),
        dependencies: Type.Object(
          { postgresql: Type.Literal('available') },
          { additionalProperties: false },
        ),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

const ProblemSchema = Type.Object(
  {
    type: Type.String(),
    title: Type.String(),
    status: Type.Integer(),
    detail: Type.String(),
    code: Type.String(),
    requestId: Type.String(),
    violations: Type.Optional(Type.Array(Type.String())),
  },
  { additionalProperties: false },
);

type Problem = Static<typeof ProblemSchema>;

export interface DatabaseHealthPort {
  check: () => Promise<void>;
  close: () => Promise<void>;
}

export interface AppDependencies {
  config: AppConfig;
  database?: DatabaseHealthPort;
  identity?: IdentityService;
  catalog?: CatalogRouteServices;
  productMedia?: ProductMediaService;
  inventory?: InventoryService;
  commerce?: CartCheckoutOrderServices;
  adminWritesEnabled?: boolean;
}

function problem(
  status: number,
  title: string,
  detail: string,
  code: string,
  requestId: string,
): Problem {
  return {
    type: 'about:blank',
    title,
    status,
    detail,
    code,
    requestId,
  };
}

export async function buildApp({
  config,
  database,
  identity,
  catalog,
  productMedia,
  inventory,
  commerce,
  adminWritesEnabled = true,
}: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers.set-cookie',
        'req.body.password',
        'req.body.token',
        'req.body.refreshToken',
        'req.body.accessToken',
        'req.body.apiKey',
        'req.body.apiSecret',
      ],
    },
    requestIdHeader: false,
    logController: new LogController({ disableRequestLogging: true }),
    ajv: { customOptions: { removeAdditional: false } },
  });

  await app.register(cors, {
    origin: config.allowedOrigins,
    credentials: false,
  });
  await app.register(rateLimit, { global: false });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'POD Commerce API',
        version: '0.1.0',
        description: 'POD Commerce catalog, checkout, payment, shipment and administrator API.',
      },
      servers: [{ url: 'http://localhost:4000' }],
      tags: [
        { name: 'Health', description: 'Process and dependency health.' },
        { name: 'Catalog', description: 'Public product catalog.' },
        { name: 'Admin Catalog', description: 'Permission-protected catalog management.' },
        { name: 'Product Media', description: 'Signed product image uploads and gallery management.' },
        { name: 'Admin Inventory', description: 'Permission-protected material inventory and stock history.' },
        { name: 'Cart', description: 'Guest cart ownership, pricing and availability.' },
        { name: 'Checkout', description: 'Server-priced checkout quotes and order placement.' },
        { name: 'Customer Payments', description: 'Guest-owned payment status reads.' },
        { name: 'Admin Payments', description: 'Permission-protected payment attempts and mock event processing.' },
        { name: 'Customer Orders', description: 'Guest order access protected by the guest session credential.' },
        { name: 'Customer Shipments', description: 'Guest-owned shipment status and recorded tracking history.' },
        { name: 'Admin Shipments', description: 'Permission-protected shipment creation and mock tracking events.' },
        { name: 'Admin Orders', description: 'Permission-protected order management and workflow commands.' },
        { name: 'Admin Auth', description: 'Admin login and token rotation.' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    },
  });

  app.setErrorHandler((error, request, reply) => {
    const errorInfo =
      typeof error === 'object' && error !== null
        ? (error as { statusCode?: unknown; validation?: unknown })
        : {};
    const candidateStatus = errorInfo.statusCode;
    const mapped = error instanceof DomainError
      ? error
      : errorInfo.validation
        ? new DomainError(400, 'INVALID_REQUEST', 'Bad Request', 'The request does not match the endpoint schema.')
        : candidateStatus === 429
          ? new DomainError(429, 'RATE_LIMITED', 'Too Many Requests', 'Too many login attempts. Try again later.')
          : asDomainError(error);
    const status = mapped.status;
    const code = mapped.code;
    const title = mapped.title;
    const detail = mapped.message;
    const violations = mapped.extensions.violations;
    if (status === 429) reply.header('retry-after', '900');

    if (status >= 500) {
      app.log.error({ requestId: request.id, code }, 'API request failed');
    } else {
      app.log.info({ requestId: request.id, status, code }, 'API request rejected');
    }

    return reply
      .code(status)
      .type('application/problem+json')
      .send({
        ...problem(status, title, detail, code, request.id),
        ...(Array.isArray(violations) && violations.every((item) => typeof item === 'string') ? { violations } : {}),
      });
  });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .code(404)
      .type('application/problem+json')
      .send(
        problem(
          404,
          'Not Found',
          'The requested resource was not found.',
          'NOT_FOUND',
          request.id,
        ),
      );
  });

  app.addHook('onResponse', async (request, reply) => {
    app.log.info(
      {
        requestId: request.id,
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        statusCode: reply.statusCode,
      },
      'HTTP request completed',
    );
  });

  app.get(
    '/api/v1/health',
    {
      schema: {
        operationId: 'getHealth',
        tags: ['Health'],
        summary: 'Check API liveness',
        querystring: Type.Object({}, { additionalProperties: false }),
        response: { 200: LivenessSchema, 400: ProblemSchema },
      },
    },
    async () => ({ data: { status: 'ok' as const, service: 'pod-api' as const } }),
  );

  if (identity) registerIdentityRoutes(app, identity);
  if (catalog) {
    if (!identity) throw new Error('Catalog routes require an IdentityService for backend authorization.');
    registerCatalogRoutes(app, catalog, identity, adminWritesEnabled);
  }
  if (productMedia) {
    if (!identity) throw new Error('Product media routes require an IdentityService for backend authorization.');
    registerProductMediaRoutes(app, productMedia, identity, adminWritesEnabled);
  }
  if (inventory) {
    if (!identity) throw new Error('Inventory routes require an IdentityService for backend authorization.');
    registerInventoryRoutes(app, { inventory }, identity, adminWritesEnabled);
  }
  if (commerce) {
    if (!identity) throw new Error('Order management routes require an IdentityService for administrator authorization.');
    registerCartCheckoutOrderRoutes(app, commerce, identity, {
      allowedOrigins: config.allowedOrigins,
      production: config.nodeEnv === 'production',
      adminWritesEnabled,
      deploymentEnvironment: config.deploymentEnvironment,
      mockPaymentEnabled: config.commercePolicy.mockPaymentEnabled,
      mockShipmentEnabled: config.commercePolicy.mockShipmentEnabled,
    });
  }

  app.get(
    '/api/v1/health/ready',
    {
      schema: {
        operationId: 'getReadiness',
        tags: ['Health'],
        summary: 'Check PostgreSQL readiness',
        querystring: Type.Object({}, { additionalProperties: false }),
        response: {
          200: ReadinessSchema,
          400: ProblemSchema,
          503: ProblemSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        if (!database) throw new Error('Database adapter is not configured.');
        await database.check();
        return {
          data: {
            status: 'ready' as const,
            dependencies: { postgresql: 'available' as const },
          },
        };
      } catch {
        app.log.warn({ requestId: request.id }, 'Readiness check failed');
        return reply
          .code(503)
          .type('application/problem+json')
          .send(
            problem(
              503,
              'Service Unavailable',
              'A required dependency is not ready.',
              'DATABASE_UNAVAILABLE',
              request.id,
            ),
          );
      }
    },
  );

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    staticCSP: true,
  });

  if (database) {
    app.addHook('onClose', async () => {
      await database.close();
    });
  }

  return app;
}
