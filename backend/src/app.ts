import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { Type, type Static } from '@sinclair/typebox';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';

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

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'POD Commerce API',
        version: '0.1.0',
        description: 'Foundation health and readiness endpoints.',
      },
      servers: [{ url: 'http://localhost:4000' }],
      tags: [{ name: 'Health', description: 'Process and dependency health.' }],
    },
  });

  app.setErrorHandler((error, request, reply) => {
    const errorInfo =
      typeof error === 'object' && error !== null
        ? (error as { statusCode?: unknown; validation?: unknown })
        : {};
    const candidateStatus = errorInfo.statusCode;
    const status = errorInfo.validation
      ? 400
      : typeof candidateStatus === 'number' &&
          candidateStatus >= 400 &&
          candidateStatus < 600
        ? candidateStatus
        : 500;
    const code =
      status === 400
        ? 'INVALID_REQUEST'
        : status === 404
          ? 'NOT_FOUND'
          : status >= 500
            ? 'INTERNAL_ERROR'
            : 'REQUEST_FAILED';
    const title =
      status === 400
        ? 'Bad Request'
        : status === 404
          ? 'Not Found'
          : status >= 500
            ? 'Internal Server Error'
            : 'Request Failed';
    const detail =
      status === 400
        ? 'The request does not match the endpoint schema.'
        : status === 404
          ? 'The requested resource was not found.'
          : status >= 500
            ? 'The server could not complete the request.'
            : 'The request could not be completed.';

    if (status >= 500) {
      app.log.error({ requestId: request.id, code }, 'API request failed');
    } else {
      app.log.info({ requestId: request.id, status, code }, 'API request rejected');
    }

    return reply
      .code(status)
      .type('application/problem+json')
      .send(problem(status, title, detail, code, request.id));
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
