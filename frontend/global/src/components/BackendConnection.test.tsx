import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackendConnection } from './BackendConnection.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BackendConnection', () => {
  it('checks the configured API and shows the live health response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { status: 'ok' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<BackendConnection apiBaseUrl="http://localhost:4000/api/v1/" />);

    expect(await screen.findByText('Backend đã phản hồi')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/health',
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('shows a clear error when the API does not respond', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')));

    render(<BackendConnection apiBaseUrl="http://localhost:4000/api/v1" />);

    expect(await screen.findByText('Không kết nối được backend')).toBeTruthy();
  });

  it('explains when no API base URL is configured', async () => {
    render(<BackendConnection apiBaseUrl="" />);

    expect(await screen.findByText('Chưa cấu hình NEXT_PUBLIC_API_BASE_URL')).toBeTruthy();
  });
});
