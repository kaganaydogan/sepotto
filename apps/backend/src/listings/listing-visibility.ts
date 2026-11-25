import type { Prisma } from '../generated/prisma/client.js';
import { escapeLike, searchTerms } from '../common/like.js';

/**
 * Herkesin gördüğü ilanlar (karar #23, #52, #63): yalnız **Yayında** ve sahibi **Aktif** olan ilan.
 * Taslak, onay bekleyen, reddedilen, pasif, tamamlanan, kaldırılan ve silinen ilan hiçbir listede çıkmaz; sahibi
 * askıya alınan kullanıcının ilanları da (askı kalkınca kendiliğinden geri gelir, ilan durumu değişmez).
 * İlan Ara, İlan Detay ve Ana Sayfa bu koşulu kullanır: kural tek yerde durur.
 * Fotoğraf erişimi aynı kuralı `ListingsService.photoPath` içinde uygular (karar #40).
 */
export const PUBLIC_LISTING_WHERE = {
  status: 'PUBLISHED',
  owner: { status: 'ACTIVE' },
  publishedAt: { not: null },
} satisfies Prisma.ListingWhereInput;

/**
 * Kelime araması: her kelime başlıkta veya açıklamada geçmeli (Türkçe küçük harfe çevrilmiş `searchText`, trigram
 * indeksli); yalnız rakamdan oluşan kelime ilan numarasıyla da eşleşir. "%" ve "_" harfiyen aranır (escapeLike).
 * İlanlarım ve İlan Ara aynı kuralı kullanır.
 */
export function listingTextWhere(q: string | undefined): Prisma.ListingWhereInput {
  return {
    AND: searchTerms(q).map((term) => ({
      OR: [
        { searchText: { contains: escapeLike(term.toLocaleLowerCase('tr')) } },
        ...(/^\d{1,9}$/.test(term) ? [{ number: Number(term) }] : []),
      ],
    })),
  };
}
