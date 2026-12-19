import { and, eq, isNull } from 'drizzle-orm';
import type { DatabaseClient } from '../database/client.js';
import { permissions, refreshTokens, rolePermissions, roles, userCredentials, userRoles, users } from '../database/schema/tables.js';
import { createEntityId } from '../ids/entity-id.js';
import type { IdentityStore } from './identity-store.js';

type Database = DatabaseClient['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

const ADMIN_PERMISSIONS = [
  ['catalog:read', 'Read catalog configuration and products'],
  ['catalog:create', 'Create products, product types and categories'],
  ['catalog:update', 'Update catalog products, product types and categories'],
  ['catalog:publish', 'Publish and unpublish catalog products'],
  ['catalog:archive', 'Archive catalog products'],
  ['catalog:metadata:manage', 'Manage product metadata definitions'],
  ['inventory:read', 'Read inventory items, linked variants and stock movement history'],
  ['inventory:create', 'Create inventory items and record stock receipts'],
  ['inventory:update', 'Update inventory item details and status'],
  ['inventory:adjust', 'Record stock adjustments with a required reason'],
  ['order:read', 'Read order records, sales snapshots and order history'],
  ['order:read_contact', 'Read customer contact details and shipping addresses on orders'],
  ['order:search_contact', 'Search orders by customer name, email or phone number'],
  ['order:confirm', 'Confirm eligible COD orders without marking payment as successful'],
  ['order:cancel', 'Cancel eligible orders and release held stock with a reason'],
  ['order:fulfill', 'Perform production and shipping commands when their workflows are available'],
  ['order:payment:reconcile', 'Reconcile a payment using an approved evidence workflow'],
  ['payment:mock', 'Submit Dev-only mock payment events through payment validation'],
  ['shipment:mock', 'Submit Dev-only mock shipment events through shipment validation'],
] as const;

class DrizzleIdentityStore implements IdentityStore {
  constructor(private readonly db: Executor) {}

  async transaction<T>(work: (store: IdentityStore) => Promise<T>): Promise<T> {
    if (!('transaction' in this.db)) {
      throw new Error('Cannot start a nested identity transaction.');
    }
    return this.db.transaction((tx) => work(new DrizzleIdentityStore(tx)));
  }

  async findUserByEmail(email: string) {
    const [row] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return row ?? null;
  }

  async findUserById(id: string) {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  }

  async findPasswordHash(userId: string) {
    const [row] = await this.db.select({ passwordHash: userCredentials.passwordHash })
      .from(userCredentials).where(eq(userCredentials.userId, userId)).limit(1);
    return row?.passwordHash ?? null;
  }

  async createUser(input: Pick<typeof users.$inferSelect, 'email' | 'displayName' | 'status'>) {
    const [row] = await this.db.insert(users).values({ id: createEntityId('usr'), ...input }).returning();
    if (!row) throw new Error('User insert returned no row.');
    return row;
  }

  async createCredential(userId: string, passwordHash: string): Promise<void> {
    await this.db.insert(userCredentials).values({
      userId,
      passwordHash,
      passwordChangedAt: new Date(),
    });
  }

  async getUserPermissions(userId: string): Promise<string[]> {
    const rows = await this.db.select({ code: permissions.code })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(and(eq(userRoles.userId, userId), eq(roles.isActive, true)));
    return [...new Set(rows.map(({ code }) => code))].sort();
  }

  async createRefreshToken(input: Pick<typeof refreshTokens.$inferSelect, 'userId' | 'tokenHash' | 'familyId' | 'expiresAt' | 'revokedAt' | 'replacedById'>) {
    const [row] = await this.db.insert(refreshTokens).values({ id: createEntityId('rft'), ...input }).returning();
    if (!row) throw new Error('Refresh token insert returned no row.');
    return row;
  }

  async findRefreshTokenByHash(hash: string, lock = false) {
    const query = this.db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, hash)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async revokeRefreshToken(id: string, at: Date): Promise<void> {
    await this.db.update(refreshTokens).set({ revokedAt: at }).where(eq(refreshTokens.id, id));
  }

  async revokeRefreshFamily(familyId: string, at: Date): Promise<void> {
    await this.db.update(refreshTokens).set({ revokedAt: at })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  }

  async replaceRefreshToken(id: string, replacementId: string, at: Date): Promise<void> {
    await this.db.update(refreshTokens).set({ revokedAt: at, replacedById: replacementId })
      .where(eq(refreshTokens.id, id));
  }

  async ensureAdminRolePermissions(): Promise<void> {
    await this.db.insert(roles).values({
      id: createEntityId('rol'),
      code: 'ADMIN',
      name: 'Catalog administrator',
      description: 'Explicitly bootstrapped administrator for Admin operations.',
      isActive: true,
    }).onConflictDoNothing();
    const [adminRole] = await this.db.select().from(roles).where(eq(roles.code, 'ADMIN')).limit(1);
    if (!adminRole) throw new Error('Admin role seed returned no row.');

    for (const [code, description] of ADMIN_PERMISSIONS) {
      const [permission] = await this.db.insert(permissions).values({
        id: createEntityId('per'),
        code,
        description,
      }).onConflictDoUpdate({ target: permissions.code, set: { description } }).returning();
      if (!permission) throw new Error('Admin permission seed returned no row.');
      await this.db.insert(rolePermissions).values({ roleId: adminRole.id, permissionId: permission.id }).onConflictDoNothing();
    }
  }

  async assignAdminRole(userId: string): Promise<void> {
    const [adminRole] = await this.db.select({ id: roles.id, isActive: roles.isActive }).from(roles).where(eq(roles.code, 'ADMIN')).limit(1);
    if (!adminRole?.isActive) throw new Error('Admin role is missing or inactive.');
    await this.db.insert(userRoles).values({ userId, roleId: adminRole.id }).onConflictDoNothing();
  }
}

export function createDrizzleIdentityStore(database: DatabaseClient['db']): IdentityStore {
  return new DrizzleIdentityStore(database);
}
