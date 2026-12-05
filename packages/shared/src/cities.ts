/*
 * Şehir (karar #69): ilan, 81 ilden biriyle verilir. Liste tek yerde durur; form, sunucu doğrulaması ve
 * arama süzgeci bunu kullanır. Veritabanına ilin adı yazılır; adreste (`/ilanlar?sehir=34`) plaka kodu durur
 * (kısa ve Türkçe harf içermez).
 */

export const CITIES = [
  { code: 1, name: 'Adana' },
  { code: 2, name: 'Adıyaman' },
  { code: 3, name: 'Afyonkarahisar' },
  { code: 4, name: 'Ağrı' },
  { code: 5, name: 'Amasya' },
  { code: 6, name: 'Ankara' },
  { code: 7, name: 'Antalya' },
  { code: 8, name: 'Artvin' },
  { code: 9, name: 'Aydın' },
  { code: 10, name: 'Balıkesir' },
  { code: 11, name: 'Bilecik' },
  { code: 12, name: 'Bingöl' },
  { code: 13, name: 'Bitlis' },
  { code: 14, name: 'Bolu' },
  { code: 15, name: 'Burdur' },
  { code: 16, name: 'Bursa' },
  { code: 17, name: 'Çanakkale' },
  { code: 18, name: 'Çankırı' },
  { code: 19, name: 'Çorum' },
  { code: 20, name: 'Denizli' },
  { code: 21, name: 'Diyarbakır' },
  { code: 22, name: 'Edirne' },
  { code: 23, name: 'Elazığ' },
  { code: 24, name: 'Erzincan' },
  { code: 25, name: 'Erzurum' },
  { code: 26, name: 'Eskişehir' },
  { code: 27, name: 'Gaziantep' },
  { code: 28, name: 'Giresun' },
  { code: 29, name: 'Gümüşhane' },
  { code: 30, name: 'Hakkari' },
  { code: 31, name: 'Hatay' },
  { code: 32, name: 'Isparta' },
  { code: 33, name: 'Mersin' },
  { code: 34, name: 'İstanbul' },
  { code: 35, name: 'İzmir' },
  { code: 36, name: 'Kars' },
  { code: 37, name: 'Kastamonu' },
  { code: 38, name: 'Kayseri' },
  { code: 39, name: 'Kırklareli' },
  { code: 40, name: 'Kırşehir' },
  { code: 41, name: 'Kocaeli' },
  { code: 42, name: 'Konya' },
  { code: 43, name: 'Kütahya' },
  { code: 44, name: 'Malatya' },
  { code: 45, name: 'Manisa' },
  { code: 46, name: 'Kahramanmaraş' },
  { code: 47, name: 'Mardin' },
  { code: 48, name: 'Muğla' },
  { code: 49, name: 'Muş' },
  { code: 50, name: 'Nevşehir' },
  { code: 51, name: 'Niğde' },
  { code: 52, name: 'Ordu' },
  { code: 53, name: 'Rize' },
  { code: 54, name: 'Sakarya' },
  { code: 55, name: 'Samsun' },
  { code: 56, name: 'Siirt' },
  { code: 57, name: 'Sinop' },
  { code: 58, name: 'Sivas' },
  { code: 59, name: 'Tekirdağ' },
  { code: 60, name: 'Tokat' },
  { code: 61, name: 'Trabzon' },
  { code: 62, name: 'Tunceli' },
  { code: 63, name: 'Şanlıurfa' },
  { code: 64, name: 'Uşak' },
  { code: 65, name: 'Van' },
  { code: 66, name: 'Yozgat' },
  { code: 67, name: 'Zonguldak' },
  { code: 68, name: 'Aksaray' },
  { code: 69, name: 'Bayburt' },
  { code: 70, name: 'Karaman' },
  { code: 71, name: 'Kırıkkale' },
  { code: 72, name: 'Batman' },
  { code: 73, name: 'Şırnak' },
  { code: 74, name: 'Bartın' },
  { code: 75, name: 'Ardahan' },
  { code: 76, name: 'Iğdır' },
  { code: 77, name: 'Yalova' },
  { code: 78, name: 'Karabük' },
  { code: 79, name: 'Kilis' },
  { code: 80, name: 'Osmaniye' },
  { code: 81, name: 'Düzce' },
] as const;

export type CityName = (typeof CITIES)[number]['name'];

/** İl adları (zod `enum` için) */
export const CITY_NAMES = CITIES.map((c) => c.name) as unknown as readonly [CityName, ...CityName[]];

/** Seçim listesinde gösterilen sıra: Türkçe alfabeye göre (Çanakkale "C"den sonra, İstanbul "I"dan sonra) */
export const CITIES_BY_NAME = [...CITIES].sort((a, b) => a.name.localeCompare(b.name, 'tr'));

export const cityByCode = (code: number) => CITIES.find((c) => c.code === code);
export const cityByName = (name: string) => CITIES.find((c) => c.name === name);

/**
 * Ayrılma ekiyle il adı: "İzmir'den", "İstanbul'dan", "Muş'tan", "Bitlis'ten" (karar #81, "… gönderilir"). Ünlü uyumu son ünlüden;
 * sert ünsüzle (f, s, t, k, ç, ş, h, p) biten adda ek "t" ile başlar.
 */
export function fromCity(name: string): string {
  const lower = name.toLocaleLowerCase('tr');
  const vowel = [...lower].reverse().find((ch) => 'aeıioöuü'.includes(ch)) ?? 'a';
  const front = 'eiöü'.includes(vowel);
  const hard = 'fstkçşhp'.includes(lower.at(-1) ?? '');
  return `${name}'${hard ? 't' : 'd'}${front ? 'en' : 'an'}`;
}
