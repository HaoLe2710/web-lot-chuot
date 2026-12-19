import type { Duplex } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { isVerifiedDatabaseTlsStream } from '../core/database/client.js';

function tlsStreamState(encrypted: boolean, authorized: boolean): Duplex {
  return { encrypted, authorized } as unknown as Duplex;
}

describe('verified database TLS stream', () => {
  it('accepts an encrypted stream authorized by the configured CA and hostname', () => {
    expect(isVerifiedDatabaseTlsStream(tlsStreamState(true, true))).toBe(true);
  });

  it('rejects an encrypted stream with a failed certificate or hostname check', () => {
    expect(isVerifiedDatabaseTlsStream(tlsStreamState(true, false))).toBe(false);
  });

  it('rejects an unencrypted stream', () => {
    expect(isVerifiedDatabaseTlsStream(tlsStreamState(false, true))).toBe(false);
  });

  it('rejects a plain stream without TLS authorization state', () => {
    expect(isVerifiedDatabaseTlsStream({} as Duplex)).toBe(false);
  });
});
