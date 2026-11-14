/**
 * Arka arkaya dizilmiş gruplardan bir sayfa almak için her gruptan kaç kayıt atlanıp kaç kayıt alınacağını hesaplar.
 *
 * Neden var: fiyat sıralamasında farklı para birimleri kur çevrimi olmadan karşılaştırılamaz (100 $ < 200 TL değil).
 * Bu yüzden sonuçlar önce para birimine göre gruplanır (TL, $, €), her grup kendi içinde fiyata göre sıralanır.
 * Örnek: 30 TL, 10 $ ve 5 € ilanı varken sayfa boyu 24 ise 2. sayfa = TL'den 24 atla 6 al + $'dan 10 al + €'dan 5 al.
 * Para birimi başına bir sorgu yapılır; sayfa genelde tek gruba düşer (çoğu ilan TL).
 *
 * @param groups sıralı gruplar ve kayıt sayıları
 * @param skip   bütün liste içinde atlanacak kayıt sayısı (önceki sayfalar)
 * @param take   sayfa boyu
 */
export function pageSlices<K>(groups: { key: K; count: number }[], skip: number, take: number) {
  const slices: { key: K; skip: number; take: number }[] = [];
  let offset = 0; // bu grubun bütün listedeki ilk sırası
  let remaining = take;
  for (const g of groups) {
    if (remaining <= 0) break;
    const start = Math.max(0, skip - offset); // bu grubun içinde atlanacak
    if (start < g.count) {
      const n = Math.min(g.count - start, remaining);
      slices.push({ key: g.key, skip: start, take: n });
      remaining -= n;
    }
    offset += g.count;
  }
  return slices;
}
