import type { Prisma } from '../generated/prisma/client.js';
import { foldForSearch } from '@sepotto/shared';
import { escapeLike, searchTerms } from '../common/like.js';

/**
 * Herkesin gördüğü ilanlar (karar #23, #52, #63, #69): **Yayında**, sahibi **Aktif**, kategorisi ve ana kategorisi
 * **açık** olan ilan. Taslak, onay bekleyen, reddedilen, pasif, tamamlanan, kaldırılan ve silinen ilan hiçbir yerde
 * çıkmaz; sahibi askıya alınan kullanıcının ve kapatılan kategorideki ilanlar da. Askı kalkınca ya da kategori yeniden
 * açılınca ilan kendiliğinden geri gelir (ilanın durumu değişmez).
 * İlan Detay (12) bunu kullanır; listeler ayrıca stoğu ister (`LISTED_WHERE`).
 * Fotoğraf erişimi aynı kuralı `isPubliclyVisible` ile uygular (karar #40): ikisi aynı dosyada durur, birlikte değişir.
 */
export const PUBLIC_LISTING_WHERE = {
  status: 'PUBLISHED',
  owner: { status: 'ACTIVE' },
  publishedAt: { not: null },
  // İlan yalnız alt kategoriye verilir (karar #31): kendisi de ana kategorisi de açık olmalı
  category: { isActive: true, parent: { isActive: true } },
} satisfies Prisma.ListingWhereInput;

/**
 * Listelerde (İlan Ara, Ana Sayfa, Benzer ilanlar) çıkan ilanlar: herkese açık, stoğu olan ve fiyatı TL olan (karar #69).
 * Stoğu biten ilan alıcıyı boşuna uğraştırmasın; ilan sayfası ise açık kalır ("Tükendi"), paylaşılmış bağlantı ölmez.
 * Karar #69'dan önce dolar/euro ile verilmiş ilan (artık verilemez) TL fiyatlarla karşılaştırılamaz: listeye ve fiyat sıralamasına
 * girmez; sahibi düzenleyip fiyatı TL olarak yeniden girer (form TL dışı fiyatı boş açar).
 */
export const LISTED_WHERE = {
  ...PUBLIC_LISTING_WHERE,
  stock: { gt: 0 },
  currency: 'TRY',
} satisfies Prisma.ListingWhereInput;

/**
 * İlanın kategorisi açık mı: kendisi ve ana kategorisi aktif (karar #32, #69). `PUBLIC_LISTING_WHERE` ile aynı kural; onay
 * kontrolü (moderasyon), İlanlarım'daki uyarı ve fotoğraf erişimi bunu kullanır: ana kategorisi olmayan (ana kategoriye
 * bağlanmış eski) ilan da kapalı sayılır, çünkü herkese açık sorgu onu da göstermez.
 */
export function isCategoryOpen(category: { isActive: boolean; parent: { isActive: boolean } | null } | null): boolean {
  return category?.isActive === true && category.parent?.isActive === true;
}

/** `PUBLIC_LISTING_WHERE` ile aynı kural, okunmuş bir satır için (fotoğraf erişimi). */
export const PUBLIC_VISIBILITY_SELECT = {
  status: true,
  publishedAt: true,
  owner: { select: { status: true } },
  category: { select: { isActive: true, parent: { select: { isActive: true } } } },
} satisfies Prisma.ListingSelect;

export function isPubliclyVisible(l: Prisma.ListingGetPayload<{ select: typeof PUBLIC_VISIBILITY_SELECT }>): boolean {
  return (
    l.status === 'PUBLISHED' &&
    l.owner.status === 'ACTIVE' &&
    l.publishedAt !== null &&
    isCategoryOpen(l.category)
  );
}

/**
 * Kelime araması: her kelime başlıkta, markada veya açıklamada geçmeli (`searchText`: `foldForSearch` ile katlanmış,
 * trigram indeksli; marka ve "ı" = "i" katlaması karar #69'dan beri); yalnız rakamdan oluşan kelime ilan numarasıyla da eşleşir.
 * "%" ve "_" harfiyen aranır (escapeLike).
 * İlanlarım ve İlan Ara aynı kuralı kullanır.
 */
export function listingTextWhere(q: string | undefined): Prisma.ListingWhereInput {
  return {
    AND: searchTerms(q).map((term) => ({
      OR: [
        { searchText: { contains: escapeLike(foldForSearch(term)) } },
        ...(/^\d{1,9}$/.test(term) ? [{ number: Number(term) }] : []),
      ],
    })),
  };
}
