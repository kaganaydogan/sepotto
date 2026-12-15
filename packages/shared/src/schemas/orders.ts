import { z } from 'zod';
import { INSTALLMENT_RATES, MAX_INSTALLMENTS, USED_CAMPAIGN_INSTALLMENTS, type InstallmentCount } from '../installments.js';
import type { AddressSnapshot } from './addresses.js';
import type { ItemCondition } from './listings.js';
import type { BuyerPackageView } from './my-orders.js';

/*
 * Sipariş ve test kartlı ödeme (karar #84; #64'ün ödeme maddesi değişti).
 *   POST /my/orders          PlaceOrderInput → PlaceOrderResponse (sepetten sipariş: tek işlem)
 *   GET  /my/orders/:number  → OrderDetail (yalnız alıcısı; başkasına 404). Sipariş takibinin uçları `my-orders.ts`'te.
 *
 * GERÇEK ÖDEME YOKTUR. Ödeme sayfası yalnız aşağıdaki TEST KARTLARINI kabul eder; gerçek kart numarası tarayıcıda reddedilir ve
 * kart numarası sunucuya HİÇ gönderilmez. Sunucuya yalnız tarayıcının doğruladığı kartın markası, (tanındıysa) bankası ve son 4
 * hanesi gelir; sunucu da son 4 hanenin bir onaylanan test kartına ait olduğunu denetler (gerçek kartın izi kaydedilmez).
 *
 * Tutar istemciden ALINMAZ: sunucu sepeti kilitler, her satırın geçerli adedini (min(kayıtlı, stok)) ve bugünkü fiyatını okur,
 * toplamı kendisi hesaplar. İstemci yalnız ekranda gördüğü toplamı (`expectedTotal`) yollar: farklıysa sipariş oluşmaz (409
 * ORDER_TOTAL_CHANGED), sayfa yeni tutarı gösterip yeniden onay ister. Stok aynı işlemde düşer; sepetteki satın alınan satırlar silinir.
 */

// ───────────────────────── Test kartları ─────────────────────────

export const CARD_BRANDS = ['VISA', 'MASTERCARD', 'TROY'] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

export interface TestCard {
  number: string;
  brand: CardBrand;
  /** Onaylanan kart siparişi tamamlar; reddedilen kart "Kart reddedildi" hatası verir (sunucuya gitmez) */
  result: 'APPROVED' | 'DECLINED';
  label: string;
}

/** Yalnız bunlar kabul edilir. Numaralar ödeme kuruluşlarının herkese açık test numaralarıdır, hiçbir gerçek hesaba bağlı değildir. */
export const TEST_CARDS: readonly TestCard[] = [
  {
    number: '4242424242424242',
    brand: 'VISA',
    result: 'APPROVED',
    label: 'Onaylanan kart (Visa)',
  },
  {
    number: '5555555555554444',
    brand: 'MASTERCARD',
    result: 'APPROVED',
    label: 'Onaylanan kart (Mastercard)',
  },
  {
    number: '4000000000000002',
    brand: 'VISA',
    result: 'DECLINED',
    label: 'Reddedilen kart',
  },
];

/** Sunucunun kabul ettiği son 4 haneler: yalnız ONAYLANAN test kartlarınınki */
export const APPROVED_TEST_LAST4: readonly string[] = TEST_CARDS.filter((c) => c.result === 'APPROVED').map((c) => c.number.slice(-4));

export const testCardOf = (digits: string): TestCard | undefined => TEST_CARDS.find((c) => c.number === digits);

/** İlk hanelerden kart markası (ağ kuralları sabittir): 4 Visa, 51–55 ve 2221–2720 Mastercard, 9792 Troy */
export function cardBrandOf(digits: string): CardBrand | null {
  if (/^4/.test(digits)) return 'VISA';
  if (/^5[1-5]/.test(digits)) return 'MASTERCARD';
  const p4 = Number(digits.slice(0, 4));
  if (digits.length >= 4 && p4 >= 2221 && p4 <= 2720) return 'MASTERCARD';
  if (/^9792/.test(digits)) return 'TROY';
  return null;
}

/** Luhn denetimi (kart numarasının son hanesi kontrol hanesidir): yanlış yazılan numara erkenden yakalanır */
export function luhnValid(digits: string): boolean {
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

// ───────────────────────── Sepetin taksit seçenekleri ─────────────────────────

export interface InstallmentOption {
  count: number;
  monthly: number;
  /** Son taksit: artan kuruşlarla `monthly`den biraz fazla olabilir */
  last: number;
  /** Bu seçenekle ödenecek toplam (vade farklıda peşinden büyük) */
  total: number;
  interestFree: boolean;
}

export interface CartInstallments {
  options: InstallmentOption[];
  /** Seçenekleri daraltan kural: ikinci el ürün (peşin fiyatına en çok 3), kategori sınırı (BDDK) ya da yok */
  limitedBy: 'USED' | 'CATEGORY' | null;
}

function option(totalKurus: number, count: number, interestFree: boolean): InstallmentOption {
  const monthly = Math.floor(totalKurus / count);
  return {
    count,
    monthly: monthly / 100,
    last: (totalKurus - monthly * (count - 1)) / 100,
    total: totalKurus / 100,
    interestFree,
  };
}

/**
 * Sepetin taksit seçenekleri (karar #84, İlan Detay'daki kuralın sepete uygulanışı): sepetteki kuralların EN DARI geçerli.
 *   - Kategori sınırı: satırların en düşük sınırı (BDDK; telefon 0 → taksit yok).
 *   - Sepette ikinci el (ya da durumu bilinmeyen) ürün varsa: yalnız peşin fiyatına taksit, en çok 3.
 *   - Hepsi sıfırsa: İlan Detay'daki tablo (2–3 peşin fiyatına, 6–12 vade farklı), sınıra kadar.
 * Tek çekim her zaman ilk seçenektir. Tutar kuruşla hesaplanır; `totalTl` ürünler + kargo.
 */
export function cartInstallments(lines: { condition: ItemCondition | null; maxInstallments: number }[], totalTl: number): CartInstallments {
  const totalKurus = Math.round(totalTl * 100);
  const max = Math.min(MAX_INSTALLMENTS, ...lines.map((l) => (Number.isFinite(l.maxInstallments) ? l.maxInstallments : MAX_INSTALLMENTS)));
  const used = lines.some((l) => l.condition !== 'NEW');
  const single = option(totalKurus, 1, true);
  if (!(max >= 2) || totalKurus <= 0)
    return {
      options: [single],
      limitedBy: lines.length && max < 2 ? 'CATEGORY' : null,
    };
  if (used) {
    const top = Math.min(USED_CAMPAIGN_INSTALLMENTS, max);
    const options = [single];
    for (let c = 2; c <= top; c++) options.push(option(totalKurus, c, true));
    return { options, limitedBy: 'USED' };
  }
  const counts = (Object.keys(INSTALLMENT_RATES).map(Number) as InstallmentCount[]).filter((c) => c <= max);
  const options = counts.map((c) => {
    const perMille = Math.round(INSTALLMENT_RATES[c] * 1000);
    return option(Math.round((totalKurus * (1000 + perMille)) / 1000), c, perMille === 0);
  });
  return { options, limitedBy: max < MAX_INSTALLMENTS ? 'CATEGORY' : null };
}

// ───────────────────────── Sipariş isteği ─────────────────────────

/**
 * Sipariş toplamının üst sınırı (TL). Veritabanındaki tutar alanları `Decimal(12, 2)` (en çok 9.999.999.999,99): sepetin en büyük olası
 * toplamı (50 ilan × en yüksek fiyat + kargo, vade farkıyla) bunun altında kalır, sınır yalnız bozuk isteği keser.
 */
export const ORDER_TOTAL_MAX = 9_999_999_999;

export const placeOrderSchema = z.strictObject({
  /** Ödeme sayfası açılışında üretilir: aynı anahtarla ikinci istek yeni sipariş açmaz, ilkini döner */
  idempotencyKey: z.uuid({ error: 'Geçersiz istek' }),
  addressId: z.uuid({ error: 'Teslimat adresi seçin' }),
  /** Boş: fatura teslimat adresine */
  billingAddressId: z.uuid({ error: 'Fatura adresi seçin' }).nullable().default(null),
  corporate: z
    .strictObject({
      companyName: z.string().trim().min(2, 'Firma adını yazın').max(120, 'Firma adı en fazla 120 karakter olabilir'),
      taxNumber: z
        .string()
        .trim()
        .regex(/^\d{10}$/, 'Vergi numarası 10 haneli olmalı'),
      taxOffice: z.string().trim().min(2, 'Vergi dairesini yazın').max(60, 'Vergi dairesi en fazla 60 karakter olabilir'),
    })
    .nullable()
    .default(null),
  installments: z.number().int().min(1).max(MAX_INSTALLMENTS),
  card: z.strictObject({
    brand: z.enum(CARD_BRANDS),
    bank: z.string().trim().min(2).max(60).nullable(),
    last4: z.string().regex(/^\d{4}$/),
  }),
  /** Ekranda onaylanan Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi sürümü (LEGAL_VERSION) */
  legalVersion: z.string().min(1).max(20),
  acceptPreInfo: z.literal(true, {
    error: 'Ön Bilgilendirme Formu onaylanmalı',
  }),
  acceptContract: z.literal(true, {
    error: 'Mesafeli Satış Sözleşmesi onaylanmalı',
  }),
  /** İstemcinin ekranda gösterdiği peşin toplam (TL); sunucunun hesabından farklıysa sipariş oluşmaz */
  expectedTotal: z.number().nonnegative().max(ORDER_TOTAL_MAX),
  /** Ekrandaki sepetin içerik anahtarı (`CartSummary.contentKey`): ürün, adet, fiyat ya da kargo değiştiyse sipariş oluşmaz */
  cartKey: z.string().regex(/^[0-9a-f]{32}$/, { error: 'Geçersiz istek' }),
});
export type PlaceOrderInput = z.input<typeof placeOrderSchema>;
export type PlaceOrderData = z.output<typeof placeOrderSchema>;

export interface PlaceOrderResponse {
  number: string;
}

export const orderNumberSchema = z.string().regex(/^SP-\d{8}$/, 'Sipariş bulunamadı');

// ───────────────────────── Sipariş ayrıntısı ─────────────────────────

/** Sipariş alındı sayfası için tahmini teslim aralığıyla paket (durum, geçmiş ve iade bilgisi de gelir) */
export interface OrderPackageView extends BuyerPackageView {
  deliveryFrom: string;
  deliveryTo: string;
}

export interface OrderDetail {
  number: string;
  createdAt: string;
  itemsTotal: number;
  shippingTotal: number;
  total: number;
  installments: number;
  installmentTotal: number;
  card: { brand: CardBrand | null; bank: string | null; last4: string };
  shippingAddress: AddressSnapshot;
  billingAddress: AddressSnapshot;
  invoice: { companyName: string; taxNumber: string; taxOffice: string } | null;
  packages: OrderPackageView[];
}
