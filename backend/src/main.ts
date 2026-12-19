import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { DatabaseClient } from '../core/database/client.js';
import type { IdentityStore } from '../core/repositories/identity-store.js';
import type { AppDependencies } from './app.js';
import type { StartupDiagnostic, StartupStage } from './startup-diagnostics.js';
import { createStartupDiagnostic } from './startup-diagnostics.js';
import type { StoragePort } from '../core/contracts/storage.js';
import type { ProductMediaService } from '../ecommerce/catalog/product-media-service.js';
import type { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import type { CartCheckoutOrderServices } from '../ecommerce/cart-checkout-orders/routes.js';

export interface ApiStartupOptions {
  env?: NodeJS.ProcessEnv;
  installSignalHandlers?: boolean;
  diagnosticWriter?: (diagnostic: StartupDiagnostic) => void;
}

function writeDiagnostic(diagnostic: StartupDiagnostic): void {
  process.stderr.write(`${JSON.stringify(diagnostic)}\n`);
}

function reportDiagnostic(
  level: StartupDiagnostic['level'],
  event: StartupDiagnostic['event'],
  stage: StartupStage,
  error: unknown,
  app: FastifyInstance | undefined,
  writer: ApiStartupOptions['diagnosticWriter'],
): void {
  const diagnostic = createStartupDiagnostic(level, event, stage, error);
  if (writer) {
    try {
      writer(diagnostic);
      return;
    } catch {
      writeDiagnostic(diagnostic);
      return;
    }
  }

  if (!app) {
    writeDiagnostic(diagnostic);
    return;
  }

  const message = level === 'error' ? 'API startup failed.' : 'API startup warning.';
  const fields = {
    event: diagnostic.event,
    stage: diagnostic.stage,
    errorName: diagnostic.errorName,
    errorCode: diagnostic.errorCode,
  };
  if (level === 'error') app.log.error(fields, message);
  else app.log.warn(fields, message);
}

function installShutdownHandlers(
  app: FastifyInstance,
  diagnosticWriter: ApiStartupOptions['diagnosticWriter'],
): void {
  let closing: Promise<void> | undefined;
  const shutdown = (signal: NodeJS.Signals): void => {
    app.log.info({ signal }, 'Shutdown requested.');
    closing ??= app.close().catch((error: unknown) => {
      reportDiagnostic('error', 'api_startup_failed', 'shutdown', error, app, diagnosticWriter);
      process.exitCode = 1;
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

/**
 * Loads dependencies inside their startup stages so module loading failures,
 * including native addon failures, are covered by the same safe diagnostics.
 */
export async function runApiStartup(
  options: ApiStartupOptions = {},
): Promise<FastifyInstance | undefined> {
  let stage: StartupStage = 'configuration';
  let database: DatabaseClient | undefined;
  let app: FastifyInstance | undefined;
  let storage: StoragePort | undefined;

  try {
    await import('dotenv/config');
    const { loadConfig, AppConfigurationError } = await import('./config.js');
    const config = loadConfig(options.env ?? process.env);

    stage = 'identity_configuration';
    if (config.databaseUrl && !config.authJwtSecret) {
      throw new AppConfigurationError(
        'AUTH_JWT_SECRET_REQUIRED',
        'AUTH_JWT_SECRET is required when the catalog database is configured.',
      );
    }

    if (config.cloudinary) {
      stage = 'media_storage';
      const { createCloudinaryStorage } = await import('../core/infrastructure/storage/cloudinary-storage.js');
      storage = createCloudinaryStorage(config.cloudinary);
    }

    stage = 'database_configuration';
    if (config.databaseUrl) {
      const { createDatabaseClient } = await import('../core/database/client.js');
      database = createDatabaseClient(config);
    }

    let adminWritesEnabled = true;
    let roleInspectionFailed = false;
    stage = 'database_inspection';
    if (database && config.nodeEnv === 'production') {
      try {
        const inspection = await database.inspect();
        adminWritesEnabled = !(
          inspection.databaseRoleIsSuperuser ||
          inspection.databaseRoleCanCreateDatabase ||
          inspection.databaseRoleCanCreateRole
        );
      } catch (error) {
        adminWritesEnabled = false;
        roleInspectionFailed = true;
        reportDiagnostic(
          'warn',
          'api_startup_warning',
          stage,
          error,
          app,
          options.diagnosticWriter,
        );
      }
    }

    let catalog: AppDependencies['catalog'];
    let productMedia: ProductMediaService | undefined;
    let inventory: InventoryService | undefined;
    let commerce: CartCheckoutOrderServices | undefined;
    let identityStore: IdentityStore | undefined;
    if (database) {
      stage = 'database_services';
      const [
        { createDrizzleCatalogStore },
        { createDrizzleIdentityStore },
        { ProductCatalogService },
        { TaxonomyService },
        { createDrizzleInventoryStore },
        { InventoryService },
        { createDrizzleCommerceStore },
        { CartService },
        { CheckoutService },
        { OrderService },
        { MockPaymentProvider },
        { PaymentService },
        { MockShipmentProvider },
        { ShipmentService },
      ] = await Promise.all([
        import('../core/repositories/drizzle-catalog-store.js'),
        import('../core/repositories/drizzle-identity-store.js'),
        import('../ecommerce/catalog/product-service.js'),
        import('../ecommerce/catalog/taxonomy-service.js'),
        import('../core/repositories/drizzle-inventory-store.js'),
        import('../ecommerce/inventory/inventory-service.js'),
        import('../core/repositories/drizzle-commerce-store.js'),
        import('../ecommerce/cart/cart-service.js'),
        import('../ecommerce/checkout/checkout-service.js'),
        import('../ecommerce/orders/order-service.js'),
        import('../ecommerce/payments/mock-payment-provider.js'),
        import('../ecommerce/payments/payment-service.js'),
        import('../ecommerce/shipments/mock-shipment-provider.js'),
        import('../ecommerce/shipments/shipment-service.js'),
      ]);
      const catalogStore = createDrizzleCatalogStore(database.db);
      identityStore = createDrizzleIdentityStore(database.db);
      inventory = new InventoryService(createDrizzleInventoryStore(database.db), catalogStore);
      const commerceStore = createDrizzleCommerceStore(database.db);
      const cart = new CartService(commerceStore, storage);
      const mockPaymentProvider = new MockPaymentProvider();
      const mockShipmentProvider = new MockShipmentProvider();
      commerce = {
        cart,
        checkout: new CheckoutService(commerceStore, cart, inventory, config.commercePolicy, mockPaymentProvider),
        orders: new OrderService(commerceStore, inventory, config.commercePolicy),
        payments: new PaymentService(commerceStore, mockPaymentProvider, config.commercePolicy.mockPaymentEnabled),
        shipments: new ShipmentService(commerceStore, mockShipmentProvider, config.commercePolicy.mockShipmentEnabled),
      };
      const { ProductMediaService } = await import('../ecommerce/catalog/product-media-service.js');
      const { MediaPathResolver } = await import('../core/shared/media-path-resolver.js');
      productMedia = new ProductMediaService(
        catalogStore,
        new MediaPathResolver(config.mediaPathConfiguration),
        storage,
        config.productMediaMaxPerProduct,
        undefined,
        config.productMediaNamespace,
      );
      catalog = {
        taxonomy: new TaxonomyService(catalogStore),
        products: new ProductCatalogService(catalogStore, storage),
      };
    }

    let identity: AppDependencies['identity'];
    if (identityStore && config.authJwtSecret) {
      stage = 'identity_service';
      const { createIdentityService } = await import('../identity/identity-service.js');
      identity = createIdentityService(identityStore, config.authJwtSecret);
    }

    stage = 'fastify_plugins';
    const { buildApp } = await import('./app.js');
    const appDependencies: AppDependencies = {
      config,
      ...(database ? { database } : {}),
      ...(identity ? { identity } : {}),
      ...(catalog ? { catalog } : {}),
      ...(productMedia ? { productMedia } : {}),
      ...(inventory ? { inventory } : {}),
      ...(commerce ? { commerce } : {}),
      adminWritesEnabled,
    };
    app = await buildApp(appDependencies);

    if (!adminWritesEnabled && !roleInspectionFailed) {
      app.log.warn(
        'Admin catalog writes are disabled because the production database role is not least-privileged.',
      );
    }

    stage = 'listen';
    await app.listen({ host: config.host, port: config.port });
    app.log.info({ stage }, 'API startup completed.');
    if (options.installSignalHandlers !== false) {
      installShutdownHandlers(app, options.diagnosticWriter);
    }
    return app;
  } catch (error) {
    reportDiagnostic(
      'error',
      'api_startup_failed',
      stage,
      error,
      app,
      options.diagnosticWriter,
    );
    try {
      if (app) await app.close();
      else if (database) await database.close();
    } catch (closeError) {
      reportDiagnostic(
        'warn',
        'api_startup_warning',
        'shutdown',
        closeError,
        app,
        options.diagnosticWriter,
      );
    }
    return undefined;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && pathToFileURL(resolve(invokedPath)).href === import.meta.url) {
  void runApiStartup().then((app) => {
    if (!app) process.exitCode = 1;
  }).catch((error: unknown) => {
    writeDiagnostic(createStartupDiagnostic('error', 'api_startup_failed', 'configuration', error));
    process.exitCode = 1;
  });
}
