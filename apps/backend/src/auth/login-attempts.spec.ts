import { LOGIN_LOCK, LoginAttempts, attemptKey } from './login-attempts.js';

describe('hatalı giriş sayacı', () => {
  const email = 'ayse@sepotto.test';
  const t0 = 1_000_000;

  it(`${LOGIN_LOCK.maxFailures} hatalı denemeden sonra kilitler`, () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < LOGIN_LOCK.maxFailures - 1; i++) attempts.recordFailure(email, t0);
    expect(attempts.lockedFor(email, t0)).toBe(0);

    attempts.recordFailure(email, t0);
    expect(attempts.lockedFor(email, t0)).toBe(LOGIN_LOCK.windowMs);
  });

  it('süre dolunca kilit kalkar', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) attempts.recordFailure(email, t0);
    expect(attempts.lockedFor(email, t0 + LOGIN_LOCK.windowMs - 1)).toBe(1);
    expect(attempts.lockedFor(email, t0 + LOGIN_LOCK.windowMs)).toBe(0);
  });

  it('takip edilen e-posta sayısı üst sınırı aşmaz (bellek şişirme girişimi)', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < LOGIN_LOCK.maxTracked + 50; i++) attempts.recordFailure(`uydurma${i}@x.com`, t0);
    expect(attempts.size).toBeLessThanOrEqual(LOGIN_LOCK.maxTracked);
  });

  it('doğru giriş sayacı sıfırlar; hesaplar birbirini etkilemez', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < LOGIN_LOCK.maxFailures - 1; i++) attempts.recordFailure(email, t0);
    attempts.reset(email);
    attempts.recordFailure(email, t0);
    expect(attempts.lockedFor(email, t0)).toBe(0);

    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) attempts.recordFailure('baska@sepotto.test', t0);
    expect(attempts.lockedFor(email, t0)).toBe(0);
  });

  it('yabancının denemeleri sahibinin tanınan cihazını kilitlemez; cihazın kendi sınırı aynıdır (karar #107)', () => {
    const attempts = new LoginAttempts();
    const device = attemptKey(email, 'device:abc');
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) attempts.recordFailure(attemptKey(email), t0);
    expect(attempts.lockedFor(attemptKey(email), t0)).toBeGreaterThan(0);
    expect(attempts.lockedFor(device, t0)).toBe(0);

    // Sahibinin girişi yabancının sayacını sıfırlamaz
    attempts.reset(device);
    expect(attempts.lockedFor(attemptKey(email), t0)).toBeGreaterThan(0);

    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) attempts.recordFailure(device, t0);
    expect(attempts.lockedFor(device, t0)).toBeGreaterThan(0);
  });

  it('şifre yenilenince hesabın bütün sayaçları silinir, benzer adresli hesabınki kalır', () => {
    const attempts = new LoginAttempts();
    const keys = [attemptKey(email), attemptKey(email, 'device:abc'), attemptKey(email, 'link:1')];
    const other = attemptKey(`${email}.tr`, 'device:abc');
    for (const key of [...keys, other]) for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) attempts.recordFailure(key, t0);
    attempts.resetAll(email);
    for (const key of keys) expect(attempts.lockedFor(key, t0)).toBe(0);
    expect(attempts.lockedFor(other, t0)).toBeGreaterThan(0);
  });
});
