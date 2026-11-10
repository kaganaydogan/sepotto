import { canTransition } from '@sepotto/shared';
import { hashToken, newToken } from './session.js';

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
