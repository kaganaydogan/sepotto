/**
 * İlan metninde iletişim bilgisi arama (karar #75). İlan kuralı: başlık, açıklama ve fotoğraflarda telefon,
 * e-posta, adres yazılmaz (karar #70). Moderatör ekranı bulduklarını işaretler, ilan formu satıcıyı göndermeden önce uyarır
 * (karar #131); ikisi de KARAR VERMEZ (yanlış pozitif olabilir: kararı moderatör verir). Yalnız biçime bakar, numaranın gerçek olup olmadığını bilemez.
 *
 * Telefon: Türkiye numarası; başında +90 / 90 / 0 olabilir, araya boşluk, nokta, tire, parantez girebilir
 * ("0500 000 57 45", "+90 (500) 000-57-45", "05000005745", "212 555 12 34", "0850 123 45 67"). Rakam dizisinin ortasından başlamaz
 * (ISBN, seri no gibi uzun sayıların bir parçası telefon sayılmaz). Başında 0 / 90 / +90 OLMAYAN numara, önünde "rakam + ayırıcı"
 * varsa da başlamaz ("1 234 567 89 01", IBAN gibi gruplu sayıların kuyruğu); önekli numara bu durumda da bulunur ("7/24 0532…",
 * "Fiyat 1500 0532…": kaçan numara yanlış uyarıdan kötüdür). Ayırıcı yalnız boşluk, nokta ve tire: satır sonu iki satırı birleştirmez.
 * Alanlar ayrı ayrı taranır (başlık, marka, açıklama…): bir alanın sonu ötekinin başıyla birleşip numara gibi görünmesin.
 * E-posta: "ad@alan.uzanti".
 */
export interface ContactMatch {
  kind: 'phone' | 'email';
  /** Metindeki konum: [start, end) */
  start: number;
  end: number;
  value: string;
}

const SEP = String.raw`[ .\-]?`;
const PHONE = new RegExp(
  // Önek (+90 / 90 / 0) varsa önüne bakılmaz; yoksa önünde "rakam + ayırıcı" olmamalı. Alan kodu 2xx–5xx ve 8xx (0850 gibi)
  String.raw`(?<![\d+])(?:\+?90${SEP}(?:0${SEP})?|0${SEP}|(?<!\d[ .\-]))\(?[2-58]\d{2}\)?${SEP}\d{3}${SEP}\d{2}${SEP}\d{2}(?!\d)`,
  'g',
);
const EMAIL = /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu;

/** Metindeki telefon ve e-posta parçaları, konum sırasıyla (çakışanlarda önce gelen kalır). */
export function findContactInfo(text: string): ContactMatch[] {
  const found: ContactMatch[] = [];
  for (const [kind, re] of [
    ['email', EMAIL],
    ['phone', PHONE],
  ] as const) {
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      found.push({ kind, start, end: start + m[0].length, value: m[0] });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  // Çakışanları at (e-postanın içindeki rakamlar ayrıca telefon sayılmasın)
  const out: ContactMatch[] = [];
  for (const m of found) if (!out.length || m.start >= out[out.length - 1].end) out.push(m);
  return out;
}
