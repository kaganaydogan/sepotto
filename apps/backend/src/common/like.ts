/**
 * Prisma `contains` aranan metni SQL LIKE kalıbına olduğu gibi koyar: "%" her şeyle, "_" herhangi bir
 * karakterle eşleşir. Kullanıcının yazdığı karakterler harfiyen aransın diye önlerine "\" konur.
 */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Kelimenin Türkçe harf kuralıyla yazılışları (LIKE için kaçışlı): "ışık" → "ışık", "IŞIK", "Işık"… Veritabanının büyük / küçük harf
 * eşlemesi dil ayarına göre değişir ("İ" ile "i"yi çoğu ayar eşlemez); hepsi aranınca sonuç ayardan bağımsız olur.
 */
export function caseVariants(term: string): string[] {
  const lower = term.toLocaleLowerCase('tr');
  const capital = lower.charAt(0).toLocaleUpperCase('tr') + lower.slice(1);
  return [...new Set([term, lower, term.toLocaleUpperCase('tr'), capital, term.toLowerCase(), term.toUpperCase()])].map(escapeLike);
}

/** Arama kutusundaki metni kelimelere böler (en fazla 5 kelime: aşırı uzun sorgu veritabanını yormasın). */
export function searchTerms(q: string | undefined): string[] {
  return (q ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
}
