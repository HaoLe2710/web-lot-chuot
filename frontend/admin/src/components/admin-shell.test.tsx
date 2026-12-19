import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  get: vi.fn(),
  readiness: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/products',
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock('@/lib/api', () => ({ api: { GET: mocks.get } }));
vi.mock('@/lib/backend-readiness', () => ({ waitForAdminApiReadiness: mocks.readiness }));

import { AdminShell } from './admin-shell';

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AdminShell readiness and session recovery', () => {
  it('offers a bounded reconnect action without redirecting to sign-in', async () => {
    mocks.readiness.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mocks.get.mockResolvedValue({
      response: new Response(null, { status: 200 }),
      data: { data: { user: { displayName: 'Admin', email: 'admin@example.com' } } },
    });

    render(<AdminShell><input aria-label="Bản nháp" defaultValue="Nội dung đang nhập" /></AdminShell>);

    expect((await screen.findByRole('alert')).textContent).toContain('Phiên đăng nhập chưa bị xóa.');
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Thử kết nối lại' }));

    const draft = await screen.findByLabelText('Bản nháp');
    expect((draft as HTMLInputElement).value).toBe('Nội dung đang nhập');
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('keeps the current Admin page on a session lookup timeout', async () => {
    mocks.readiness.mockResolvedValue(true);
    mocks.get.mockResolvedValue({
      response: new Response(JSON.stringify({ code: 'API_UNAVAILABLE' }), { status: 503 }),
      error: { code: 'API_UNAVAILABLE' },
    });

    render(<AdminShell><input aria-label="Bản nháp" defaultValue="Nội dung đang nhập" /></AdminShell>);

    expect((await screen.findByRole('alert')).textContent).toContain('Phiên đăng nhập chưa bị xóa.');
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Đăng nhập' })).toBeNull();
  });
});
