import { createHash } from 'node:crypto';

export interface StockIdentityComponent {
  code: string;
  dataType: string;
  unit: string;
  value: string | number | boolean;
}

export function normalizeStockIdentityValue(value: unknown, dataType: string, precision?: number): string | number | boolean {
  if (dataType === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('A stock identity number is invalid.');
    const normalized = precision === undefined ? value : Number(value.toFixed(precision));
    return Object.is(normalized, -0) ? 0 : normalized;
  }
  if (dataType === 'boolean') {
    if (typeof value !== 'boolean') throw new TypeError('A stock identity boolean is invalid.');
    return value;
  }
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('A stock identity text value is missing.');
  return value.normalize('NFKC').trim();
}

export function canonicalStockIdentityKey(productTypeId: string, attributes: StockIdentityComponent[]): string {
  const canonicalAttributes = attributes.slice().sort((left, right) => left.code.localeCompare(right.code, 'en'))
    .map(({ code, dataType, unit, value }) => [code, dataType, unit.normalize('NFKC').trim(), normalizeStockIdentityValue(value, dataType)]);
  const canonical = JSON.stringify({ version: 1, productTypeId, attributes: canonicalAttributes });
  return createHash('sha256').update(canonical).digest('hex');
}
