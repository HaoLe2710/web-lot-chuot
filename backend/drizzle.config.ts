import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';
import { createDatabaseTlsSettings } from './core/database/tls.js';
import { loadConfig } from './src/config.js';

const config = loadConfig();
const tls = config.databaseUrl
  ? createDatabaseTlsSettings(
      config.databaseUrl,
      config.databaseSslCaPath,
      config.databaseSslCaBase64,
    )
  : undefined;

export default defineConfig({
  dialect: 'postgresql',
  schema: './core/database/schema/index.ts',
  out: './core/database/migrations',
  strict: true,
  verbose: false,
  ...(tls
    ? {
        dbCredentials: {
          ...tls.connectionFields,
          ssl: tls.ssl,
        },
      }
    : {}),
});
