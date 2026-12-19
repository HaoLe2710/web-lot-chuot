import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildDatabaseTlsSettings,
  createDatabaseTlsSettings,
  normalizeDatabaseUrlForTls,
  resolveDatabaseSslCaPath,
} from '../core/database/tls.js';

const databaseUrl =
  'postgres://test-user@db.example.com:5432/test_db' +
  '?sslmode=require&sslrootcert=other-ca.pem&sslcert=client.crt&sslkey=client.key' +
  '&ssl=1&uselibpqcompat=true&application_name=pod-test';
const testCaCertificate = readFileSync(
  new URL('./fixtures/test-ca.fixture', import.meta.url),
  'utf8',
);

describe('database TLS configuration', () => {
  it('resolves relative CA paths from the backend package root', () => {
    expect(resolveDatabaseSslCaPath('./certs/aiven-ca.pem')).toMatch(
      /web-lot-chuot[\\/]backend[\\/]certs[\\/]aiven-ca\.pem$/,
    );
    expect(resolveDatabaseSslCaPath()).toMatch(
      /web-lot-chuot[\\/]backend[\\/]certs[\\/]aiven-ca\.pem$/,
    );
  });

  it('reports the exact backend CA file when the configured certificate is missing', () => {
    expect(() =>
      createDatabaseTlsSettings(databaseUrl, './certs/not-present.pem'),
    ).toThrow('PostgreSQL CA certificate file is missing: backend/certs/not-present.pem.');
  });

  it('loads and validates a CA certificate from DATABASE_SSL_CA_PATH', () => {
    const settings = createDatabaseTlsSettings(
      databaseUrl,
      './test/fixtures/test-ca.fixture',
    );

    expect(settings.ssl.ca).toBe(testCaCertificate);
    expect(settings.ssl.rejectUnauthorized).toBe(true);
    expect(settings.caPath).toMatch(/backend[\\/]test[\\/]fixtures[\\/]test-ca\.fixture$/);
  });

  it('prefers a valid DATABASE_SSL_CA_BASE64 value over DATABASE_SSL_CA_PATH', () => {
    const encodedCa = Buffer.from(testCaCertificate).toString('base64');
    const settings = createDatabaseTlsSettings(
      databaseUrl,
      './certs/path-that-must-not-be-read.pem',
      encodedCa,
    );

    expect(settings.ssl.ca).toBe(testCaCertificate);
    expect(settings.ssl.rejectUnauthorized).toBe(true);
    expect(settings.ssl.servername).toBe('db.example.com');
    expect(settings.caPath).toBeUndefined();
  });

  it('rejects malformed Base64 without exposing the supplied value', () => {
    expect(() =>
      createDatabaseTlsSettings(databaseUrl, './certs/aiven-ca.pem', 'not base64!'),
    ).toThrow('DATABASE_SSL_CA_BASE64 must be valid Base64-encoded PEM certificate data.');
  });

  it('removes conflicting SSL URI options but preserves unrelated parameters', () => {
    const normalized = new URL(normalizeDatabaseUrlForTls(databaseUrl));

    expect(normalized.hostname).toBe('db.example.com');
    expect(normalized.searchParams.get('application_name')).toBe('pod-test');
    for (const parameter of [
      'ssl',
      'sslcert',
      'sslkey',
      'sslmode',
      'sslrootcert',
      'uselibpqcompat',
    ]) {
      expect(normalized.searchParams.has(parameter)).toBe(false);
    }
  });

  it('requires verified TLS and uses the database hostname for identity checks', () => {
    const settings = buildDatabaseTlsSettings(databaseUrl, 'test CA bundle');
    const normalized = new URL(settings.connectionString);

    expect(settings.ssl.ca).toBe('test CA bundle');
    expect(settings.ssl.rejectUnauthorized).toBe(true);
    expect(settings.ssl.servername).toBe('db.example.com');
    expect(settings.ssl.minVersion).toBe('TLSv1.2');
    expect(normalized.searchParams.get('application_name')).toBe('pod-test');
  });

  it('provides decoded pg connection fields so Drizzle Kit can use the separate strict TLS object', () => {
    const settings = buildDatabaseTlsSettings(
      'postgres://test%40user:p%3Ass%40word@db.example.com:15432/store%20db?sslmode=require',
      'test CA bundle',
    );

    expect(settings.connectionFields).toEqual({
      host: 'db.example.com',
      port: 15432,
      user: 'test@user',
      password: 'p:ss@word',
      database: 'store db',
    });
    expect(settings.connectionString).not.toContain('sslmode');
    expect(settings.ssl.rejectUnauthorized).toBe(true);
  });
});
