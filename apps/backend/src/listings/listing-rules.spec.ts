/**
 * İlan kuralları (packages/shared/src/schemas/listings.ts) ve İlanlarım işlemleri
 * (schemas/my-listings.ts). Web arayüzü ve sunucu aynı fonksiyonları kullanır.
 */
import {
  ownerActionsFor,
  checkAttributes,
  checkListingForSubmit,
  formatPrice,
  listingDraftSchema,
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

  it('ücretsiz (0 ₺) ilan geçer, fiyatsız ilan geçmez', () => {
    expect(checkListingForSubmit({ ...complete, price: 0 }, fields, limits)).toEqual({});
    expect(checkListingForSubmit({ ...complete, price: null }, fields, limits)).toHaveProperty('price');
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
    expect(checkListingForSubmit({ ...complete, photoCount: 9 }, fields, limits).photos).toEqual(['En fazla 8 fotoğraf eklenebilir']);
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
      attributes: {},
    });
  });

  it('kuruş: en fazla iki hane (kayan nokta yuvarlama hatası reddedilmez)', () => {
    // 0.30000000000000004 bilgisayarın yuvarlama artığıdır, kullanıcı 0,30 yazmıştır: kabul edilir (0.30 saklanır)
    expect(listingDraftSchema.safeParse({ price: 0.1 + 0.2 }).success).toBe(true);
    expect(listingDraftSchema.safeParse({ price: 19.99 }).success).toBe(true);
    expect(listingDraftSchema.safeParse({ price: 1.005 }).success).toBe(false);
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
