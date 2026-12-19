import { describe, expect, it, vi } from 'vitest';
import { waitForAdminApiReadiness } from './backend-readiness';

describe('waitForAdminApiReadiness', () => {
  it('retries only the readiness GET until the API returns success', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { status: 'ready' } }), { status: 200 }));
    const onRetry = vi.fn();

    await expect(waitForAdminApiReadiness({ fetcher, maxAttempts: 3, retryDelayMs: 0, onRetry })).resolves.toBe(true);

    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.map((call) => [call[0], call[1]?.method])).toEqual([
      ['/api/v1/health/ready', 'GET'],
      ['/api/v1/health/ready', 'GET'],
      ['/api/v1/health/ready', 'GET'],
    ]);
    expect(onRetry.mock.calls).toEqual([[2, 3], [3, 3]]);
  });

  it('stops after the bounded attempt limit when the API stays unavailable', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('network unavailable'));
    const onRetry = vi.fn();

    await expect(waitForAdminApiReadiness({ fetcher, maxAttempts: 10_000, retryDelayMs: 0, onRetry })).resolves.toBe(false);

    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(onRetry).toHaveBeenCalledTimes(5);
  });
});
