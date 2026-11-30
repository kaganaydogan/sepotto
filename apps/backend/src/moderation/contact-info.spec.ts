import { describe, expect, it } from 'vitest';
import { findContactInfo } from '@sepotto/shared';

/** İlan metninde iletişim bilgisi arama (karar #75): moderatör ekranındaki "Otomatik denetim" bunu kullanır. */
describe('findContactInfo', () => {
  const phones = (t: string) => findContactInfo(t).filter((m) => m.kind === 'phone').map((m) => m.value);

  it('Türkiye telefon numarasını farklı yazımlarda bulur', () => {
    for (const t of [
      '0500 000 57 45',
      '05000005745',
      '+90 500 000 57 45',
      '+90 (532) 412-57-45',
      '90 532.412.57.45',
      '0 500 000 57 45',
      '532 412 57 45',
      '0212 555 12 34',
    ]) {
      expect(phones(`Akşam arayın: ${t} lütfen`), t).toEqual([t]);
    }
  });

  it('fiyat, model, kapasite ve uzun seri numarasını telefon saymaz', () => {
    for (const t of [
      'iPhone 13 128 GB, 2024 model',
      'Fiyat 12.500 TL, pazarlık payı 1.000 TL',
      'ISBN 9786051234567 baskı 2021',
      'Seri no 1234567890123',
      'Boy 175–182 cm, 54 kadro',
      'Pil sağlığı %91, 3 saat gidiyor',
    ]) {
      expect(phones(t), t).toEqual([]);
    }
  });

  it('e-postayı bulur; e-postanın içindeki rakamlar ayrıca telefon sayılmaz', () => {
    const m = findContactInfo('Bana yazın: satici.5324125745@ornek.com.tr veya mesaj atın');
    expect(m).toEqual([{ kind: 'email', start: 12, end: 42, value: 'satici.5324125745@ornek.com.tr' }]);
  });

  it('konumları metin sırasıyla verir (işaretlemek için)', () => {
    const text = 'Tel 0500 000 57 45, e-posta a@b.co';
    const m = findContactInfo(text);
    expect(m.map((x) => x.kind)).toEqual(['phone', 'email']);
    for (const x of m) expect(text.slice(x.start, x.end)).toBe(x.value);
  });

  it('satır sonu iki satırı tek numaraya birleştirmez; gruplu uzun sayının ortasından numara çıkmaz', () => {
    expect(phones('Kapasite 532\n412 57 45 cm ölçü')).toEqual([]);
    expect(phones('Hesap 1 234 567 89 01 numaralı')).toEqual([]);
    expect(phones('TR33 0006 1005 1978 6457 8413 26')).toEqual([]);
    // Satırın başındaki numara yine bulunur
    expect(phones('Ölçüler aşağıda\n0500 000 57 45')).toEqual(['0500 000 57 45']);
  });

  it('önekli numara, önünde rakam olsa da bulunur; 0850 gibi numaralar da (kaçan numara yanlış uyarıdan kötüdür)', () => {
    expect(phones('7/24 0500 000 57 45 arayın')).toEqual(['0500 000 57 45']);
    expect(phones('Fiyat 1500 0500 000 57 45')).toEqual(['0500 000 57 45']);
    expect(phones('Tel 0850 123 45 67')).toEqual(['0850 123 45 67']);
    expect(phones('Kod 12 +90 500 000 57 45')).toEqual(['+90 500 000 57 45']);
  });

  it('iletişim bilgisi yoksa boş döner', () => {
    expect(findContactInfo('Kutusu ve faturası duruyor, ekranında çizik yok.')).toEqual([]);
  });
});
