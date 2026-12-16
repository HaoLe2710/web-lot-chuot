import Image from 'next/image';

/**
 * The homepage uses the supplied photorealistic composition as a flat hero
 * asset. Interactive WebGL remains available to the product customizers.
 */
export function HeroCrossfade() {
  return <div className="home-hero-image home-hero-scene" data-hero-asset="photorealistic">
    <Image
      src="/storefront-assets/hero-desk-setup.png"
      alt="Ultrawide monitor, mechanical keyboard, mouse and custom desk mat on a studio desk"
      fill
      sizes="(max-width: 767px) 100vw, 92vw"
      priority
      className="home-hero-flat-image"
    />
  </div>;
}
