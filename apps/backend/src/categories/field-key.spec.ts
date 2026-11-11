import { fieldKeyFrom } from './field-key.js';

describe('özel alan sistem anahtarı', () => {
  it('alan adından okunur, ASCII bir anahtar üretir', () => {
    expect(fieldKeyFrom('Kilometre', [])).toBe('kilometre');
    expect(fieldKeyFrom('Model yılı', [])).toBe('modelYili');
    expect(fieldKeyFrom('Ürün durumu', [])).toBe('urunDurumu');
    expect(fieldKeyFrom('İŞLEMCİ ÇEKİRDEK SAYISI', [])).toBe('islemciCekirdekSayisi');
    expect(fieldKeyFrom('Oda sayısı (1+1)', [])).toBe('odaSayisi11');
    expect(fieldKeyFrom('Ağırlık / kg', [])).toBe('agirlikKg');
  });

  it('rakamla başlayan addan da harfle başlayan anahtar üretir', () => {
    expect(fieldKeyFrom('4x4 çekiş', [])).toBe('alan4x4Cekis');
  });

  it('kullanılmış anahtar varsa sonuna sayı ekler (pasif alanlar da sayılır)', () => {
    expect(fieldKeyFrom('Durum', ['durum'])).toBe('durum2');
    expect(fieldKeyFrom('Durum', ['durum', 'durum2'])).toBe('durum3');
  });

  it('en fazla 40 karakter', () => {
    const key = fieldKeyFrom('Çok uzun bir alan adı bu kadar uzun olabilir mi acaba', []);
    expect(key.length).toBeLessThanOrEqual(40);
    expect(fieldKeyFrom('a'.repeat(40), ['a'.repeat(40)])).toBe(`${'a'.repeat(39)}2`);
  });
});
