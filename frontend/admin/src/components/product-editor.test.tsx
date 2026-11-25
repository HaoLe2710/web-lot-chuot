import { describe, expect, it } from 'vitest';
import { suggestVariantSku } from './product-editor';

describe('suggestVariantSku', () => {
  it('normalizes Vietnamese product names and inventory codes into editable SKU suggestions', () => {
    expect(suggestVariantSku('Cà phê Đà Nẵng', 'MAT 001')).toBe('CA-PHE-DA-NANG-MAT-001');
  });

  it('keeps the suggestion within the supported length bound', () => {
    expect(suggestVariantSku('P'.repeat(48), 'M'.repeat(80)).length).toBeLessThanOrEqual(100);
  });
});
