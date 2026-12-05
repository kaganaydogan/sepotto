import {
  INSTALLMENT_RATES,
  addBusinessDays,
  effectiveMaxInstallments,
  fromCity,
  installmentOffer,
  interestFreeRow,
  istanbulDay,
  shippingSchedule,
  type InstallmentCount,
} from '@sepotto/shared';

/**
 * Karar #81: taksit kuralı ve kargoya verme süresi (packages/shared/src/installments.ts). İlan Detay gösterir; ödeme adımı
 * aynı fonksiyonları kullanır. Kategori sınırları BDDK'nın bireysel kredi kartı tablosundan: cep telefonu 0, elektronik
 * eşya 4, tablet 6, mobilya ve elektrikli eşya 9, genel 12.
 */
const counts = (o: ReturnType<typeof installmentOffer>) => (o.kind === 'table' ? o.rows.map((r) => r.count) : o.kind);

describe('installmentOffer', () => {
  it('yasaklı kategori (cep telefonu, sınır 0) ve tek çekim sınırı: sıfır da ikinci el de taksitsiz', () => {
    for (const max of [0, 1]) {
      expect(installmentOffer({ price: 24_500, condition: 'NEW', maxInstallments: max })).toEqual({ kind: 'none' });
      expect(installmentOffer({ price: 24_500, condition: 'USED', maxInstallments: max })).toEqual({ kind: 'none' });
    }
  });

  it('sınırlı kategori: tablo sınırı aşan satırı vermez (elektronik eşya 4, tablet 6, mobilya 9)', () => {
    const at = (max: number) => counts(installmentOffer({ price: 1_000, condition: 'NEW', maxInstallments: max }));
    expect(at(4)).toEqual([1, 2, 3]);
    expect(at(6)).toEqual([1, 2, 3, 6]);
    expect(at(9)).toEqual([1, 2, 3, 6, 9]);
    expect(at(2)).toEqual([1, 2]);
    // Genel sınırın üstü girilse de 12'yi aşmaz
    expect(at(99)).toEqual([1, 2, 3, 6, 9, 12]);
    // Sınır gelmezse (eski yanıt) "taksit yasak" denmez: genel sınır
    expect(at(undefined as unknown as number)).toEqual([1, 2, 3, 6, 9, 12]);
    // İkinci elde kampanya sınırı aşmaz: sınır 2 ise peşin fiyatına 2 taksit
    expect(installmentOffer({ price: 1_000, condition: 'USED', maxInstallments: 2 })).toMatchObject({ kind: 'campaign', count: 2, monthly: 500 });
    expect(installmentOffer({ price: 1_000, condition: 'USED', maxInstallments: 4 })).toMatchObject({ kind: 'campaign', count: 3 });
  });

  it('peşin fiyatına en çok taksit: tablonun vade farksız son satırı', () => {
    const rows = (max: number) => {
      const o = installmentOffer({ price: 1_000, condition: 'NEW', maxInstallments: max });
      return o.kind === 'table' ? o.rows : [];
    };
    expect(interestFreeRow(rows(12))?.count).toBe(3);
    expect(interestFreeRow(rows(2))?.count).toBe(2);
  });

  it('geçerli sınır: alt ve ana kategorinin düşüğü, ikisi boşsa 12, 0–12 aralığında', () => {
    expect(effectiveMaxInstallments(null, null)).toBe(12);
    expect(effectiveMaxInstallments(undefined, undefined)).toBe(12);
    expect(effectiveMaxInstallments(6, null)).toBe(6);
    expect(effectiveMaxInstallments(null, 0)).toBe(0);
    expect(effectiveMaxInstallments(9, 4)).toBe(4);
    expect(effectiveMaxInstallments(20, null)).toBe(12);
    expect(effectiveMaxInstallments(-1, null)).toBe(0);
    expect(effectiveMaxInstallments(Number.NaN, 6)).toBe(6);
  });

  it('ikinci el ve durumu bilinmeyen ilan: yalnız peşin fiyatına 3 taksit; artan kuruş son taksitte', () => {
    expect(installmentOffer({ price: 14_900, condition: 'USED', maxInstallments: 12 })).toEqual({
      kind: 'campaign',
      count: 3,
      monthly: 4966.66, // aşağı yuvarlı: 3 × 4.966,66 fiyatı aşmaz
      last: 4966.68, // artan 2 kuruş son taksitte: toplam fiyata eşit
      total: 14_900,
    });
    expect(installmentOffer({ price: 100, condition: null, maxInstallments: 12 })).toMatchObject({ kind: 'campaign', monthly: 33.33, last: 33.34 });
  });

  it('sıfır: tek çekim, 2–3 peşin fiyatına, 6–12 vade farklı; en fazla 12 taksit', () => {
    const offer = installmentOffer({ price: 14_900, condition: 'NEW', maxInstallments: 12 });
    if (offer.kind !== 'table') throw new Error('tablo bekleniyordu');
    expect(offer.rows.map((r) => r.count)).toEqual([1, 2, 3, 6, 9, 12]);
    expect(offer.rows[0]).toEqual({ count: 1, total: 14_900, monthly: 14_900, last: 14_900 });
    expect(offer.rows[2]).toEqual({ count: 3, total: 14_900, monthly: 4966.66, last: 4966.68 });
    expect(offer.rows[3]).toEqual({ count: 6, total: 15_794, monthly: 2632.33, last: 2632.35 });
    expect(offer.rows[5]).toEqual({ count: 12, total: 16_762.5, monthly: 1396.87, last: 1396.93 });
  });

  it('kuruş: toplam en yakın kuruşa yuvarlı (1,88 × 1,125 = 2,115 → 2,12); taksitlerin toplamı tutara eşit (1,00–99,99 TL)', () => {
    const offer = installmentOffer({ price: 1.88, condition: 'NEW', maxInstallments: 12 });
    expect(offer.kind === 'table' && offer.rows.at(-1)!.total).toBe(2.12);
    for (let kurus = 100; kurus <= 9_999; kurus++) {
      const o = installmentOffer({ price: kurus / 100, condition: 'NEW', maxInstallments: 12 });
      if (o.kind !== 'table') throw new Error('tablo bekleniyordu');
      for (const r of o.rows) {
        // Beklenen toplam tam sayı aritmetiğiyle (yarım kuruş yukarı): kayan noktadan bağımsız
        const mille = Math.round(INSTALLMENT_RATES[r.count as InstallmentCount] * 1000);
        const expected = Math.floor((kurus * (1000 + mille) + 500) / 1000);
        expect(Math.round(r.total * 100)).toBe(expected);
        const [m, l] = [Math.round(r.monthly * 100), Math.round(r.last * 100)];
        expect(m * (r.count - 1) + l).toBe(expected);
        expect(l - m).toBeGreaterThanOrEqual(0);
        expect(l - m).toBeLessThan(r.count);
      }
    }
  });
});

describe('kargoya verme süresi', () => {
  const day = (iso: string) => istanbulDay(new Date(iso));

  it('3 iş günü: hafta sonu sayılmaz', () => {
    // 2 Aralık 2026 Çarşamba → 7 Aralık Pazartesi
    expect(addBusinessDays({ year: 2026, month: 12, day: 2 }, 3)).toEqual({ year: 2026, month: 12, day: 7 });
    // Cuma → Çarşamba; cumartesi → çarşamba; ay ve yıl geçişi
    expect(addBusinessDays({ year: 2026, month: 12, day: 4 }, 3)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(addBusinessDays({ year: 2026, month: 12, day: 5 }, 3)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(addBusinessDays({ year: 2026, month: 12, day: 30 }, 3)).toEqual({ year: 2027, month: 1, day: 4 });
  });

  it('gün Türkiye saatiyle hesaplanır (gece yarısından sonra verilen sipariş ertesi gündür)', () => {
    // 4 Aralık 22:30 UTC = 5 Aralık 01:30 İstanbul (cumartesi)
    expect(day('2026-12-04T22:30:00Z')).toEqual({ year: 2026, month: 12, day: 5 });
    expect(day('2026-12-04T20:59:00Z')).toEqual({ year: 2026, month: 12, day: 4 });
  });

  it('tahmini teslim: kargoya verildikten 1–3 iş günü sonra', () => {
    expect(shippingSchedule(new Date('2026-12-02T09:00:00Z'))).toEqual({
      shipBy: { year: 2026, month: 12, day: 7 },
      deliveryFrom: { year: 2026, month: 12, day: 8 },
      deliveryTo: { year: 2026, month: 12, day: 10 },
    });
  });
});

describe('fromCity', () => {
  it('ünlü uyumu ve sert ünsüz benzeşmesi', () => {
    expect(['İzmir', 'İstanbul', 'Ankara', 'Muş', 'Bitlis', 'Kars', 'Siirt', 'Rize', 'Iğdır', 'Düzce', 'Hatay', 'Sinop'].map(fromCity)).toEqual([
      "İzmir'den",
      "İstanbul'dan",
      "Ankara'dan",
      "Muş'tan",
      "Bitlis'ten",
      "Kars'tan",
      "Siirt'ten",
      "Rize'den",
      "Iğdır'dan",
      "Düzce'den",
      "Hatay'dan",
      "Sinop'tan",
    ]);
  });
});
