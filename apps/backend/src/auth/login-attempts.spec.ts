import { LOGIN_LOCK, LoginAttempts } from './login-attempts.js';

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
});
