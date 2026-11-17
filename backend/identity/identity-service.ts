import { randomBytes, createHash } from 'node:crypto';
import argon2 from 'argon2';
import { jwtVerify, SignJWT } from 'jose';
import type { IdentityStore, UserRow } from '../core/repositories/identity-store.js';
import { createEntityId } from '../core/ids/entity-id.js';
import { DomainError } from '../core/shared/domain-error.js';

const ISSUER = 'pod-commerce-api';
const AUDIENCE = 'pod-admin-api';
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

export interface AuthTokens {
  accessToken: string;
  accessExpiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
  user: { id: string; email: string; displayName: string | null };
}

export interface AdminPrincipal {
  user: { id: string; email: string; displayName: string | null };
  permissions: string[];
}

export interface IdentityService {
  login(email: string, password: string): Promise<AuthTokens>;
  refresh(refreshToken: string): Promise<AuthTokens>;
  logout(refreshToken: string | undefined): Promise<void>;
  authenticate(accessToken: string | undefined): Promise<AdminPrincipal>;
  requirePermission(accessToken: string | undefined, permission: string): Promise<AdminPrincipal>;
  bootstrapAdmin(email: string, password: string, displayName?: string): Promise<{ userId: string }>;
  seedCatalogPermissions(): Promise<void>;
}

function unauthorized(): never {
  throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Valid administrator authentication is required.');
}

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError(400, 'INVALID_EMAIL', 'Bad Request', 'Enter a valid email address.');
  }
  return email;
}

function validatePassword(value: string): void {
  if (Buffer.byteLength(value, 'utf8') < 12 || value.length > 128) {
    throw new DomainError(400, 'INVALID_PASSWORD', 'Bad Request', 'Password must be 12 to 128 characters.');
  }
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function makeRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

function userSummary(user: UserRow) {
  return { id: user.id, email: user.email, displayName: user.displayName };
}

class DefaultIdentityService implements IdentityService {
  private readonly secret: Uint8Array;

  constructor(private readonly store: IdentityStore, secret: string) {
    if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('AUTH_JWT_SECRET must contain at least 32 bytes.');
    this.secret = new TextEncoder().encode(secret);
  }

  async login(emailInput: string, password: string): Promise<AuthTokens> {
    const email = normalizeEmail(emailInput);
    const user = await this.store.findUserByEmail(email);
    const passwordHash = user ? await this.store.findPasswordHash(user.id) : null;
    let valid = false;
    if (passwordHash && user?.status === 'ACTIVE') {
      try {
        valid = await argon2.verify(passwordHash, password);
      } catch {
        valid = false;
      }
    }
    if (!valid || !user || user.status !== 'ACTIVE') unauthorized();
    const permissions = await this.store.getUserPermissions(user.id);
    if (!permissions.some((permission) => permission.startsWith('catalog:'))) unauthorized();
    return this.issueForUser(user);
  }

  async refresh(rawToken: string): Promise<AuthTokens> {
    if (rawToken.length < 32 || rawToken.length > 512) unauthorized();
    const rawReplacement = makeRefreshToken();
    const replacementHash = hashRefreshToken(rawReplacement);
    const now = new Date();
    const result = await this.store.transaction(async (transaction) => {
      const current = await transaction.findRefreshTokenByHash(hashRefreshToken(rawToken), true);
      if (!current) return { failure: 'missing' as const };
      if (current.revokedAt || current.replacedById) {
        await transaction.revokeRefreshFamily(current.familyId, now);
        return { failure: 'reuse' as const };
      }
      if (current.expiresAt.getTime() <= now.getTime()) {
        await transaction.revokeRefreshToken(current.id, now);
        return { failure: 'expired' as const };
      }
      const user = await transaction.findUserById(current.userId);
      if (!user || user.status !== 'ACTIVE') {
        await transaction.revokeRefreshFamily(current.familyId, now);
        return { failure: 'inactive' as const };
      }
      const permissions = await transaction.getUserPermissions(user.id);
      if (!permissions.some((permission) => permission.startsWith('catalog:'))) {
        await transaction.revokeRefreshFamily(current.familyId, now);
        return { failure: 'unauthorized' as const };
      }
      const replacement = await transaction.createRefreshToken({
        userId: user.id,
        tokenHash: replacementHash,
        familyId: current.familyId,
        expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
        revokedAt: null,
        replacedById: null,
      });
      await transaction.replaceRefreshToken(current.id, replacement.id, now);
      return { user };
    });
    if ('failure' in result) unauthorized();
    return this.tokenSet(result.user, rawReplacement);
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken || rawToken.length > 512) return;
    const now = new Date();
    await this.store.transaction(async (transaction) => {
      const row = await transaction.findRefreshTokenByHash(hashRefreshToken(rawToken), true);
      if (row) await transaction.revokeRefreshFamily(row.familyId, now);
    });
  }

  async authenticate(accessToken: string | undefined): Promise<AdminPrincipal> {
    if (!accessToken || accessToken.length > 8192) unauthorized();
    let userId: string;
    try {
      const { payload } = await jwtVerify(accessToken, this.secret, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      if (typeof payload.sub !== 'string' || !payload.sub.startsWith('usr_')) unauthorized();
      userId = payload.sub;
    } catch {
      unauthorized();
    }
    const user = await this.store.findUserById(userId);
    if (!user || user.status !== 'ACTIVE') unauthorized();
    const permissions = await this.store.getUserPermissions(user.id);
    if (!permissions.some((permission) => permission.startsWith('catalog:'))) unauthorized();
    return { user: userSummary(user), permissions };
  }

  async requirePermission(accessToken: string | undefined, permission: string): Promise<AdminPrincipal> {
    const principal = await this.authenticate(accessToken);
    if (!principal.permissions.includes(permission)) {
      throw new DomainError(403, 'FORBIDDEN', 'Forbidden', 'Your account does not have permission to perform this action.');
    }
    return principal;
  }

  async bootstrapAdmin(emailInput: string, password: string, displayName?: string): Promise<{ userId: string }> {
    const email = normalizeEmail(emailInput);
    validatePassword(password);
    const passwordHash = await argon2.hash(password, ARGON_OPTIONS);
    return this.store.transaction(async (transaction) => {
      await transaction.ensureCatalogRolePermissions();
      let user = await transaction.findUserByEmail(email);
      if (!user) {
        user = await transaction.createUser({
          email,
          displayName: displayName?.trim() || null,
          status: 'ACTIVE',
        });
        await transaction.createCredential(user.id, passwordHash);
      } else {
        if (user.status !== 'ACTIVE') {
          throw new DomainError(409, 'ADMIN_INACTIVE', 'Conflict', 'The existing account is not active.');
        }
        const existingHash = await transaction.findPasswordHash(user.id);
        if (existingHash) {
          const matches = await argon2.verify(existingHash, password).catch(() => false);
          if (!matches) {
            throw new DomainError(409, 'ADMIN_ALREADY_CONFIGURED', 'Conflict', 'This account already has a password. Use the normal account recovery process to change it.');
          }
        } else {
          await transaction.createCredential(user.id, passwordHash);
        }
      }
      await transaction.assignAdminRole(user.id);
      return { userId: user.id };
    });
  }

  async seedCatalogPermissions(): Promise<void> {
    await this.store.transaction((transaction) => transaction.ensureCatalogRolePermissions());
  }

  private async issueForUser(user: UserRow): Promise<AuthTokens> {
    const refreshToken = makeRefreshToken();
    await this.store.createRefreshToken({
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      familyId: createEntityId('rft'),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      revokedAt: null,
      replacedById: null,
    });
    return this.tokenSet(user, refreshToken);
  }

  private async tokenSet(user: UserRow, refreshToken: string): Promise<AuthTokens> {
    const accessToken = await new SignJWT({ tokenType: 'admin_access' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS)
      .sign(this.secret);
    return {
      accessToken,
      accessExpiresIn: ACCESS_TTL_SECONDS,
      refreshToken,
      refreshExpiresIn: Math.floor(REFRESH_TTL_MS / 1000),
      user: userSummary(user),
    };
  }
}

export function createIdentityService(store: IdentityStore, secret: string): IdentityService {
  return new DefaultIdentityService(store, secret);
}
