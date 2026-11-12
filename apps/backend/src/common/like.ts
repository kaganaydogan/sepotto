/**
 * Prisma `contains` aranan metni SQL LIKE kalıbına olduğu gibi koyar: "%" her şeyle, "_" herhangi bir
 * karakterle eşleşir. Kullanıcının yazdığı karakterler harfiyen aransın diye önlerine "\" konur.
 */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Arama kutusundaki metni kelimelere böler (en fazla 5 kelime: aşırı uzun sorgu veritabanını yormasın). */
export function searchTerms(q: string | undefined): string[] {
  return (q ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
}
