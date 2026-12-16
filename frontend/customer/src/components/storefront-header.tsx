'use client';

import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PublicCategory } from '@pod/global';

type StorefrontSection = 'home' | 'products' | 'customize';

const links = [
  { href: '/', label: 'Trang chủ', section: 'home' as const },
  { href: '/products', label: 'Bộ sưu tập', section: 'products' as const },
  { href: '/customize', label: 'Tự thiết kế', section: 'customize' as const },
];

export function StorefrontHeader({ active, categories = [], showMenu = true }: Readonly<{ active?: StorefrontSection; categories?: PublicCategory[]; showMenu?: boolean }>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && !target.closest('.storefront-menu, .storefront-menu-button')) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    menuRef.current?.querySelector<HTMLElement>('a')?.focus();
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  return (
    <header className={`storefront-header${active === 'home' ? ' storefront-header--home' : ''}`}>
      <div className="storefront-announcement">
        Custom desk mats · choose a design or upload your own image
      </div>
      <div className="storefront-header-bar">
        <div className="relative flex min-h-14 items-center justify-center">
          <Link href="/" className="storefront-logo" onClick={() => setMenuOpen(false)}>
            deskmat.io
          </Link>

          {showMenu && <button type="button" aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'} aria-expanded={menuOpen} aria-controls="storefront-menu" className="storefront-menu-button" onClick={() => setMenuOpen((open) => !open)}>
            {menuOpen ? <X className="h-5 w-5" strokeWidth={4} aria-hidden="true" /> : <Menu className="h-5 w-5" strokeWidth={4} aria-hidden="true" />}
          </button>}
        </div>
        {showMenu && menuOpen && <nav ref={menuRef} id="storefront-menu" aria-label="Điều hướng cửa hàng" className="storefront-menu">
          {links.map((link) => <Link key={link.href} href={link.href} aria-current={active === link.section ? 'page' : undefined} className="flex min-h-11 items-center justify-center border-b border-line text-sm font-medium text-ink last:border-b-0 hover:bg-subtle" onClick={() => setMenuOpen(false)}>
            {link.label}
          </Link>)}
          {categories.map((category) => <Link key={category.id} href={`/products?categoryId=${encodeURIComponent(category.id)}`} className="flex min-h-11 items-center justify-center border-b border-line text-sm font-medium text-ink last:border-b-0 hover:bg-subtle" onClick={() => setMenuOpen(false)}>
            {category.name.replace('Local Demo · ', '')}
          </Link>)}
        </nav>}
      </div>
    </header>
  );
}
