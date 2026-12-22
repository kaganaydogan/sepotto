import { IN_APP_LOCKED, NOTIFICATION_DEFAULTS, TOPIC_OF, type NotificationType, type TopicSetting } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

/** Biriken türler: kişinin aynı hedefteki okunmamış bildirimi tek satırdır (migration'daki `Notification_open_group_idx`) */
const GROUPED = new Set<NotificationType>(['NEW_MESSAGE', 'PRICE_DROPPED']);

const SUBJECT_MAX = 200;
const subjectOf = (s: string) => (s.trim() || '—').slice(0, SUBJECT_MAX);

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  /** İlan ya da ürün adı; özel içerik (mesaj metni, gerekçe) YAZILMAZ */
  subject: string;
  /** Şikâyet sonucunda boş, ötekilerde hedefin kimliği */
  targetId: string | null;
  at?: Date;
}

/** Okunmamış satır varken yeni olay: sayı artar, satır öne çıkar, kişinin ŞİMDİKİ tercihine uyar (sitede açıldıysa görünür olur) */
const MERGE = Prisma.sql`DO UPDATE SET "count" = "Notification"."count" + 1, "subject" = EXCLUDED."subject", "createdAt" = EXCLUDED."createdAt",
  "silent" = EXCLUDED."silent",
  "emailAttempts" = CASE WHEN "Notification"."emailPending" THEN "Notification"."emailAttempts" ELSE 0 END, "emailPending" = "Notification"."emailPending" OR EXCLUDED."emailPending"`;

/**
 * Satıcıya yeni sipariş e-postasını sipariş işlemi kendisi (ayrıntılı) gönderir; bildirim e-postası ayrıca gitmez. Satır "gitti" diye
 * yazılır; gönderilemezse sipariş servisi işareti geri alır, `NotificationMailer` kısa bildirim e-postasıyla yeniden dener (karar #96).
 */
const OWN_MAIL = new Set<NotificationType>(['ORDER_RECEIVED']);

/** Kişinin bu türdeki tercihi (karar #91): satırı yoksa varsayılan; sipariş ve satış sitede kapatılamaz */
export async function preferenceOf(tx: Pick<Tx, 'notificationSetting'>, userId: string, type: NotificationType): Promise<TopicSetting> {
  const topic = TOPIC_OF[type];
  const row = await tx.notificationSetting.findUnique({ where: { userId_topic: { userId, topic } }, select: { inApp: true, email: true } });
  const pref = row ?? NOTIFICATION_DEFAULTS[topic];
  return { inApp: IN_APP_LOCKED.includes(topic) || pref.inApp, email: pref.email };
}

/**
 * Karar #90 · Bildirim yazar, çağıranın işleminde (işlem geri alınırsa bildirim de olmaz). Kendine bildirim gönderilmez: `actorId`
 * alıcıyla aynıysa bir şey yazılmaz. Biriken türde okunmamış satır varsa sayısı artar ve en üste çıkar.
 * Karar #91 · Tercih: konu sitede kapalıysa satır "sessiz" yazılır (listede yok, yalnız e-posta için); ikisi de kapalıysa hiç yazılmaz.
 * E-posta işlem bittikten sonra `NotificationMailer` ile gider; biriken satır ikinci kez e-posta göndermez.
 */
export async function notify(tx: Tx, input: NotifyInput, actorId: string | null): Promise<void> {
  if (actorId !== null && actorId === input.userId) return;
  const pref = await preferenceOf(tx, input.userId, input.type);
  if (!pref.inApp && !pref.email) return;
  const silent = !pref.inApp;
  const emailPending = pref.email;
  const subject = subjectOf(input.subject);
  const at = input.at ?? new Date();
  if (GROUPED.has(input.type)) {
    await tx.$executeRaw`
      INSERT INTO "Notification" ("id", "userId", "type", "subject", "targetId", "count", "createdAt", "silent", "emailPending")
      VALUES (uuidv7(), ${input.userId}::uuid, ${input.type}::"NotificationType", ${subject}, ${input.targetId}::uuid, 1, ${at}, ${silent}, ${emailPending})
      ON CONFLICT ("userId", "type", "targetId") WHERE "readAt" IS NULL AND "type" IN ('NEW_MESSAGE', 'PRICE_DROPPED')
      ${MERGE}`;
    return;
  }
  await tx.notification.create({
    data: { userId: input.userId, type: input.type, subject, targetId: input.targetId, createdAt: at, silent, emailPending, emailedAt: emailPending && OWN_MAIL.has(input.type) ? at : null },
    select: { id: true },
  });
}

/** Birden çok kişiye aynı olay (ör. şikâyet edenler); `actorId` olan kişi atlanır */
export async function notifyMany(tx: Tx, inputs: NotifyInput[], actorId: string | null): Promise<void> {
  for (const input of inputs) await notify(tx, input, actorId);
}

/**
 * Fiyat düşüşü: ilanı favoriye ekleyen herkese (sahibi ve karar veren hariç) tek sorguda yazılır; okunmamış satırı olanda sayı artar.
 * Binlerce favorili ilanda da onay işlemi kısa kalır (satır satır yazmak işlemi zaman aşımına düşürebilirdi).
 */
export async function notifyPriceDrop(tx: Tx, listing: { id: string; ownerId: string; title: string }, actorId: string | null, at = new Date()) {
  await tx.$executeRaw`
    INSERT INTO "Notification" ("id", "userId", "type", "subject", "targetId", "count", "createdAt", "silent", "emailPending")
    SELECT uuidv7(), f."userId", 'PRICE_DROPPED'::"NotificationType", ${subjectOf(listing.title)}, ${listing.id}::uuid, 1, ${at},
      NOT COALESCE(s."inApp", ${NOTIFICATION_DEFAULTS.PRICE_DROPS.inApp}), COALESCE(s."email", ${NOTIFICATION_DEFAULTS.PRICE_DROPS.email})
    FROM "Favorite" f
    LEFT JOIN "NotificationSetting" s ON s."userId" = f."userId" AND s."topic" = 'PRICE_DROPS'
    WHERE f."listingId" = ${listing.id}::uuid AND f."userId" <> ${listing.ownerId}::uuid
      AND (${actorId}::uuid IS NULL OR f."userId" <> ${actorId}::uuid)
      AND (COALESCE(s."inApp", ${NOTIFICATION_DEFAULTS.PRICE_DROPS.inApp}) OR COALESCE(s."email", ${NOTIFICATION_DEFAULTS.PRICE_DROPS.email}))
    ON CONFLICT ("userId", "type", "targetId") WHERE "readAt" IS NULL AND "type" IN ('NEW_MESSAGE', 'PRICE_DROPPED')
    ${MERGE}`;
}

/** Konuşma okununca (açıldı, yanıt yazıldı, silindi) o konuşmanın mesaj bildirimi de okunur */
export async function readConversationNotifications(db: Pick<Tx, 'notification'>, userId: string, conversationId: string, at = new Date()) {
  await db.notification.updateMany({
    where: { userId, type: 'NEW_MESSAGE', targetId: conversationId, readAt: null },
    data: { readAt: at },
  });
}
