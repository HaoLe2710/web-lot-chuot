/**
 * Local-only presentation artwork for the seeded demo catalog.
 *
 * These files intentionally never become product_media records. The real
 * catalog API remains the source of truth for product names, prices,
 * categories and variants while this mapping keeps the local visual review
 * useful until approved Cloudinary media exists.
 */
const visualFiles = [
  '/demo-local-art/cobalt-rift.png',
  '/demo-local-art/bamboo-circle.png',
  '/demo-local-art/star-fox.png',
  '/demo-local-art/abstract-grid.png',
  '/demo-local-art/terrazzo-wave.png',
  '/demo-local-art/moss-valley.png',
] as const;

const namedVisuals: Record<string, string> = {
  'local-demo-enso-stillness': '/demo-local-art/bamboo-circle.png',
  'local-demo-bamboo-wind': '/demo-local-art/product-12-bamboo-moon.png',
  'local-demo-coastal-dawn': '/demo-local-art/product-10-coral-lake.png',
  'local-demo-moss-valley': '/demo-local-art/moss-valley.png',
  'local-demo-gradient-field': '/demo-local-art/product-11-cobalt-sand.png',
  'local-demo-terrazzo-wave': '/demo-local-art/terrazzo-wave.png',
  'local-demo-orbit-study': '/demo-local-art/product-01-arch.png',
  'local-demo-chroma-fold': '/demo-local-art/product-03-paper-cut.png',
  'local-demo-forest-sprite': '/demo-local-art/product-05-mountain.png',
  'local-demo-moon-apothecary': '/demo-local-art/product-13-fox-spirit.png',
  'local-demo-cloud-runner': '/demo-local-art/product-06-sky-courier.png',
  'local-demo-star-kitsune': '/demo-local-art/star-fox.png',
  'local-demo-arcade-surge': '/demo-local-art/cobalt-rift.png',
  'local-demo-night-signal': '/demo-local-art/product-02-circuit.png',
  'local-demo-mecha-pulse': '/demo-local-art/product-09-topo-route.png',
  'local-demo-neon-rift': '/demo-local-art/product-07-graphite-grid.png',
  'local-demo-soft-blocks': '/demo-local-art/product-08-stone-arcs.png',
  'local-demo-studio-lines': '/demo-local-art/product-14-bauhaus.png',
  'local-demo-mono-arch': '/demo-local-art/abstract-grid.png',
  'local-demo-paper-grid': '/demo-local-art/product-04-ink-wave.png',
};

export function getDemoVisual(slug: string, index = 0): string | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  return namedVisuals[slug] ?? visualFiles[index % visualFiles.length];
}
