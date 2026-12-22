import { countSpeeds, reviewSpeed } from './review-speed.js';

/** Karar #94 · İnceleme süresi dilimleri iş günüyle sayılır (onay kuyruğunun hedefi: 1 iş günü) */
describe('reviewSpeed', () => {
  it.each([
    ['2026-12-21', '2026-12-21', 'sameDay'], // pazartesi
    ['2026-12-21', '2026-12-22', 'oneDay'],
    ['2026-12-18', '2026-12-21', 'oneDay'], // cuma → pazartesi
    ['2026-12-19', '2026-12-21', 'oneDay'], // cumartesi → pazartesi
    ['2026-12-18', '2026-12-22', 'twoDays'],
    ['2026-12-18', '2026-12-23', 'longer'],
  ])('%s → %s: %s', (submitted, decided, speed) => {
    expect(reviewSpeed(submitted, decided)).toBe(speed);
  });

  it('dilimler toplanır', () => {
    const rows = [
      { submitted: '2026-12-21', decided: '2026-12-21', count: 3 },
      { submitted: '2026-12-18', decided: '2026-12-21', count: 2 },
    ];
    expect(countSpeeds(rows)).toEqual({ decisions: 5, speeds: { sameDay: 3, oneDay: 2, twoDays: 0, longer: 0 } });
    expect(countSpeeds([]).decisions).toBe(0);
  });
});
