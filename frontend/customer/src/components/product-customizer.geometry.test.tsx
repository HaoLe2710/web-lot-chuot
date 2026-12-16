import { describe, expect, it } from 'vitest';
import { matPhysicalDimensions } from './product-customizer';

describe('desk mat physical geometry', () => {
  it.each([
    [{ length: 600, width: 300, thickness: 4 }, [0.6, 0.3, 0.004]],
    [{ length: 900, width: 400, thickness: 4 }, [0.9, 0.4, 0.004]],
    [{ length: 1200, width: 600, thickness: 4 }, [1.2, 0.6, 0.004]],
    [{ length: 500, width: 500, thickness: 3 }, [0.5, 0.5, 0.003]],
  ])('keeps %o in meters without assigning thickness to an edge axis', (input, expected) => {
    expect(Object.values(matPhysicalDimensions(input))).toEqual(expected);
  });
});
