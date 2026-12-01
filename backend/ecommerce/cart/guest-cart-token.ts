import { createHash, randomBytes } from 'node:crypto';
import { DomainError } from '../../core/shared/domain-error.js';

export function createGuestCartToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashGuestCartToken(token: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new DomainError(401, 'GUEST_CART_TOKEN_INVALID', 'Unauthorized', 'A valid guest cart session is required.');
  }
  return createHash('sha256').update(token).digest('hex');
}
