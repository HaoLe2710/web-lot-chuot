import { describe, expect, it } from 'vitest';
import { formatPriceRange, formatVnd } from './formatVnd.js';

describe('VND formatting', () => {
  it('formats whole đồng without floating point conversion', () => {
    expect(formatVnd('199000')).toContain('199');
    expect(formatVnd('9007199254740993')).toContain('9.007.199.254.740.993');
  });

  it('preserves fractional API values exactly when present', () => {
    expect(formatVnd('999.5')).toContain('999,50');
  });

  it('formats a single value or range without collapsing distinct decimal values', () => {
    expect(formatPriceRange('100.00', '100.00')).toContain('100');
    expect(formatPriceRange('100.00', '200.00')).toContain('–');
    expect(formatPriceRange(null, null)).toBe('Giá chưa được cập nhật');
  });
});
