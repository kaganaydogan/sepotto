import { parseTrustProxy } from './app.setup.js';

/** Ters proxy güveni (karar #57, #72): "herkese güven" kabul edilmez; X-Forwarded-For ile istek sınırı atlatılamasın. */
describe('TRUST_PROXY', () => {
  it('boş / 0 ayarlanmaz; proxy sayısı ve adres olduğu gibi', () => {
    expect(parseTrustProxy(undefined)).toBeUndefined();
    expect(parseTrustProxy('  ')).toBeUndefined();
    expect(parseTrustProxy('0')).toBeUndefined();
    expect(parseTrustProxy('false')).toBeUndefined();
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback')).toBe('loopback');
    expect(parseTrustProxy('10.0.0.0/8')).toBe('10.0.0.0/8');
  });

  it('"herkese güven" değerleri açıklamalı hatayla reddedilir', () => {
    for (const v of ['true', 'TRUE', '*', 'all']) expect(() => parseTrustProxy(v)).toThrow(/TRUST_PROXY/);
  });
});
