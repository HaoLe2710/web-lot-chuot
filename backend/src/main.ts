import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

async function start(): Promise<void> {
  const config = loadConfig();
  const database = config.databaseUrl ? createDatabaseClient(config) : undefined;
  const app = await buildApp({ config, ...(database ? { database } : {}) });
  let closing: Promise<void> | undefined;

  const shutdown = (signal: NodeJS.Signals): void => {
    app.log.info({ signal }, 'Shutdown requested');
    closing ??= app.close().then(() => undefined);
    void closing.catch(() => {
      process.exitCode = 1;
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  try {
    await app.listen({ host: config.host, port: config.port });
  } catch {
    app.log.error('API startup failed.');
    await app.close();
    process.exitCode = 1;
  }
}

void start().catch(() => {
  process.stderr.write('API configuration or startup failed.\n');
  process.exitCode = 1;
});
