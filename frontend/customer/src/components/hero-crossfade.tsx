'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';

const HERO_SCROLL_THRESHOLD = 150;

const layers = [
  {
    src: '/storefront-assets/hero-v3.webp',
    alt: 'Original desktop setup with monitor, keyboard, mouse and a wide desk mat',
    className: 'home-hero-layer home-hero-layer--monitor',
  },
  {
    src: '/storefront-assets/hero-v5-waves.webp',
    alt: '',
    className: 'home-hero-layer home-hero-layer--eye',
  },
  {
    src: '/storefront-assets/hero-v5-bands.webp',
    alt: '',
    className: 'home-hero-layer home-hero-layer--moody',
  },
] as const;

export function HeroCrossfade() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY >= HERO_SCROLL_THRESHOLD);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return <div className="home-hero-image" data-scrolled={scrolled}>
    {layers.map((layer, index) => <div key={layer.src} className={layer.className}>
      <Image src={layer.src} alt={layer.alt} fill sizes="100vw" priority={index < 2} className="object-cover" />
    </div>)}
    <span className="sr-only">Hero artwork changes after scrolling past the introduction.</span>
  </div>;
}
