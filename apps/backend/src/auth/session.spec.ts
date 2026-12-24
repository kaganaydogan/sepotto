import { canTransition } from '@sepotto/shared';
import { deviceCookieOptions } from '../account/device.js';
import { hashToken, isHttpsSite, newToken, sessionCookieOptions, sessionExpiry } from './session.js';

describe('oturum token yardımcıları', () => {
  it('her seferinde farklı token üretir', () => {
    expect(newToken()).not.toBe(newToken());
  });

  it('aynı token için aynı özeti verir, token kendisi saklanmaz', () => {
    const t = newToken();
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
  });
});

describe('oturum ayarları', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('çerez HTTPS sitede her yazımda korunur (karar #106)', () => {
    for (const url of ['https://ornek.com', 'HTTPS://ornek.com', ' https://ornek.com']) {
      vi.stubEnv('WEB_URL', url);
      expect([isHttpsSite(), sessionCookieOptions().secure, deviceCookieOptions().secure], url).toEqual([true, true, true]);
    }
    for (const url of ['http://localhost:5173', 'https.ornek.com', '']) expect(isHttpsSite(url), url).toBe(false);
  });

  it('SESSION_DAYS boş satırsa varsayılan 7 gündür', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    for (const [value, day] of [['', 8], ['  ', 8], ['3', 4]] as const) {
      vi.stubEnv('SESSION_DAYS', value);
      expect(sessionExpiry(now).getUTCDate(), `"${value}"`).toBe(day);
    }
  });
});

describe('ilan durum makinesi (@sepotto/shared)', () => {
  it('yalnız onay bekleyen ilan onaylanabilir', () => {
    expect(canTransition('APPROVE', 'PENDING_REVIEW')).toBe(true);
    expect(canTransition('APPROVE', 'DRAFT')).toBe(false);
    expect(canTransition('APPROVE', 'PUBLISHED')).toBe(false);
  });

  it('reddedilen ilan düzeltilip yeniden gönderilebilir', () => {
    expect(canTransition('SUBMIT', 'REJECTED')).toBe(true);
  });
});
