import { hasAtMostTwoDecimals, listingDraftSchema, parseLocaleNumber, priceRangeSchema, priceRangeTextSchema } from '@sepotto/shared';

/**
 * Türkçe sayı okuma (ilan fiyatı, sayı türündeki özel alanlar, arama fiyat süzgeci). Karışık ya
 * da bozuk yazım tahminle başka tutara çevrilmez, 'invalid' olur; form hatayı gösterir, kayda gitmez.
 */
describe('parseLocaleNumber', () => {
  it.each([
    ['12500', 12500],
    ['12.500', 12500],
    ['1.250,50', 1250.5],
    ['1.250,5', 1250.5],
    ['1250,5', 1250.5],
    ['12.345.678', 12345678],
    ['12.345.678,90', 12345678.9],
    ['12.5', 12.5], // virgül yoksa nokta ondalık olabilir (yalnız üçlü gruplama binliktir)
    ['19,99', 19.99],
    [' 6 400 ', 6400],
    ['6 400', 6400],
    ['1 250,50', 1250.5],
    ['6 400', 6400], // bölünmez boşluk (kopyalanan fiyat)
    ['0,5', 0.5],
    ['0', 0],
  ])('"%s" → %s', (text, expected) => {
    expect(parseLocaleNumber(text)).toBe(expected);
  });

  it('boş yazım null (alan doldurulmamış)', () => {
    expect(parseLocaleNumber('')).toBeNull();
    expect(parseLocaleNumber('   ')).toBeNull();
  });

  it.each([
    '1,250.50', // İngilizce yazım: eskiden 1,2505'e dönüyordu
    '12.34,56', // bozuk binlik: eskiden 1.234,56'ya dönüyordu
    '1.2.3,4',
    '1,2,3',
    ',5',
    '5,',
    '1.250.5',
    '12a',
    '-5',
    '1e3',
    // Boşluk da yalnız üçlü binlik ayırıcıdır: eskiden bütün boşluklar silinip "12 34" sessizce 1234 oluyordu
    '12 34',
    '1 2345',
    '1.250 000', // iki ayrı binlik ayırıcı
    '+50',
    '0x10',
    '１２', // tam genişlikli rakam
    '1234567890123456', // 16 hane: kayan noktada son hane kaybolurdu
  ])('"%s" okunamaz (invalid)', (text) => {
    expect(parseLocaleNumber(text)).toBe('invalid');
  });

  it('kuruş hanesi METİNDEN sayılır (fiyat: en fazla 2): yuvarlanıp başka tutara dönmez', () => {
    const price = (t: string) => parseLocaleNumber(t, { maxFractionDigits: 2 });
    expect(price('1.250,50')).toBe(1250.5);
    expect(price('6 400')).toBe(6400);
    expect(price('19,99')).toBe(19.99);
    expect(price('12,000000001')).toBe('invalid'); // eskiden 12 TL olarak kaydediliyordu
    expect(price('12,345')).toBe('invalid');
    expect(price('0.500')).toBe('invalid'); // binlik değil (0 ile başlar): 0,500 = üç kuruş hanesi
    // Tam TL (arama): virgül ve ondalık nokta kabul edilmez
    const whole = (t: string) => parseLocaleNumber(t, { maxFractionDigits: 0 });
    expect(whole('1.500')).toBe(1500);
    expect(whole('19,99')).toBe('invalid');
    expect(whole('12.5')).toBe('invalid');
  });
});

describe('hasAtMostTwoDecimals', () => {
  it('kuruş en fazla iki hane', () => {
    expect(hasAtMostTwoDecimals(1250.5)).toBe(true);
    expect(hasAtMostTwoDecimals(19.99)).toBe(true);
    expect(hasAtMostTwoDecimals(0.1 + 0.2)).toBe(true); // kayan nokta artığı kuruş sayılmaz
    expect(hasAtMostTwoDecimals(1.255)).toBe(false);
    expect(hasAtMostTwoDecimals(99999999.99)).toBe(true);
    // Çok küçük ama GERÇEK hane: eskiden yaklaşık karşılaştırma (1e-6) bunu geçirip kayda 12,00 yazdırıyordu
    expect(hasAtMostTwoDecimals(12.000000001)).toBe(false);
    expect(hasAtMostTwoDecimals(Number.NaN)).toBe(false);
    expect(hasAtMostTwoDecimals(Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('API ilan fiyatı (JSON sayı) aynı kuralla: 12.000000001 reddedilir, 1250.5 kabul', () => {
    const price = (n: number) => listingDraftSchema.shape.price.safeParse(n).success;
    expect(price(1250.5)).toBe(true);
    expect(price(12.000000001)).toBe(false);
    expect(price(-50)).toBe(false);
  });
});

describe('arama fiyat kutuları (priceRangeTextSchema)', () => {
  const parse = (minPrice: string, maxPrice = '') => priceRangeTextSchema.safeParse({ minPrice, maxPrice });

  it('Türkçe yazım tam TL olarak okunur; boş kutu sınır yok', () => {
    expect(parse('1.500', '20000').data).toEqual({ minPrice: 1500, maxPrice: 20000 });
    expect(parse('', '').data).toEqual({ minPrice: undefined, maxPrice: undefined });
  });

  it('"19,99" 1999 olmaz: kuruşlu, bozuk, eksi ya da üslü yazım hata verir', () => {
    for (const text of ['19,99', '1,250.50', '12.34,56', '-5', '-50', '1e3', '12.5', '12 34', 'abc']) {
      const r = parse(text);
      expect(r.success).toBe(false);
      expect(r.error?.issues[0]?.path).toEqual(['minPrice']);
    }
  });

  it('en yüksek, en düşükten küçük olamaz', () => {
    expect(parse('500', '100').error?.issues[0]?.path).toEqual(['maxPrice']);
  });

  it('boşluklu binlik de okunur ("1 500" = 1500)', () => {
    expect(parse('1 500').data?.minPrice).toBe(1500);
  });
});

describe('API fiyat sorgusu (priceRangeSchema): yalnız rakam, tam TL', () => {
  const ok = (minPrice: string) => priceRangeSchema.safeParse({ minPrice }).success;
  it('"1500" kabul; "1e3", "0x10", "12.5", " 12", "-1" reddedilir (z.coerce bunları sayı sayardı)', () => {
    expect(priceRangeSchema.safeParse({ minPrice: '1500' }).data?.minPrice).toBe(1500);
    for (const v of ['1e3', '0x10', '12.5', ' 12', '-1', '-0', 'Infinity']) expect(ok(v)).toBe(false);
    expect(priceRangeSchema.safeParse({ minPrice: '' }).data?.minPrice).toBeUndefined();
  });
});
