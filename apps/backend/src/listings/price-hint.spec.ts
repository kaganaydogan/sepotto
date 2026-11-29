import { priceRange } from './price-hint.js';

/** Fiyat yardımcısı: alt ve üst çeyrek, okunur sayılara yuvarlanmış (alt aşağı, üst yukarı). */
describe('priceRange', () => {
  it('uç fiyatlar aralığı bozmaz: alt ve üst çeyrek alınır', () => {
    // 1 TL'lik ve 1 milyonluk uç ilan aralığa girmez
    expect(priceRange([1, 18_000, 20_000, 22_000, 25_000, 27_000, 1_000_000])).toEqual({ count: 7, low: 19_000, high: 26_000 });
  });

  it('sıra önemli değil; ara değerler doğrusal hesaplanır', () => {
    expect(priceRange([6000, 1000, 5000, 2000, 4000, 3000])).toEqual({ count: 6, low: 2250, high: 4750 });
  });

  it('büyüklüğe göre yuvarlanır: 1.000 altı 10, 10.000 altı 50, 100.000 altı 500, üstü 1.000', () => {
    expect(priceRange([101, 104, 109, 113, 119])).toEqual({ count: 5, low: 100, high: 120 });
    expect(priceRange([1234, 1250, 1290, 1310, 1333])).toEqual({ count: 5, low: 1250, high: 1350 });
    expect(priceRange([24_100, 24_300, 24_600, 24_800, 25_100])).toEqual({ count: 5, low: 24_000, high: 25_000 });
    expect(priceRange([241_100, 243_000, 246_000, 248_000, 251_000])).toEqual({ count: 5, low: 243_000, high: 248_000 });
  });

  it('aynı fiyatlar tek değer verir; alt değer 0 olmaz', () => {
    expect(priceRange([500, 500, 500, 500, 500])).toEqual({ count: 5, low: 500, high: 500 });
    expect(priceRange([1, 2, 3, 4, 5])).toEqual({ count: 5, low: 1, high: 10 });
  });
});
