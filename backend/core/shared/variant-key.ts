import { createHash } from 'node:crypto';
import { assertJsonObject, type JsonValue } from '../database/schema/shared.js';

function canonicalize(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== 'object' || value === null) return value;

  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, nested]) => [key, canonicalize(nested)]),
  );
}

export function createVariantKey(optionValues: unknown): string {
  assertJsonObject(optionValues, 'optionValues');
  const canonicalJson = JSON.stringify(canonicalize(optionValues));
  return createHash('sha256').update(canonicalJson).digest('hex');
}
