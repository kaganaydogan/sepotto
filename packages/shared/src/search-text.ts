/*
 * Arama için harf katlama (karar #52, #69). Türkçe küçük harfe çevrilir, sonra noktasız "ı" da "i" sayılır.
 *
 * Neden: Türkçede "I"nın küçüğü "ı"dır. İngilizce klavyede, Caps Lock'la ya da telefonda "BISIKLET" yazan kullanıcının
 * kelimesi "bısıklet" olur ve "bisiklet" ilanını bulamaz; "NIKE" yazan "Nike"ı bulamaz. İkisi de aynı biçime katlanınca
 * ("bisiklet") her yazılış bulur. Tek yan etkisi: "ışık" araması "işik" yazılmış ilanı da bulur (kullanıcının işine yarar).
 *
 * Arama metni (`Listing.searchText`), aranan kelime, marka anahtarı ve arama önerileri aynı fonksiyonu kullanır: biri
 * katlayıp öbürü katlamazsa eşleşme bozulur. Uzunluk değişmez (her harf tek harfe döner): vurgulama konumları doğru kalır.
 */
export const foldForSearch = (text: string) => text.toLocaleLowerCase('tr').replace(/ı/g, 'i');

/** İlanın arama metni: başlık + marka + açıklama, katlanmış (`Listing.searchText`, trigram indeksli) */
export const listingSearchText = (parts: { title: string; brand: string | null; description: string }) =>
  foldForSearch([parts.title, parts.brand, parts.description].filter(Boolean).join(' '));
