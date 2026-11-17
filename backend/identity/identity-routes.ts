import { Type, type Static } from '@sinclair/typebox';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { IdentityService } from './identity-service.js';

const ProblemSchema = Type.Object({
  type: Type.String(), title: Type.String(), status: Type.Integer(), detail: Type.String(), code: Type.String(), requestId: Type.String(),
  violations: Type.Optional(Type.Array(Type.String())),
}, { additionalProperties: false });
const TokenDataSchema = Type.Object({
  accessToken: Type.String(),
  accessExpiresIn: Type.Integer(),
  refreshToken: Type.String(),
  refreshExpiresIn: Type.Integer(),
  user: Type.Object({ id: Type.String(), email: Type.String(), displayName: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false }),
}, { additionalProperties: false });
const LoginBodySchema = Type.Object({
  email: Type.String({ minLength: 3, maxLength: 320, format: 'email' }),
  password: Type.String({ minLength: 1, maxLength: 128 }),
}, { additionalProperties: false });
const RefreshBodySchema = Type.Object({ refreshToken: Type.String({ minLength: 32, maxLength: 512 }) }, { additionalProperties: false });
const LogoutBodySchema = Type.Object({ refreshToken: Type.Optional(Type.String({ maxLength: 512 })) }, { additionalProperties: false });
const UserSchema = Type.Object({ id: Type.String(), email: Type.String(), displayName: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false });
const AdminMeSchema = Type.Object({ data: Type.Object({ user: UserSchema, permissions: Type.Array(Type.String()) }, { additionalProperties: false }) }, { additionalProperties: false });

function bearer(value: string | undefined): string | undefined {
  if (!value?.startsWith('Bearer ')) return undefined;
  return value.slice(7).trim();
}

export function registerIdentityRoutes(app: FastifyInstance, identity: IdentityService): void {
  app.post<{ Body: Static<typeof LoginBodySchema> }>('/api/v1/admin/auth/login', {
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
    schema: {
      operationId: 'adminLogin', tags: ['Admin Auth'], summary: 'Sign in to the admin API',
      body: LoginBodySchema,
      response: { 200: Type.Object({ data: TokenDataSchema }), 400: ProblemSchema, 401: ProblemSchema, 429: ProblemSchema, 500: ProblemSchema },
    },
  }, async (request) => ({ data: await identity.login(request.body.email, request.body.password) }));

  app.post<{ Body: Static<typeof RefreshBodySchema> }>('/api/v1/admin/auth/refresh', {
    schema: {
      operationId: 'adminRefresh', tags: ['Admin Auth'], summary: 'Rotate an admin refresh token',
      body: RefreshBodySchema,
      response: { 200: Type.Object({ data: TokenDataSchema }), 400: ProblemSchema, 401: ProblemSchema, 500: ProblemSchema },
    },
  }, async (request) => ({ data: await identity.refresh(request.body.refreshToken) }));

  app.post<{ Body: Static<typeof LogoutBodySchema> }>('/api/v1/admin/auth/logout', {
    schema: {
      operationId: 'adminLogout', tags: ['Admin Auth'], summary: 'Revoke an admin refresh-token family',
      body: LogoutBodySchema,
      response: { 200: Type.Object({ data: Type.Object({ ok: Type.Literal(true) }) }), 400: ProblemSchema, 500: ProblemSchema },
    },
  }, async (request) => {
    await identity.logout(request.body.refreshToken);
    return { data: { ok: true as const } };
  });

  app.get('/api/v1/admin/auth/me', {
    schema: {
      operationId: 'adminGetCurrentUser', tags: ['Admin Auth'], summary: 'Get the current admin and permissions',
      security: [{ bearerAuth: [] }],
      response: { 200: AdminMeSchema, 401: ProblemSchema, 500: ProblemSchema },
    },
  }, async (request) => {
    const principal = await identity.authenticate(bearer(request.headers.authorization));
    return { data: principal };
  });
}

export function catalogPermission(identity: IdentityService, permission: string): preHandlerHookHandler {
  return async (request) => {
    await identity.requirePermission(bearer(request.headers.authorization), permission);
  };
}
