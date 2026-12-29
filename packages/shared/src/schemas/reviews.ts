import { z } from 'zod';
import type { Paginated } from '../api.js';
import { findContactInfo } from '../contact-info.js';
import type { PackageItemView } from './my-orders.js';

/*
 * Karar #87 · Değerlendirme.
 *   - Yalnız teslim alınmış siparişin alıcısı, siparişteki HER ÜRÜN (sipariş satırı) için bir kez: 1–5 yıldız, isteğe bağlı yorum
 *     ve en çok `REVIEW_MAX_PHOTOS` fotoğraf. Ürün sonradan iade edilse de değerlendirme kalır. Alıcı düzenleyebilir, silebilir.
 *   - Sıfır üründe ilan sayfasında ürünün değerlendirmeleri; ikinci elde (ürün tek parça) satıcının değerlendirmeleri. Satıcının
 *     bütün değerlendirmeleri satıcı sayfasında. Ortalama okunurken hesaplanır (ayrı sayaç yok, sayaçla gerçek ayrışamaz).
 *   - Yalnız yıldız veren ortalamaya ve dağılıma girer, listede görünmez: liste yazılı ya da fotoğraflı değerlendirmelerdir.
 *   - Yazarın adı "Elif K." (ad + soyadın baş harfi). Yorumda ve satıcı yanıtında telefon ve e-posta yazılamaz.
 *   - Satıcı her değerlendirmeye bir kez, herkese açık yanıt yazar; değerlendirme sonradan değişirse yanıtını yenileyebilir. Moderatör ve yönetici gerekçeyle kaldırır (işlem geçmişi);
 *     kaldırılan değerlendirme ortalamadan düşer, yazarı düzenleyemez ve silemez. Yazarı askıya alınırsa gizlenir.
 */

export const REVIEW_COMMENT_MIN = 10;
export const REVIEW_COMMENT_MAX = 1000;
export const REVIEW_REPLY_MIN = 2;
export const REVIEW_REPLY_MAX = 500;
export const REVIEW_MAX_PHOTOS = 3;
export const REVIEWS_PAGE_SIZE = 10;
export const REVIEWS_PAGE_MAX = 200;
/** İkinci el ilanın Satıcı bölümünde gösterilen son değerlendirme sayısı */
export const SELLER_REVIEW_PREVIEW = 3;

export const RATING_WORDS = ['', 'Çok kötü', 'Kötü', 'İdare eder', 'İyi', 'Çok iyi'] as const;

const CONTACT_NOT_ALLOWED = 'Telefon numarası ve e-posta yazılamaz: değerlendirmeler herkese açıktır.';

/** Satır sonları tekleşir, üçten çok boş satır ikiye iner, baştaki ve sondaki boşluk atılır */
const tidy = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Yorum isteğe bağlı: boş gelirse `null`; yazıldıysa uzunluk ve iletişim bilgisi denetlenir */
const commentField = z
  .string({ error: 'Geçersiz yorum' })
  .transform(tidy)
  .pipe(
    z.union([
      z.literal('').transform(() => null),
      z
        .string()
        .min(REVIEW_COMMENT_MIN, `Yorum en az ${REVIEW_COMMENT_MIN} karakter olmalı`)
        .max(REVIEW_COMMENT_MAX, `Yorum en fazla ${REVIEW_COMMENT_MAX} karakter olabilir`)
        .refine((s) => findContactInfo(s).length === 0, CONTACT_NOT_ALLOWED),
    ]),
  );

const ratingField = z.coerce
  .number({ error: 'Bir puan seç' })
  .int('Bir puan seç')
  .min(1, 'Bir puan seç')
  .max(5, 'Bir puan seç');

export const reviewIdSchema = z.uuid({ error: 'Geçersiz değerlendirme' });
export const reviewPhotoIdSchema = z.uuid({ error: 'Geçersiz fotoğraf' });

/** Çok parçalı formda aynı ad bir kez gelirse metin, birden çok gelirse dizi olur: ikisi de diziye çevrilir */
const idList = z.preprocess(
  (v) => (v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v]),
  z.array(reviewPhotoIdSchema).max(REVIEW_MAX_PHOTOS, `En çok ${REVIEW_MAX_PHOTOS} fotoğraf`),
);

/** POST /my/reviews (multipart: alanlar + `photos` dosyaları) */
export const createReviewSchema = z.object({
  orderItemId: z.uuid({ error: 'Geçersiz ürün' }),
  rating: ratingField,
  comment: commentField.prefault(''),
});
export type CreateReviewInput = z.output<typeof createReviewSchema>;

/** PATCH /my/reviews/:id (multipart): `keepPhotoIds` kalacak eski fotoğraflar, yeni dosyalar `photos` */
export const updateReviewSchema = z.object({
  rating: ratingField,
  comment: commentField.prefault(''),
  keepPhotoIds: idList,
});
export type UpdateReviewInput = z.output<typeof updateReviewSchema>;

export const replyReviewSchema = z.object({
  text: z
    .string({ error: 'Yanıt zorunlu' })
    .transform(tidy)
    .pipe(
      z
        .string()
        .min(1, 'Yanıt zorunlu')
        .pipe(
          z
            .string()
            .min(REVIEW_REPLY_MIN, `Yanıt en az ${REVIEW_REPLY_MIN} karakter olmalı`)
            .max(REVIEW_REPLY_MAX, `Yanıt en fazla ${REVIEW_REPLY_MAX} karakter olabilir`)
            .refine((s) => findContactInfo(s).length === 0, CONTACT_NOT_ALLOWED),
        ),
    ),
});
export type ReplyReviewInput = z.output<typeof replyReviewSchema>;

export const REVIEW_SORTS = ['yeni', 'yuksek', 'dusuk'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];
export const REVIEW_SORT_LABELS: Record<ReviewSort, string> = { yeni: 'En yeni', yuksek: 'En yüksek puan', dusuk: 'En düşük puan' };

/** Liste süzgeci: sayfa, yıldız (1–5, yoksa hepsi), yalnız fotoğraflı, sıralama */
export const reviewsQuerySchema = z.object({
  page: z.coerce
    .number({ error: 'Geçersiz sayfa' })
    .int('Geçersiz sayfa')
    .min(1, 'Geçersiz sayfa')
    .max(REVIEWS_PAGE_MAX, 'Geçersiz sayfa')
    .default(1),
  puan: z.coerce.number({ error: 'Geçersiz puan' }).int('Geçersiz puan').min(1, 'Geçersiz puan').max(5, 'Geçersiz puan').optional(),
  foto: z
    .enum(['1', '0'], { error: 'Geçersiz süzgeç' })
    .optional()
    .transform((v) => v === '1'),
  sirala: z.enum(REVIEW_SORTS, { error: 'Geçersiz sıralama' }).default('yeni'),
});
export type ReviewsQuery = z.output<typeof reviewsQuerySchema>;

// ───────────────────────── Yanıtlar ─────────────────────────

/** Ortalama ve sayı (ilan sayfasının başlık altı satırı, satıcı kartı). Değerlendirme yoksa alan `null`. */
export interface RatingSummary {
  /** Bir ondalığa yuvarlanmış ortalama (4,6) */
  average: number;
  count: number;
}

/** Bölümün üstü: ortalama, sayı, 5'ten 1'e dağılım, yazılı ve fotoğraflı değerlendirme sayıları */
export interface ReviewStats extends RatingSummary {
  /** dağılım[0] = 1 yıldız … dağılım[4] = 5 yıldız */
  distribution: [number, number, number, number, number];
  /** Listede görünen (yazılı ya da fotoğraflı) değerlendirme sayısı */
  withContent: number;
  withPhotos: number;
}

export interface ReviewPhotoView {
  id: string;
  url: string;
  thumbUrl: string;
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  /** "Elif K." */
  author: string;
  createdAt: string;
  /** Yazarı sonradan değiştirdiyse */
  editedAt: string | null;
  photos: ReviewPhotoView[];
  /** `stale`: yazarı değerlendirmeyi yanıttan sonra değiştirdi */
  reply: { text: string; at: string; stale: boolean } | null;
  /** Satıcı sayfasında ve ikinci el ilanın Satıcı bölümünde: alınan ürün (ilan bugün açıksa numarasıyla, bağlantı için) */
  item: { title: string; listingNo: number | null } | null;
  /** Görüntüleyen bu değerlendirmenin satıcısı; henüz yanıtlamamış ya da yanıtından sonra değerlendirme değişmiş */
  canReply: boolean;
  /** Görüntüleyen bu değerlendirmenin yazarı ("Şikâyet et" çıkmaz, karar #89) */
  isMine: boolean;
}

/**
 * GET /listings/:no/reviews ve GET /sellers/:handle/reviews. `stats` süzgeçten bağımsızdır (bölümün üstü hep aynı kalır); `reviews`
 * süzgece göre. `canModerate` yalnız moderatör ve yöneticide doğru.
 */
export interface ReviewsPage {
  stats: ReviewStats | null;
  reviews: Paginated<PublicReview>;
  canModerate: boolean;
}

/** Siparişlerim'in üstündeki "Değerlendirmeni bekleyenler" şeridinde en çok bu kadar ürün */
export const PENDING_REVIEWS_LIMIT = 8;

/** Değerlendirme listelerindeki ürün: iade adetleri olmadan */
export type ReviewedItem = Omit<PackageItemView, 'returnedQuantity' | 'returnableQuantity'>;

/**
 * GET /my/reviews/pending — teslim alınmış ama henüz değerlendirilmemiş ürünler (en son teslim alınan önce). `item` Siparişlerim'deki
 * ürünle aynı biçimde (pencere aynı); `total` hepsinin sayısı.
 */
export interface PendingReviews {
  items: { item: ReviewedItem; sellerName: string; orderNumber: string; deliveredAt: string }[];
  total: number;
}

/** Satışlarım'ın üstündeki satıcı özeti: puanı ve yanıt bekleyen (yazılı) değerlendirme sayısı */
export interface SellerReviewSummary {
  handle: string;
  rating: RatingSummary | null;
  awaitingReply: number;
}

/** Alıcının kendi değerlendirmesi (Siparişlerim): kaldırıldıysa düzenlenemez */
export interface MyReview {
  id: string;
  rating: number;
  comment: string | null;
  photos: ReviewPhotoView[];
  removed: boolean;
  reply: { text: string; at: string } | null;
}
