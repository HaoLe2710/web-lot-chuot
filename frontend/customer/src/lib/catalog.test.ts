import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPublicProducts } from './catalog.js';

describe('customer catalog API errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns a useful unavailable state when the catalog API cannot be reached', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://127.0.0.1:4000/api/v1');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')));

    await expect(getPublicProducts({ page: 1, pageSize: 24 })).resolves.toEqual({
      ok: false,
      message: 'Không thể kết nối catalog. Vui lòng thử lại sau.',
    });
  });
});
