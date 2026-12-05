import { addBusinessDays, fromCity, installmentOffer, istanbulDay, shippingSchedule } from '@sepotto/shared';

/**
 * Karar #81: taksit kuralı ve kargoya verme süresi (packages/shared/src/installments.ts). İlan Detay gösterir; ödeme adımı
 * aynı fonksiyonları kullanır.
 */
describe('installmentOffer', () => {
  it('taksit yasak kategoride (cep telefonu) sıfır da ikinci el de taksitsiz', () => {
    expect(installmentOffer({ price: 24_500, condition: 'NEW', noInstallments: true })).toEqual({ kind: 'none' });
    expect(installmentOffer({ price: 24_500, condition: 'USED', noInstallments: true })).toEqual({ kind: 'none' });
  });

  it('ikinci el ve durumu bilinmeyen ilan: yalnız peşin fiyatına 3 taksit (kuruşa yuvarlı)', () => {
    expect(installmentOffer({ price: 14_900, condition: 'USED', noInstallments: false })).toEqual({
      kind: 'campaign',
      count: 3,
      monthly: 4966.66, // aşağı yuvarlı: 3 × 4.966,66 fiyatı aşmaz, artan 2 kuruş son taksitte
    });
    expect(installmentOffer({ price: 100, condition: null, noInstallments: false })).toMatchObject({ kind: 'campaign', monthly: 33.33 });
  });

  it('sıfır: tek çekim, 2–3 peşin fiyatına, 6–12 vade farklı; en fazla 12 taksit', () => {
    const offer = installmentOffer({ price: 14_900, condition: 'NEW', noInstallments: false });
    if (offer.kind !== 'table') throw new Error('tablo bekleniyordu');
    expect(offer.rows.map((r) => r.count)).toEqual([1, 2, 3, 6, 9, 12]);
    expect(offer.rows[0]).toEqual({ count: 1, total: 14_900, monthly: 14_900 });
    expect(offer.rows[2]).toEqual({ count: 3, total: 14_900, monthly: 4966.66 });
    expect(offer.rows[3]).toEqual({ count: 6, total: 15_794, monthly: 2632.33 });
    expect(offer.rows[5]).toEqual({ count: 12, total: 16_762.5, monthly: 1396.87 });
    for (const r of offer.rows) expect(r.monthly * r.count).toBeLessThanOrEqual(r.total + 1e-9);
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
