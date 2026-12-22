/**
 * İşlem geçmişi kaydının konusu (kişi, ilan, sipariş, kategori, ayar) ve yönetimdeki sayfası. Adlar kayıttaki (işlem anındaki) hâliyle.
 * Son işlemler akışı (karar #93) ve Yönetim › İşlem geçmişi (karar #94) aynı kuralı kullanır.
 */
export type Meta = Record<string, unknown> | null;
export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
export const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export function subjectOf(type: string, id: string, m: Record<string, unknown>): { subject: string | null; href: string | null } {
  switch (type) {
    case 'user':
      return { subject: str(obj(m.target)?.name), href: `/yonetim/kullanicilar/${id}` };
    case 'listing':
      return { subject: str(obj(m.listing)?.title), href: `/yonetim/ilanlar/${id}` };
    case 'report':
      return { subject: str(obj(m.listing)?.title) ?? str(obj(m.person)?.name), href: null };
    case 'order': {
      const number = str(m.number);
      return { subject: number, href: number ? `/yonetim/siparisler/${number}` : null };
    }
    case 'category':
      return { subject: str(m.name) ?? str(m.to) ?? str(m.from), href: `/yonetim/kategoriler/${id}` };
    case 'Review':
      return { subject: str(m.item), href: null };
    case 'setting':
      return { subject: 'İlan sınırları', href: '/yonetim/ayarlar' };
    case 'ListingQuestion':
      return { subject: typeof m.listingNumber === 'number' ? `İlan no ${m.listingNumber}` : null, href: null };
    default:
      return { subject: null, href: null };
  }
}
