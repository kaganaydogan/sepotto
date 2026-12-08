import type { Prisma } from '../generated/prisma/client.js';

/**
 * Herkese açık soru: cevaplanmış ve soranı aktif (askıya alınan üyenin soruları gizlenir, askı kalkınca geri gelir).
 * İlan sayfasındaki sayı (`ListingDetail.questionCount`) ve liste aynı kuralı kullanır.
 */
export const PUBLIC_QUESTION_WHERE = {
  status: 'ANSWERED',
  asker: { status: 'ACTIVE' },
} satisfies Prisma.ListingQuestionWhereInput;

/** Satıcının cevap bekleyen sorusu: soranı aktif (İlanlarım'daki sayı da bu kuralla) */
export const PENDING_QUESTION_WHERE = {
  status: 'PENDING',
  asker: { status: 'ACTIVE' },
} satisfies Prisma.ListingQuestionWhereInput;
