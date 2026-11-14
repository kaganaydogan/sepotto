import { describe, expect, it } from 'vitest';
import { pageSlices } from './page-slices.js';

const groups = [
  { key: 'TRY', count: 30 },
  { key: 'USD', count: 10 },
  { key: 'EUR', count: 5 },
];

describe('pageSlices (fiyat sıralamasında para birimi grupları)', () => {
  it('ilk sayfa yalnız ilk gruptan gelir', () => {
    expect(pageSlices(groups, 0, 24)).toEqual([{ key: 'TRY', skip: 0, take: 24 }]);
  });

  it('sayfa iki grubun sınırına denk gelirse ikisinden alınır', () => {
    expect(pageSlices(groups, 24, 24)).toEqual([
      { key: 'TRY', skip: 24, take: 6 },
      { key: 'USD', skip: 0, take: 10 },
      { key: 'EUR', skip: 0, take: 5 },
    ]);
  });

  it('sonraki sayfada önceki gruplar atlanır', () => {
    expect(pageSlices(groups, 35, 24)).toEqual([
      { key: 'USD', skip: 5, take: 5 },
      { key: 'EUR', skip: 0, take: 5 },
    ]);
  });

  it('boş grup ve listenin dışındaki sayfa boş sonuç verir', () => {
    expect(pageSlices([{ key: 'TRY', count: 0 }, ...groups.slice(1)], 0, 3)).toEqual([{ key: 'USD', skip: 0, take: 3 }]);
    expect(pageSlices(groups, 45, 24)).toEqual([]);
    expect(pageSlices(groups, 1000, 24)).toEqual([]);
  });

  it('bütün sayfalar art arda alındığında her kayıt bir kez gelir', () => {
    const seen: string[] = [];
    for (let skip = 0; skip < 45; skip += 7) {
      for (const s of pageSlices(groups, skip, 7)) {
        for (let i = 0; i < s.take; i++) seen.push(`${s.key}-${s.skip + i}`);
      }
    }
    expect(seen).toHaveLength(45);
    expect(new Set(seen).size).toBe(45);
  });
});
