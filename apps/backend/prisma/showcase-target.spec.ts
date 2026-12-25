/** Tanıtım hedefi ve kişisel veri ayıklama (karar #112): hiçbir bağlantı açılmaz, adresler uydurmadır. */
import path from 'node:path';
import { masked, personalDataIn, planShowcase, showcaseEnv } from './showcase-target.js';

const ROOT = path.resolve('/depo/apps/backend');
const DEV = 'postgresql://kullanici:parola@localhost:5432/magaza?schema=public';
const plan = (databaseUrl: string | undefined, storageDir?: string) => planShowcase({ databaseUrl, storageDir, backendRoot: ROOT });

describe('Tanıtım hedefi', () => {
  it('sabit ad, aynı sunucu, ayrı klasör; bakım bağlantısı postgres veritabanına', () => {
    const t = plan(DEV);
    expect(new URL(t.databaseUrl).pathname).toBe('/sepotto_tanitim');
    expect(new URL(t.databaseUrl).host).toBe('localhost:5432');
    expect(new URL(t.adminUrl).pathname).toBe('/postgres');
    expect(t.storageDir).toBe(path.resolve('/depo/storage-tanitim'));
  });

  it('başka bilgisayar, eksik ya da bozuk adres reddedilir; adres ve parola mesajda görünmez', () => {
    expect(() => plan('postgresql://k:gizli@db.example.com/magaza')).toThrow(/yalnız bu bilgisayardaki/);
    expect(() => plan(undefined)).toThrow(/tanımlı değil/);
    let message = '';
    try {
      plan('gizli-bozuk-adres');
    } catch (e) {
      message = String(e);
    }
    expect(message).toMatch(/okunamadı/);
    expect(message).not.toContain('gizli');
  });

  it('geliştirme zaten bu veritabanını ya da klasörü kullanıyorsa reddeder (silinirdi)', () => {
    expect(() => plan('postgresql://k:p@localhost/sepotto_tanitim')).toThrow(/zaten/);
    expect(() => plan(DEV, '../../storage-tanitim')).toThrow(/aynı ya da iç içe/);
    expect(() => plan(DEV, '../../storage-tanitim/foto')).toThrow(/iç içe/);
    expect(() => plan(DEV, '../..')).toThrow(/iç içe/);
    expect(() => plan(DEV, '../../storage')).not.toThrow();
  });

  it('tanıtım sitesi e-posta göndermez: SMTP boş verilir', () => {
    expect(showcaseEnv(plan(DEV))).toMatchObject({ SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' });
  });
});

describe('Kişisel veri taraması', () => {
  it('örnek hesaplar, sitenin adresi ve uydurma numaralar sayılmaz', () => {
    expect(personalDataIn('uye@sepotto.test, destek.sepotto@gmail.com, 05000000000, 0500 000 12 34, +90 500 000 00 00')).toEqual([]);
  });

  it('başka e-posta ve cep numaraları bulunur (json içinde de)', () => {
    expect(personalDataIn('{"email":"biri@ornek.com"}')).toEqual(['biri@ornek.com']);
    // Benzer görünen başka alan adları örnek sayılmaz
    expect(personalDataIn('a@sepotto.test.ornek.com a@xsepotto.test')).toHaveLength(2);
    expect(personalDataIn('baska.destek.sepotto@gmail.com')).toHaveLength(1);
    // Tırnaksız yazılmaz ki gerçek bir numara dosyada durmasın: parçalar birleştirilir
    const number = ['532', '000', '00', '01'];
    for (const text of [
      `0${number.join(' ')}`,
      `0${number.join('')}`,
      `+90 ${number.join(' ')}`,
      `90${number.join('')}`,
      `"${number.join('')}"`,
    ]) {
      expect(personalDataIn(`Ara: ${text}.`), text).toHaveLength(1);
    }
  });

  it('kimlik, sipariş ve takip numaralarının içindeki rakamlar telefon sayılmaz', () => {
    expect(personalDataIn('dddddddd-0005-4000-8000-532000000001 SP-5320000001 153200000019 2026-12-25T05:32:00.000Z')).toEqual([]);
  });

  it('raporda değerin yalnız ilk iki karakteri görünür', () => {
    expect(masked('biri@ornek.com')).toBe('bi***');
  });
});
