import { addDays, daysInRange, isIsoDay, isoDayOf, presetRange, previousRange, splitRange } from '@sepotto/shared';

/** Karar #94 · Raporların takvimi (packages/shared/src/report-range.ts): sunucu ve tarayıcı aynı fonksiyonları kullanır. */
describe('rapor takvimi', () => {
  it('gün Türkiye günüdür: gece yarısı UTC değil +03:00', () => {
    expect(isoDayOf(new Date('2026-12-21T20:59:59Z'))).toBe('2026-12-21');
    expect(isoDayOf(new Date('2026-12-21T21:00:00Z'))).toBe('2026-12-22');
  });

  it('yalnız var olan gün geçerli', () => {
    expect(isIsoDay('2028-02-29')).toBe(true);
    for (const bad of ['2026-02-29', '2026-13-01', '2026-1-1', '22.12.2026', '']) expect(isIsoDay(bad)).toBe(false);
  });

  it('hazır aralıklar iki ucu da içerir', () => {
    const today = '2026-12-22';
    expect(presetRange('7', today)).toEqual({ from: '2026-12-16', to: today });
    expect(presetRange('30', today)).toEqual({ from: '2026-11-23', to: today });
    expect(presetRange('bu-ay', today)).toEqual({ from: '2026-12-01', to: today });
    expect(presetRange('gecen-ay', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('bu-yil', today)).toEqual({ from: '2026-01-01', to: today });
  });

  it('önceki dönem: aynı uzunluk, ay ve yılda takvim günleri; seçili aralığa taşmaz', () => {
    expect(previousRange({ from: '2026-11-23', to: '2026-12-22' }, '30')).toEqual({ from: '2026-10-24', to: '2026-11-22' });
    expect(previousRange({ from: '2026-12-01', to: '2026-12-22' }, 'bu-ay')).toEqual({ from: '2026-11-01', to: '2026-11-22' });
    expect(previousRange({ from: '2026-01-01', to: '2026-12-22' }, 'bu-yil')).toEqual({ from: '2025-01-01', to: '2025-12-22' });
    // 31 günlük mart → 28 günlük şubat
    expect(previousRange({ from: '2026-03-01', to: '2026-03-31' }, 'bu-ay')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousRange({ from: '2026-03-10', to: '2026-03-10' }, null)).toEqual({ from: '2026-03-09', to: '2026-03-09' });
  });

  it.each([
    { from: '2026-12-16', to: '2026-12-22', width: 1000, unit: 'day' },
    { from: '2026-09-24', to: '2026-12-22', width: 1000, unit: 'day' },
    { from: '2026-09-24', to: '2026-12-22', width: 300, unit: 'week' },
    { from: '2026-07-01', to: '2026-12-22', width: 1000, unit: 'week' },
    { from: '2026-01-15', to: '2026-12-22', width: 1000, unit: 'month' },
  ])('sütunlar her günü bir kez kapsar: $from – $to, $width px → $unit', ({ from, to, width, unit }) => {
    const split = splitRange({ from, to }, width);
    const { buckets } = split;
    expect(split.unit).toBe(unit);
    expect(buckets[0].from).toBe(from);
    expect(buckets[buckets.length - 1].to).toBe(to);
    for (const [i, b] of buckets.entries()) {
      if (i > 0) expect(b.from).toBe(addDays(buckets[i - 1].to, 1));
      expect(daysInRange(b.from, b.to)).toBe(b.last - b.first + 1);
    }
  });
});
