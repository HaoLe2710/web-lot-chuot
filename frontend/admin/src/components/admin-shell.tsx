'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';

const navigationGroups = [
  { title: 'Tổng quan', items: [{ href: '/', label: 'Bảng điều khiển', icon: '◫' }] },
  { title: 'Sản phẩm', items: [{ href: '/products', label: 'Sản phẩm', icon: '▧' }, { href: '/categories', label: 'Danh mục', icon: '⌘' }] },
  { title: 'Cấu hình sản phẩm', items: [{ href: '/product-types', label: 'Loại sản phẩm', icon: '◈' }, { href: '/metadata', label: 'Thư viện thuộc tính', icon: '≋' }] },
  { title: 'Kho hàng', items: [{ href: '/inventory', label: 'Phôi và tồn kho', icon: '▤' }] },
];
const navigation = navigationGroups.flatMap((group) => group.items);

export function AdminShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [state, setState] = useState<'checking' | 'ready' | 'error'>('checking');
  const [error, setError] = useState('');

  async function checkSession() {
    setState('checking');
    const result = await api.GET('/api/v1/admin/auth/me');
    if (result.response.status === 401) {
      router.replace('/login');
      return;
    }
    if (result.error || !result.data) {
      setError('Không thể xác minh phiên quản trị. Hãy thử lại.');
      setState('error');
      return;
    }
    setUserName(result.data.data.user.displayName ?? result.data.data.user.email);
    setState('ready');
  }

  useEffect(() => {
    void checkSession();
    // The protected shell validates the HttpOnly session through the same-origin BFF.
  }, []);

  async function signOut() {
    await fetch('/api/v1/admin/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
    });
    router.replace('/login');
    router.refresh();
  }

  if (state === 'checking') {
    return <main className="grid min-h-screen place-items-center bg-ice-white p-6"><p role="status" className="text-sm text-muted">Đang xác minh quyền quản trị…</p></main>;
  }
  if (state === 'error') {
    return <main className="grid min-h-screen place-items-center bg-ice-white p-6"><section className="w-full max-w-md rounded-3xl border border-line bg-white p-7"><h1 className="text-xl font-semibold">Không thể tải khu vực quản trị</h1><p className="mt-2 text-sm text-muted">{error}</p><button className="mt-5 min-h-11 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white" onClick={() => void checkSession()}>Thử lại</button><a className="ml-4 text-sm font-medium text-vivid-cobalt" href="/login">Đăng nhập</a></section></main>;
  }

  return (
    <div className="min-h-screen bg-ice-white text-deep-ink lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="border-b border-line bg-white px-4 py-4 lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r lg:px-5 lg:py-7">
        <a href="/" className="flex items-center gap-3 px-2 font-semibold tracking-tight">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-vivid-cobalt text-lg font-bold text-white">P</span>
          <span>Studio quản trị</span>
        </a>
        <nav aria-label="Điều hướng quản trị" className="mt-7 space-y-5">
          {navigationGroups.map((group) => <section key={group.title} aria-label={group.title}>
            <h2 className="px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{group.title}</h2>
            <ul className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
              {group.items.map((item) => {
                const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                return <li key={item.href}><a href={item.href} aria-current={active ? 'page' : undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt ${active ? 'bg-[#EAF0FF] text-vivid-cobalt' : 'text-deep-ink/75 hover:bg-ice-white hover:text-deep-ink'}`}><span aria-hidden="true" className="w-4 text-center text-base">{item.icon}</span>{item.label}</a></li>;
              })}
            </ul>
          </section>)}
        </nav>
        <div className="mt-7 hidden rounded-2xl bg-sunny-yellow/60 p-4 text-xs leading-5 text-deep-ink lg:block">
          <p className="font-semibold">Studio POD</p>
          <p className="mt-1">Quản lý danh mục và sản phẩm qua API đã xác thực.</p>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-line bg-white/90 px-4 sm:px-7 lg:px-10">
          <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">Không gian làm việc</p><p className="mt-0.5 text-sm font-semibold">{navigation.find((item) => item.href === '/' ? pathname === '/' : pathname.startsWith(item.href))?.label ?? 'Danh mục'}</p></div>
          <div className="flex items-center gap-3"><span className="hidden max-w-52 truncate text-xs text-muted sm:inline">{userName}</span><button onClick={() => void signOut()} className="min-h-10 rounded-xl border border-line bg-white px-3 text-xs font-semibold hover:bg-ice-white">Đăng xuất</button></div>
        </header>
        <main className="min-w-0 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">{children}</main>
      </div>
    </div>
  );
}
