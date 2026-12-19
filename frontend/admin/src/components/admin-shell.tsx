'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, Boxes, ClipboardList, LogOut, Menu, Package, Shapes, Tags, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { waitForAdminApiReadiness } from '@/lib/backend-readiness';

const navigationGroups: Array<{ title: string; items: Array<{ href: string; label: string; icon: LucideIcon }> }> = [
  { title: 'Tổng quan', items: [{ href: '/', label: 'Bảng điều khiển', icon: BarChart3 }] },
  { title: 'Sản phẩm', items: [{ href: '/products', label: 'Sản phẩm', icon: Package }, { href: '/categories', label: 'Danh mục', icon: Tags }] },
  { title: 'Cấu hình', items: [{ href: '/product-types', label: 'Loại sản phẩm', icon: Shapes }, { href: '/metadata', label: 'Thuộc tính', icon: Boxes }] },
  { title: 'Kho hàng', items: [{ href: '/inventory', label: 'Phôi và tồn kho', icon: Boxes }] },
  { title: 'Vận hành', items: [{ href: '/orders', label: 'Đơn hàng', icon: ClipboardList }] },
];
const navigation = navigationGroups.flatMap((group) => group.items);

function itemIsActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [state, setState] = useState<'checking' | 'ready' | 'error'>('checking');
  const [statusMessage, setStatusMessage] = useState('Đang kiểm tra khả năng sẵn sàng của API…');
  const [error, setError] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  async function checkSession() {
    setState('checking');
    setError('');
    setStatusMessage('Đang kiểm tra khả năng sẵn sàng của API…');
    const isBackendReady = await waitForAdminApiReadiness({
      onRetry: (nextAttempt, maxAttempts) => {
        setStatusMessage(`API chưa sẵn sàng. Đang thử lại (${nextAttempt}/${maxAttempts})…`);
      },
    });
    if (!isBackendReady) {
      setError('API quản trị chưa phản hồi. Phiên đăng nhập chưa bị xóa. Thử kết nối lại sau ít phút.');
      setState('error');
      return;
    }
    setStatusMessage('API đã sẵn sàng. Đang xác minh phiên quản trị…');

    try {
      const result = await api.GET('/api/v1/admin/auth/me');
      if (result.response.status === 401) {
        router.replace('/login');
        return;
      }
      if (result.error || !result.data) {
        setError('Không thể xác minh phiên quản trị vì API không phản hồi. Phiên đăng nhập chưa bị xóa.');
        setState('error');
        return;
      }
      setUserName(result.data.data.user.displayName ?? result.data.data.user.email);
      setState('ready');
    } catch {
      setError('Không thể xác minh phiên quản trị vì API không phản hồi. Phiên đăng nhập chưa bị xóa.');
      setState('error');
    }
  }

  useEffect(() => { void checkSession(); }, []);
  useEffect(() => { setMobileOpen(false); }, [pathname]);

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

  if (state === 'checking') return <main className="grid min-h-screen place-items-center bg-page p-6"><p role="status" aria-live="polite" className="text-sm text-muted">{statusMessage}</p></main>;
  if (state === 'error') return <main className="grid min-h-screen place-items-center bg-page p-6"><section className="w-full max-w-md border border-line bg-white p-6"><h1 className="text-xl font-semibold">Không thể kết nối khu vực quản trị</h1><p role="alert" className="mt-2 text-sm text-muted">{error}</p><button className="mt-5 min-h-11 bg-vivid-cobalt px-4 text-sm font-semibold text-white" onClick={() => void checkSession()}>Thử kết nối lại</button></section></main>;

  const current = navigation.find((item) => itemIsActive(pathname, item.href));
  const navContent = <nav aria-label="Điều hướng quản trị" className="space-y-6">
    {navigationGroups.map((group) => <section key={group.title}>
      <h2 className="px-3 text-xs font-medium text-muted">{group.title}</h2>
      <ul className="mt-2 space-y-1">
        {group.items.map(({ href, label, icon: Icon }) => {
          const active = itemIsActive(pathname, href);
          return <li key={href}><Link href={href} aria-current={active ? 'page' : undefined} className={`flex min-h-11 items-center gap-3 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vivid-cobalt active:opacity-90 ${active ? 'bg-ice-white text-vivid-cobalt' : 'text-deep-ink/75 hover:bg-ice-white hover:text-deep-ink'}`}><Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.8} /><span>{label}</span></Link></li>;
        })}
      </ul>
    </section>)}
  </nav>;

  return <div className="min-h-screen bg-page text-deep-ink lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)]">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-vivid-cobalt">Bỏ qua điều hướng</a>
    <aside className="hidden border-r border-line bg-white px-3 py-5 lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto">
      <Link href="/" className="mb-8 flex h-10 items-center gap-3 px-3 font-semibold tracking-tight"><span className="grid h-8 w-8 place-items-center bg-vivid-cobalt text-sm font-bold text-white">P</span><span>POD Commerce</span></Link>
      {navContent}
    </aside>
    <div className="min-w-0">
      <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-white px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" aria-label={mobileOpen ? 'Đóng điều hướng' : 'Mở điều hướng'} aria-expanded={mobileOpen} onClick={() => setMobileOpen((open) => !open)} className="grid h-10 w-10 shrink-0 place-items-center border border-line lg:hidden">{mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}</button>
          <Link href="/" className="grid h-8 w-8 shrink-0 place-items-center bg-vivid-cobalt text-sm font-bold text-white lg:hidden">P</Link>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{current?.label ?? 'Quản trị'}</p>
            {pathname !== '/' && <p className="truncate text-xs text-muted">POD Commerce / {current?.label ?? 'Quản trị'}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-4"><span className="hidden max-w-56 truncate text-xs text-muted sm:block">{userName}</span><button type="button" onClick={() => void signOut()} className="inline-flex min-h-10 items-center gap-2 border border-line px-3 text-xs font-semibold hover:bg-ice-white"><LogOut aria-hidden="true" className="h-4 w-4" /><span>Đăng xuất</span></button></div>
      </header>
      {mobileOpen && <div className="border-b border-line bg-white px-3 py-4 lg:hidden">{navContent}</div>}
      <main id="main-content" className="min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</main>
    </div>
  </div>;
}
