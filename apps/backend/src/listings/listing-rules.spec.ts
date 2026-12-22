/**
 * İlan kuralları (packages/shared/src/schemas/listings.ts) ve İlanlarım işlemleri
 * (schemas/my-listings.ts). Web arayüzü ve sunucu aynı fonksiyonları kullanır.
 */
import {
  ownerActionsFor,
  checkAttributes,
  checkListingForSubmit,
  brandKeyOf,
  foldForSearch,
  formatPrice,
  listingSearchText,
  listingDraftSchema,
  shippingFeeFor,
  publishedEditSchema,
  updateStockSchema,
  type CategoryFieldOption,
} from '@sepotto/shared';

const fields: CategoryFieldOption[] = [
  { key: 'kilometre', label: 'Kilometre', type: 'NUMBER', required: true, options: [] },
  { key: 'yakit', label: 'Yakıt', type: 'SELECT', required: false, options: ['Benzin', 'Dizel'] },
  { key: 'garanti', label: 'Garanti', type: 'BOOLEAN', required: true, options: [] },
  { key: 'renk', label: 'Renk', type: 'TEXT', required: false, options: [] },
];
const limits = { maxDescriptionLength: 3000, maxPhotos: 8 };
const complete = {
  categoryId: 'x',
  title: 'Satılık araç',
  description: 'Yirmi karakterden uzun bir açıklama.',
  price: 100,
  condition: 'USED',
  city: 'İzmir',
  shippingPayer: 'SELLER' as const,
  shippingFee: null,
  stock: 1,
  attributes: { kilometre: 1000, garanti: false },
  photoCount: 1,
};

describe('checkAttributes', () => {
  it('kategoride olmayan anahtarları atar, metni kırpar', () => {
    const r = checkAttributes(fields, { kilometre: 5, renk: '  Kırmızı ', baska: 'x' }, { requireAll: false });
    expect(r).toEqual({ values: { kilometre: 5, renk: 'Kırmızı' }, errors: {} });
  });

  it('taslakta zorunlu boş alan serbest, gönderirken hata', () => {
    expect(checkAttributes(fields, {}, { requireAll: false }).errors).toEqual({});
    expect(checkAttributes(fields, { renk: '' }, { requireAll: true }).errors).toEqual({
      'attributes.kilometre': ['Kilometre zorunlu'],
      'attributes.garanti': ['Garanti zorunlu'],
    });
  });

  it('false ve 0 "boş" sayılmaz', () => {
    expect(checkAttributes(fields, { kilometre: 0, garanti: false }, { requireAll: true })).toEqual({
      values: { kilometre: 0, garanti: false },
      errors: {},
    });
  });

  it('tür hataları', () => {
    const r = checkAttributes(fields, { kilometre: '12', yakit: 'LPG', garanti: 'evet', renk: 5 }, { requireAll: false });
    expect(Object.keys(r.errors).sort()).toEqual(['attributes.garanti', 'attributes.kilometre', 'attributes.renk', 'attributes.yakit']);
    expect(r.values).toEqual({});
  });

  it('sayı aralığı ve ondalık', () => {
    const bad = (v: number) => checkAttributes(fields, { kilometre: v }, { requireAll: false }).errors;
    expect(bad(-1)).toHaveProperty(['attributes.kilometre']);
    expect(bad(1_000_000_000)).toHaveProperty(['attributes.kilometre']);
    expect(bad(Number.NaN)).toHaveProperty(['attributes.kilometre']);
    expect(bad(1.234)).toHaveProperty(['attributes.kilometre']);
    expect(bad(85.5)).toEqual({});
  });
});

describe('checkListingForSubmit', () => {
  it('eksiksiz ilan geçer', () => {
    expect(checkListingForSubmit(complete, fields, limits)).toEqual({});
  });

  it('fiyat zorunlu ve en az 1 TL: eski "Ücretsiz" (0) ilan yeniden onaya gidemez (karar #69)', () => {
    expect(checkListingForSubmit({ ...complete, price: 1 }, fields, limits)).toEqual({});
    expect(checkListingForSubmit({ ...complete, price: 0 }, fields, limits).price).toEqual(['Fiyat en az 1 TL olmalı']);
    expect(checkListingForSubmit({ ...complete, price: null }, fields, limits).price).toEqual(['Fiyat girin']);
  });

  it('ürün durumu ve şehir zorunlu', () => {
    const e = checkListingForSubmit({ ...complete, condition: null, city: null }, fields, limits);
    expect(e).toEqual({ condition: ['Ürün durumunu seçin'], city: ['Şehir seçin'] });
  });

  it('kayıttan gelen şehir 81 il listesinden, para birimi TRY olmalı (karar #69 öncesinin dövizli taslağı)', () => {
    expect(checkListingForSubmit({ ...complete, city: 'Atlantis' }, fields, limits).city).toEqual(['Şehri listeden seçin']);
    expect(checkListingForSubmit({ ...complete, currency: 'USD' }, fields, limits).price).toEqual(['Fiyatı TL olarak yeniden girin']);
    expect(checkListingForSubmit({ ...complete, currency: 'TRY' }, fields, limits)).toEqual({});
    // Formdan gelen içerikte para birimi yok: form hep TL'dir
    expect(checkListingForSubmit({ ...complete, currency: undefined }, fields, limits)).toEqual({});
  });

  it('stok: onaya giden ilanda en az 1; verilmezse (yayındaki ilanın düzenlemesi) denetlenmez', () => {
    expect(checkListingForSubmit({ ...complete, stock: 0 }, fields, limits).stock).toEqual([
      'Satışa çıkacak ilanda stok en az 1 olmalı',
    ]);
    expect(checkListingForSubmit({ ...complete, stock: undefined }, fields, limits)).toEqual({});
  });

  it('alıcı öderse kargo ücreti zorunlu; satıcı öderse ücret aranmaz (karar #81)', () => {
    expect(checkListingForSubmit({ ...complete, shippingPayer: 'BUYER', shippingFee: null }, fields, limits).shippingFee).toEqual([
      'Kargo ücretini girin',
    ]);
    expect(checkListingForSubmit({ ...complete, shippingPayer: 'BUYER', shippingFee: 75 }, fields, limits)).toEqual({});
    expect(checkListingForSubmit({ ...complete, shippingPayer: 'SELLER', shippingFee: null }, fields, limits)).toEqual({});
    expect(shippingFeeFor('SELLER', 75)).toBeNull();
    expect(shippingFeeFor('BUYER', 75)).toBe(75);
  });

  it('kategori yok / seçilemez', () => {
    expect(checkListingForSubmit({ ...complete, categoryId: null }, null, limits).categoryId).toEqual(['Kategori seçin']);
    expect(checkListingForSubmit(complete, null, limits).categoryId?.[0]).toContain('artık kullanılmıyor');
  });

  it('başlık/açıklama kırpılarak ölçülür; açıklama üst sınırı ayardan', () => {
    const e = checkListingForSubmit({ ...complete, title: '   ab   ', description: ' '.repeat(50) }, fields, limits);
    expect(Object.keys(e).sort()).toEqual(['description', 'title']);
    expect(checkListingForSubmit({ ...complete, description: 'a'.repeat(101) }, fields, { ...limits, maxDescriptionLength: 100 }).description).toEqual([
      'Açıklama en fazla 100 karakter olabilir',
    ]);
  });

  it('fotoğraf adedi: en az 1, en fazla ayar', () => {
    expect(checkListingForSubmit({ ...complete, photoCount: 0 }, fields, limits).photos).toEqual(['En az bir fotoğraf ekleyin']);
    // Karar #94: ayardaki sınır yüklemede uygulanır; düşürülen sınırın altında kalmayan eski ilan gönderilebilir, mutlak sınır aşılamaz
    expect(checkListingForSubmit({ ...complete, photoCount: 9 }, fields, limits).photos).toBeUndefined();
    expect(checkListingForSubmit({ ...complete, photoCount: 31 }, fields, limits).photos).toEqual(['En fazla 30 fotoğraf olabilir']);
  });
});

describe('listingDraftSchema', () => {
  it('boş gövde geçerli taslaktır (varsayılanlar dolar)', () => {
    expect(listingDraftSchema.parse({})).toEqual({
      categoryId: null,
      title: '',
      description: '',
      price: null,
      currency: 'TRY',
      condition: null,
      brand: null,
      city: null,
      shippingPayer: 'SELLER',
      shippingFee: null,
      hasInvoice: null,
      warranty: null,
      stock: 1,
      attributes: {},
    });
  });

  it('kargo, fatura, garanti (karar #81): ücret 1–2.000 TL, en fazla iki ondalık; listede olmayan değer geçmez', () => {
    const ok = (v: object) => listingDraftSchema.safeParse(v).success;
    expect(ok({ shippingPayer: 'BUYER', shippingFee: 1 })).toBe(true);
    expect(ok({ shippingPayer: 'BUYER', shippingFee: 2000 })).toBe(true);
    expect(ok({ shippingPayer: 'BUYER', shippingFee: 149.9 })).toBe(true);
    for (const fee of [0, 0.5, 2000.01, -10, 12.345, Number.NaN]) expect(ok({ shippingPayer: 'BUYER', shippingFee: fee })).toBe(false);
    expect(ok({ shippingPayer: 'POST' })).toBe(false);
    expect(ok({ hasInvoice: true, warranty: 'ACTIVE' })).toBe(true);
    expect(ok({ hasInvoice: 'evet' })).toBe(false);
    expect(ok({ warranty: 'LIFETIME' })).toBe(false);
  });

  it('yalnız Türk lirası (karar #69)', () => {
    expect(listingDraftSchema.safeParse({ currency: 'TRY' }).success).toBe(true);
    expect(listingDraftSchema.safeParse({ currency: 'USD' }).success).toBe(false);
  });

  it('şehir yalnız 81 il listesinden', () => {
    expect(listingDraftSchema.parse({ city: 'İstanbul' }).city).toBe('İstanbul');
    for (const city of ['Istanbul', 'istanbul', 'Atlantis', '', 34]) {
      expect(listingDraftSchema.safeParse({ city }).success).toBe(false);
    }
  });

  it('ürün durumu: Sıfır / İkinci el', () => {
    expect(listingDraftSchema.parse({ condition: 'NEW' }).condition).toBe('NEW');
    expect(listingDraftSchema.safeParse({ condition: 'REFURBISHED' }).success).toBe(false);
  });

  it('marka: boşluklar sadeleşir, boş yazı "marka yok", sınır ve izinli işaretler', () => {
    const brand = (v: unknown) => listingDraftSchema.safeParse({ brand: v });
    expect(brand('  Black   &  Decker ').data?.brand).toBe('Black & Decker');
    expect(brand('   ').data?.brand).toBeNull();
    expect(brand("Dr. Oetker").success).toBe(true);
    expect(brand('Çilek').success).toBe(true);
    expect(brand('A').success).toBe(false); // en az 2
    expect(brand('a'.repeat(41)).success).toBe(false);
    expect(brand('<script>').success).toBe(false);
    expect(brand('-Apple').success).toBe(false); // harf/rakamla başlar
  });

  it('marka anahtarı: büyük/küçük harf ve Türkçe I/İ/ı farkı aynı markayı bölmez', () => {
    for (const same of [['NIKE', 'Nike', 'nike', ' nıke '], ['İKEA', 'IKEA', 'ikea'], ['Black  Decker', 'BLACK DECKER']]) {
      expect(new Set(same.map(brandKeyOf)).size).toBe(1);
    }
    expect(brandKeyOf('NIKE')).toBe('nike');
    expect(brandKeyOf('Apple')).not.toBe(brandKeyOf('Samsung'));
  });

  it('stok: 0–999 tam sayı', () => {
    expect(listingDraftSchema.parse({ stock: 0 }).stock).toBe(0);
    expect(listingDraftSchema.parse({ stock: 999 }).stock).toBe(999);
    for (const stock of [-1, 1000, 1.5, '3']) expect(listingDraftSchema.safeParse({ stock }).success).toBe(false);
  });

  it('kuruş: en fazla iki hane (kayan nokta yuvarlama hatası reddedilmez)', () => {
    // 3.3000000000000003 bilgisayarın yuvarlama artığıdır, kullanıcı 3,30 yazmıştır: kabul edilir (3.30 saklanır)
    expect(listingDraftSchema.safeParse({ price: 1.1 + 2.2 }).success).toBe(true);
    expect(listingDraftSchema.safeParse({ price: 19.99 }).success).toBe(true);
    expect(listingDraftSchema.safeParse({ price: 1.005 }).success).toBe(false);
  });
});

describe('stok ve yayındaki ilanın düzenlemesi (karar #69)', () => {
  it('stok ucu yalnız { stock } kabul eder: başka alan 400 (yanlışlıkla içerik yazılamaz)', () => {
    expect(updateStockSchema.safeParse({ stock: 5 }).success).toBe(true);
    expect(updateStockSchema.safeParse({ stock: 5, price: 1 }).success).toBe(false);
    expect(updateStockSchema.safeParse({}).success).toBe(false);
  });

  it('yayındaki ilanın düzenlemesi stoğu taşımaz (stok yeniden onaya bağlı değildir)', () => {
    const parsed = publishedEditSchema.parse({ version: new Date().toISOString(), photoOrder: [crypto.randomUUID()], editSession: crypto.randomUUID(), stock: 50 });
    expect(parsed).not.toHaveProperty('stock');
  });
});

describe('arama harf katlaması (karar #69)', () => {
  it('Türkçe küçük harf + "ı" = "i": her yazılış aynı biçime iner, uzunluk değişmez', () => {
    for (const same of [['BISIKLET', 'BİSİKLET', 'bisiklet', 'Bısıklet'], ['KULAKLIK', 'kulaklık', 'Kulaklik']]) {
      expect(new Set(same.map(foldForSearch)).size).toBe(1);
    }
    expect(foldForSearch('IŞIK')).toBe('işik');
    expect(foldForSearch('Ünlü Çiçek').length).toBe('Ünlü Çiçek'.length); // önerilerde vurgulama konumu bozulmaz
  });

  it('ilanın arama metni başlık + marka + açıklama, katlanmış; marka yoksa atlanır', () => {
    expect(listingSearchText({ title: 'Dağ Bisikleti', brand: 'BIANCHI', description: 'Işıklı' })).toBe('dağ bisikleti bianchi işikli');
    expect(listingSearchText({ title: 'Kitap', brand: null, description: 'Temiz' })).toBe('kitap temiz');
  });
});

describe('formatPrice', () => {
  it('Türkçe biçim', () => {
    expect(formatPrice(0, 'TRY')).toBe('Ücretsiz');
    expect(formatPrice(null, 'TRY')).toBe('Fiyat belirtilmedi');
    expect(formatPrice(12500, 'TRY')).toBe('12.500 TL');
    expect(formatPrice(1250.5, 'EUR')).toBe('1.250,50 €');
    expect(formatPrice(1_000_000, 'USD')).toBe('1.000.000 $');
  });
});

describe('ownerActionsFor (İlanlarım düğmeleri, karar #46–#47)', () => {
  it.each([
    ['DRAFT', ['SUBMIT', 'DELETE']],
    ['PENDING_REVIEW', ['DELETE']],
    ['PUBLISHED', ['DEACTIVATE', 'COMPLETE', 'DELETE']],
    ['REJECTED', ['SUBMIT', 'DELETE']],
    ['INACTIVE', ['SUBMIT', 'COMPLETE', 'DELETE']],
    ['COMPLETED', ['DELETE']], // tamamlanan ilan kesin: yeniden yayına alınamaz
    ['REMOVED', []], // yönetimin kaldırdığı ilan silinemez, yeniden gönderilemez
    ['DELETED', []],
  ] as const)('%s → %j', (status, actions) => {
    expect(ownerActionsFor(status)).toEqual(actions);
  });
});
