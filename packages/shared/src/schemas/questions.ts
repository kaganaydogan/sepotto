import { z } from 'zod';
import type { Paginated } from '../api.js';
import { findContactInfo } from '../contact-info.js';

/*
 * Karar #82 · Soru ve cevap. İlan sayfasında herkese açık soru, satıcının cevabı.
 *   - Soran: oturumu açık (aktif) üye; kendi ilanına soramaz. İlan herkese açık ve stokta olmalı.
 *   - Herkes yalnız CEVAPLANMIŞ soruları görür (ön onay yok: satıcının cevabı soruyu yayımlar). Soran, bekleyen ya da
 *     yayımlanmayan kendi sorusunu görür; satıcı bekleyen bütün soruları ilan sayfasında görür ve cevaplar.
 *   - Soranın adı gösterilmez (gizlilik; alıcıya yararı yok). Cevap bir kez verilir, sonradan değiştirilemez.
 *   - Soruda ve cevapta telefon ve e-posta yazılamaz (`findContactInfo`; ilanda moderatöre işaretlenir, burada ön onay
 *     olmadığı için baştan reddedilir).
 *   - Satıcı cevaplanmamış soruyu yayımlamadan kaldırabilir; moderatör ve yönetici her soruyu gerekçeyle kaldırır (işlem geçmişi).
 *   - Bildirim sonra; o zamana kadar satıcı bekleyen soruları İlanlarım'daki karttan görür.
 */

export const QUESTION_MIN = 10;
export const QUESTION_MAX = 500;
export const ANSWER_MIN = 2;
export const ANSWER_MAX = 1000;
/** Herkese açık soruların sayfa boyu (ilan sayfası önce 5'ini gösterir, "Tüm soruları göster" gerisini açar) */
export const QUESTIONS_PAGE_SIZE = 10;
export const QUESTIONS_PAGE_MAX = 100;
/** Bir üyenin aynı ilanda cevap bekleyen en çok soru sayısı */
export const QUESTION_PENDING_LIMIT = 3;
/** Bir üyenin bir saatte sorabileceği en çok soru (bütün ilanlarda) */
export const QUESTION_HOURLY_LIMIT = 10;
/** Satıcıya ilan sayfasında gösterilen bekleyen soru sayısının üstü (en eskiler önce) */
export const QUESTION_INBOX_LIMIT = 50;
/** Sorana gösterilen, henüz yayımlanmamış kendi soruları */
export const OWN_QUESTIONS_LIMIT = 10;

export const CONTACT_NOT_ALLOWED = 'Telefon numarası ve e-posta yazılamaz: sorular ve cevaplar herkese açıktır.';

/**
 * Serbest metin: baştaki/sondaki boşluk atılır, Windows satır sonu tekleşir, üçten çok boş satır ikiye iner. Boşsa yalnız
 * "zorunlu" hatası çıkar; uzunluk ve iletişim bilgisi ancak bir şey yazılınca denetlenir.
 */
function questionText(label: string, min: number, max: number) {
  return z
    .string({ error: `${label} zorunlu` })
    .transform((s) => s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim())
    .pipe(
      z
        .string()
        .min(1, `${label} zorunlu`)
        .pipe(
          z
            .string()
            .min(min, `${label} en az ${min} karakter olmalı`)
            .max(max, `${label} en fazla ${max} karakter olabilir`)
            .refine((s) => findContactInfo(s).length === 0, CONTACT_NOT_ALLOWED),
        ),
    );
}

export const askQuestionSchema = z.object({ text: questionText('Soru', QUESTION_MIN, QUESTION_MAX) });
export type AskQuestionInput = z.output<typeof askQuestionSchema>;

export const answerQuestionSchema = z.object({ text: questionText('Cevap', ANSWER_MIN, ANSWER_MAX) });
export type AnswerQuestionInput = z.output<typeof answerQuestionSchema>;

export const questionIdSchema = z.uuid({ error: 'Geçersiz soru' });

export const questionsQuerySchema = z.object({
  page: z.coerce
    .number({ error: 'Geçersiz sayfa' })
    .int('Geçersiz sayfa')
    .min(1, 'Geçersiz sayfa')
    .max(QUESTIONS_PAGE_MAX, 'Geçersiz sayfa')
    .default(1),
});
export type QuestionsQuery = z.output<typeof questionsQuerySchema>;

/** Herkese açık soru: soranın kimliği yoktur. `mine`: görüntüleyen bu soruyu kendisi sormuş. */
export interface PublicQuestion {
  id: string;
  text: string;
  answer: string;
  askedAt: string;
  answeredAt: string;
  mine: boolean;
}

/** Soranın henüz yayımlanmamış kendi sorusu: cevap bekliyor ya da satıcı / moderatör yayımlamadı */
export interface OwnQuestion {
  id: string;
  text: string;
  status: 'PENDING' | 'REMOVED';
  askedAt: string;
}

/** Satıcının cevap bekleyen sorusu (yalnız ilan sahibine) */
export interface InboxQuestion {
  id: string;
  text: string;
  askedAt: string;
}

/**
 * GET /listings/:no/questions?page=1 — ilan sayfasının Soru ve cevap bölümü. Görünürlük İlan Detay ile aynı (`PUBLIC_LISTING_WHERE`;
 * aksi hâlde aynı 404). `answered` herkese; `mine` yalnız sorana, `inbox` yalnız ilan sahibine (ikisi de 1. sayfada), `canModerate`
 * yalnız moderatör ve yöneticide doğrudur. `canAsk`: görüntüleyen bu ilana şu an soru sorabilir mi (misafirde de doğru: giriş
 * yapınca sorar); değilse `askBlocked` nedenini söyler.
 */
export interface ListingQuestions {
  answered: Paginated<PublicQuestion>;
  mine: OwnQuestion[];
  inbox: InboxQuestion[];
  canAsk: boolean;
  askBlocked: 'OWN_LISTING' | 'SOLD_OUT' | null;
  canModerate: boolean;
}
