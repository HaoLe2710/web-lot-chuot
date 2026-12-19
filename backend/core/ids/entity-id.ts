import { randomBytes } from 'node:crypto';

export const ENTITY_ID_PREFIXES = [
  'pty',
  'pmd',
  'prd',
  'var',
  'cat',
  'med',
  'pmi',
  'usr',
  'uap',
  'rft',
  'act',
  'rol',
  'per',
  'crt',
  'cit',
  'ord',
  'oit',
  'pay',
  'pev',
  'shp',
  'sev',
  'inv',
  'res',
  'stm',
  'pjob',
  'bca',
  'blg',
  'aud',
  'idm',
  'iev',
] as const;

export type EntityIdPrefix = (typeof ENTITY_ID_PREFIXES)[number];

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ID_RANDOM_LENGTH = 18;
const ACCEPTED_BYTE_LIMIT = Math.floor(256 / BASE58_ALPHABET.length) * BASE58_ALPHABET.length;

export function createEntityId(prefix: EntityIdPrefix): string {
  let suffix = '';

  while (suffix.length < ID_RANDOM_LENGTH) {
    const bytes = randomBytes(Math.ceil((ID_RANDOM_LENGTH - suffix.length) * 1.5));
    for (const byte of bytes) {
      if (byte >= ACCEPTED_BYTE_LIMIT) continue;
      suffix += BASE58_ALPHABET[byte % BASE58_ALPHABET.length];
      if (suffix.length === ID_RANDOM_LENGTH) break;
    }
  }

  return `${prefix}_${suffix}`;
}

export function isEntityIdForPrefix(value: string, prefix: EntityIdPrefix): boolean {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const base58Pattern = '[1-9A-HJ-NP-Za-km-z]{18}';
  return new RegExp(`^${escapedPrefix}_${base58Pattern}$`).test(value);
}
