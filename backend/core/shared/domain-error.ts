export class DomainError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    message: string,
    readonly extensions: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

const CONSTRAINT_MESSAGES: Record<string, string> = {
  product_types_code_uq: 'A product type with this code already exists.',
  product_metadata_code_uq: 'A metadata definition with this code already exists.',
  categories_slug_uq: 'A category with this slug already exists.',
  products_slug_uq: 'A product with this slug already exists.',
  product_variants_sku_uq: 'A variant with this SKU already exists.',
  product_variants_product_key_uq: 'This option combination already exists for the product.',
  product_variants_default_uq: 'The product can have only one default variant.',
};

function postgresError(error: unknown): { code?: string; constraint?: string } | null {
  let candidate: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof candidate !== 'object' || candidate === null) return null;
    const value = candidate as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof value.code === 'string' && /^\d{5}$/.test(value.code)) {
      return {
        code: value.code,
        ...(typeof value.constraint === 'string' ? { constraint: value.constraint } : {}),
      };
    }
    candidate = value.cause;
  }
  return null;
}

export function asDomainError(error: unknown): DomainError {
  if (error instanceof DomainError) return error;
  const pg = postgresError(error);
  if (pg?.code === '23505') {
    return new DomainError(
      409,
      'UNIQUE_CONFLICT',
      'Conflict',
      (pg.constraint && CONSTRAINT_MESSAGES[pg.constraint]) ?? 'A value conflicts with an existing record.',
    );
  }
  if (pg?.code === '23503') {
    return new DomainError(409, 'REFERENCE_CONFLICT', 'Conflict', 'A referenced catalog record does not exist or is still in use.');
  }
  if (pg?.code === '23514' || pg?.code === '22P02') {
    return new DomainError(400, 'INVALID_CATALOG_VALUE', 'Bad Request', 'A catalog value does not satisfy the database contract.');
  }
  if (pg?.code === '40001' || pg?.code === '40P01') {
    return new DomainError(409, 'CONCURRENT_UPDATE', 'Conflict', 'The catalog changed at the same time. Retry the request.');
  }
  return new DomainError(500, 'INTERNAL_ERROR', 'Internal Server Error', 'The server could not complete the request.');
}
