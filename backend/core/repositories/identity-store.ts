import type { DatabaseClient } from '../database/client.js';
import type { refreshTokens, users } from '../database/schema/tables.js';

export type UserRow = typeof users.$inferSelect;
export type RefreshTokenRow = typeof refreshTokens.$inferSelect;

export interface IdentityStore {
  transaction<T>(work: (store: IdentityStore) => Promise<T>): Promise<T>;
  findUserByEmail(email: string): Promise<UserRow | null>;
  findUserById(id: string): Promise<UserRow | null>;
  findPasswordHash(userId: string): Promise<string | null>;
  createUser(input: Pick<UserRow, 'email' | 'displayName' | 'status'>): Promise<UserRow>;
  createCredential(userId: string, passwordHash: string): Promise<void>;
  getUserPermissions(userId: string): Promise<string[]>;
  createRefreshToken(input: Pick<RefreshTokenRow, 'userId' | 'tokenHash' | 'familyId' | 'expiresAt' | 'revokedAt' | 'replacedById'>): Promise<RefreshTokenRow>;
  findRefreshTokenByHash(hash: string, lock?: boolean): Promise<RefreshTokenRow | null>;
  revokeRefreshToken(id: string, at: Date): Promise<void>;
  revokeRefreshFamily(familyId: string, at: Date): Promise<void>;
  replaceRefreshToken(id: string, replacementId: string, at: Date): Promise<void>;
  ensureCatalogRolePermissions(): Promise<void>;
  assignAdminRole(userId: string): Promise<void>;
}

export type IdentityDatabase = DatabaseClient['db'];
