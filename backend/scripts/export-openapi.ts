import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { CatalogRouteServices } from '../ecommerce/catalog/routes.js';
import type { IdentityService } from '../identity/identity-service.js';
import type { ProductMediaService } from '../ecommerce/catalog/product-media-service.js';
import type { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import type { CartCheckoutOrderServices } from '../ecommerce/cart-checkout-orders/routes.js';

const unavailable = async (): Promise<never> => {
  throw new Error('OpenAPI schema export does not execute application services.');
};

const identity = {
  login: unavailable,
  refresh: unavailable,
  logout: unavailable,
  authenticate: unavailable,
  requirePermission: unavailable,
  bootstrapAdmin: unavailable,
  seedAdminPermissions: unavailable,
} as unknown as IdentityService;
const catalog = {
  taxonomy: {},
  products: {},
} as unknown as CatalogRouteServices;
const productMedia = {} as unknown as ProductMediaService;
const inventory = {} as unknown as InventoryService;
const commerce = { cart: {}, checkout: {}, orders: {}, payments: {}, shipments: {} } as unknown as CartCheckoutOrderServices;

const app = await buildApp({
  config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
  identity,
  catalog,
  productMedia,
  inventory,
  commerce,
});

try {
  await app.ready();
  const output = resolve(process.cwd(), 'openapi.json');
  await mkdir(resolve(output, '..'), { recursive: true });
  await writeFile(output, `${JSON.stringify(app.swagger(), null, 2)}\n`, 'utf8');
} finally {
  await app.close();
}
