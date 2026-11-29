import { hasAtMostTwoDecimals, parseLocaleNumber, priceRangeTextSchema } from '@sepotto/shared';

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
  ])('"%s" okunamaz (invalid)', (text) => {
    expect(parseLocaleNumber(text)).toBe('invalid');
  });
});

describe('hasAtMostTwoDecimals', () => {
  it('kuruş en fazla iki hane', () => {
    expect(hasAtMostTwoDecimals(1250.5)).toBe(true);
    expect(hasAtMostTwoDecimals(19.99)).toBe(true);
    expect(hasAtMostTwoDecimals(0.1 + 0.2)).toBe(true); // kayan nokta artığı kuruş sayılmaz
    expect(hasAtMostTwoDecimals(1.255)).toBe(false);
  });
});

describe('arama fiyat kutuları (priceRangeTextSchema)', () => {
  const parse = (minPrice: string, maxPrice = '') => priceRangeTextSchema.safeParse({ minPrice, maxPrice });

  it('Türkçe yazım tam TL olarak okunur; boş kutu sınır yok', () => {
    expect(parse('1.500', '20000').data).toEqual({ minPrice: 1500, maxPrice: 20000 });
    expect(parse('', '').data).toEqual({ minPrice: undefined, maxPrice: undefined });
  });

  it('"19,99" 1999 olmaz: kuruşlu, bozuk ya da eksi yazım hata verir', () => {
    for (const text of ['19,99', '1,250.50', '12.34,56', '-5', 'abc']) {
      const r = parse(text);
      expect(r.success).toBe(false);
      expect(r.error?.issues[0]?.path).toEqual(['minPrice']);
    }
  });

  it('en yüksek, en düşükten küçük olamaz', () => {
    expect(parse('500', '100').error?.issues[0]?.path).toEqual(['maxPrice']);
  });
});
