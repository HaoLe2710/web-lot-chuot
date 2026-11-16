import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { timestamp } from 'drizzle-orm/pg-core';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const JsonValueSchema = Type.Recursive((ValueSchema) =>
  Type.Union([
    Type.Null(),
    Type.Boolean(),
    Type.Number(),
    Type.String(),
    Type.Array(ValueSchema),
    Type.Record(Type.String(), ValueSchema),
  ]),
);

export const JsonObjectSchema = Type.Record(Type.String(), JsonValueSchema);

function isJsonCompatible(value: unknown, ancestors: WeakSet<object>): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (ancestors.has(value)) return false;

  ancestors.add(value);
  let compatible: boolean;

  if (Array.isArray(value)) {
    compatible = value.every((item) => isJsonCompatible(item, ancestors));
  } else {
    const prototype = Object.getPrototypeOf(value) as unknown;
    compatible =
      (prototype === Object.prototype || prototype === null) &&
      Object.values(value).every((item) => isJsonCompatible(item, ancestors));
  }

  ancestors.delete(value);
  return compatible;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    isJsonCompatible(value, new WeakSet()) &&
    Value.Check(JsonObjectSchema, value)
  );
}

export function assertJsonObject(value: unknown, fieldName: string): asserts value is JsonObject {
  if (!isJsonObject(value)) {
    throw new TypeError(`${fieldName} must be a JSON object containing only JSON-compatible values.`);
  }
}

export const createdAt = (name = 'created_at') =>
  timestamp(name, { withTimezone: true, mode: 'date' }).notNull().defaultNow();

export const updatedAt = (name = 'updated_at') =>
  timestamp(name, { withTimezone: true, mode: 'date' }).notNull().defaultNow();
