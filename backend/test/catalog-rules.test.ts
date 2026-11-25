import { describe, expect, it } from 'vitest';
import type { ProductMetadataRow } from '../core/repositories/catalog-store.js';
import { DomainError } from '../core/shared/domain-error.js';
import {
  normalizeDefaultMetadata,
  normalizeOptionConfig,
  normalizeVndPrice,
  validateCode,
  validateDefaultMetadata,
  buildStockIdentity,
  deriveProductOptionConfig,
  descriptiveProductMetadata,
  projectProductMetadataToOwnedFields,
  validateMetadataConfig,
  validateOptionValues,
  validatePrintConfig,
  validateProductMetadata,
  validateSlug,
} from '../ecommerce/catalog/rules.js';

function expectInvalid(work: () => unknown, status = 400): void {
  try {
    work();
    throw new Error('Expected an invalid catalog value to be rejected.');
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).status).toBe(status);
  }
}

function definition(overrides: Partial<ProductMetadataRow> = {}): ProductMetadataRow {
  return {
    id: 'pmd_test',
    code: 'material',
    name: 'Material',
    dataType: 'text',
    config: { schemaVersion: 1, required: true, minLength: 3, maxLength: 40 },
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('catalog value rules', () => {
  it('normalizes codes and slugs but rejects ambiguous separators', () => {
    expect(validateCode('  cotton_60  ', 'Code')).toBe('cotton_60');
    expect(validateSlug('  soft-canvas  ')).toBe('soft-canvas');
    expect(() => validateCode('Cotton-60', 'Code')).toThrow(DomainError);
    expect(() => validateSlug('soft--canvas')).toThrow(DomainError);
  });

  it('normalizes legacy empty metadata and option configuration', () => {
    expect(normalizeDefaultMetadata({})).toEqual({ schemaVersion: 1, fields: [], attributes: [] });
    expect(normalizeOptionConfig({})).toEqual({ schemaVersion: 1, options: [] });
    expect(validateMetadataConfig('text', {})).toEqual({ schemaVersion: 1 });
  });

  it('validates typed metadata and enforces required fields, limits, and allowed choices', () => {
    const metadata = [
      definition(),
      definition({
        id: 'pmd_finish',
        code: 'finish',
        name: 'Finish',
        dataType: 'select',
        config: { schemaVersion: 1, options: [{ value: 'matte', label: 'Matte' }] },
      }),
      definition({
        id: 'pmd_width',
        code: 'width_mm',
        name: 'Width',
        dataType: 'number',
        config: { schemaVersion: 1, min: 10, max: 1000, step: 10, unit: 'mm' },
      }),
    ];
    const defaults = { schemaVersion: 1 as const, fields: ['material', 'finish', 'width_mm'], attributes: ['material', 'finish', 'width_mm'].map((code) => ({ code, required: false, roles: ['descriptive' as const] })) };
    expect(validateProductMetadata({ material: 'Canvas', finish: 'matte', width_mm: 900 }, defaults, metadata)).toEqual({
      material: 'Canvas', finish: 'matte', width_mm: 900,
    });
    expectInvalid(() => validateProductMetadata({ material: 42, finish: 'matte', width_mm: 900 }, defaults, metadata));
    expectInvalid(() => validateProductMetadata({ material: 'x', finish: 'matte', width_mm: 900 }, defaults, metadata));
    expectInvalid(() => validateProductMetadata({ material: 'Canvas', finish: 'gloss', width_mm: 900 }, defaults, metadata));
    expectInvalid(() => validateProductMetadata({ material: 'Canvas', finish: 'matte', width_mm: 905 }, defaults, metadata));
    expectInvalid(() => validateProductMetadata({ material: 'Canvas', extra: true }, defaults, metadata));
  });

  it('requires numeric physical identities to declare a canonical unit and decimal precision', () => {
    const numeric = definition({
      id: 'pmd_width', code: 'width_mm', name: 'Width', dataType: 'number',
      config: { schemaVersion: 1, required: true, min: 0, max: 1000, step: 0.1, precision: 1, unit: 'mm' },
    });
    const color = definition({
      id: 'pmd_color', code: 'color', name: 'Color', dataType: 'select',
      config: { schemaVersion: 1, required: true, options: [{ value: 'black', label: 'Black' }] },
    });
    const defaults = {
      schemaVersion: 2 as const,
      attributes: [
        { code: 'width_mm', required: true, roles: ['stock_identity' as const, 'customer_selectable' as const] },
        { code: 'color', required: true, roles: ['stock_identity' as const] },
      ],
    };
    const definitions = [numeric, color];
    const validatedDefaults = validateDefaultMetadata(defaults, definitions);
    expect(buildStockIdentity('pty_test', validatedDefaults, definitions, { width_mm: 12.3, color: 'black' }).identityKey)
      .toBe(buildStockIdentity('pty_test', validatedDefaults, definitions, { color: 'black', width_mm: 12.3 }).identityKey);
    expect(deriveProductOptionConfig(validatedDefaults, [numeric], [{ width_mm: '12.3' }]).options[0]?.valueLabels)
      .toEqual({ '12.3': '12.3 mm' });
    expectInvalid(() => validateDefaultMetadata(defaults, [definition({ ...numeric, config: { schemaVersion: 1, required: true, unit: 'mm' } }), color]));
    expectInvalid(() => validateProductMetadata({ width_mm: 12.34, color: 'black' }, validatedDefaults, definitions));
    expectInvalid(() => validateMetadataConfig('number', { schemaVersion: 1, precision: 1, step: 0.25 }));
  });

  it('keeps physical identity values out of Product-owned metadata, including legacy D+S rules', () => {
    const design = definition({
      id: 'pmd_design', code: 'design_finish', name: 'Finish', dataType: 'text',
      config: { schemaVersion: 1, required: false },
    });
    const size = definition({
      id: 'pmd_size', code: 'size_mm', name: 'Size', dataType: 'number',
      config: { schemaVersion: 1, required: true, min: 1, unit: 'mm', precision: 0 },
    });
    const defaults = validateDefaultMetadata({
      schemaVersion: 2,
      attributes: [
        { code: 'design_finish', required: false, roles: ['descriptive'] },
        { code: 'size_mm', required: true, roles: ['descriptive', 'stock_identity'] },
      ],
    }, [design, size]);
    const owned = descriptiveProductMetadata(defaults);

    expect(owned.fields).toEqual(['design_finish']);
    expect(projectProductMetadataToOwnedFields({ design_finish: 'matte', size_mm: 900, old_size: 800 }, owned))
      .toEqual({ design_finish: 'matte' });
    expect(validateProductMetadata({ design_finish: 'matte' }, owned, [design, size]))
      .toEqual({ design_finish: 'matte' });
  });

  it('validates variant option combinations and generates order-independent keys', () => {
    const config = {
      schemaVersion: 1,
      options: [
        { code: 'size', label: 'Size', values: ['Small', 'Large'], required: true },
        { code: 'color', label: 'Color', values: ['Black', 'White'] },
      ],
    };
    const first = validateOptionValues({ size: 'Large', color: 'Black' }, config);
    const reversed = validateOptionValues({ color: 'Black', size: 'Large' }, config);
    expect(first.values).toEqual({ size: 'Large', color: 'Black' });
    expect(first.key).toBe(reversed.key);
    expect(first.key).toMatch(/^[0-9a-f]{64}$/);
    expectInvalid(() => validateOptionValues({ color: 'Black' }, config));
    expectInvalid(() => validateOptionValues({ size: 'Huge' }, config));
  });

  it('keeps VND arithmetic in whole đồng and rejects unsafe fractional values', () => {
    expect(normalizeVndPrice('0')).toBe('0.00');
    expect(normalizeVndPrice('199000')).toBe('199000.00');
    expect(normalizeVndPrice('199000.00')).toBe('199000.00');
    expectInvalid(() => normalizeVndPrice('199000.50'));
    expectInvalid(() => normalizeVndPrice('-1'));
    expectInvalid(() => normalizeVndPrice('0199000'));
  });

  it('accepts only the versioned internal print note contract', () => {
    expect(validatePrintConfig({ schemaVersion: 1, notes: 'No production dimensions confirmed.' })).toEqual({
      schemaVersion: 1, notes: 'No production dimensions confirmed.',
    });
    expect(validatePrintConfig(null)).toBeNull();
    expectInvalid(() => validatePrintConfig({ schemaVersion: 1, dpi: 300 }));
  });
});
