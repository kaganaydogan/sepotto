-- Karar #90 · Bildirimler. İlk kurulumdaki bildirim tablosu hiç kullanılmadı (boş): tür ve tablo yeniden kurulur. Yeni tür değeri
-- aynı işlemde kısmi indekste kullanılamadığı için (PostgreSQL) değer eklemek yerine tür baştan yazılır.

DROP TABLE "Notification";
DROP TYPE "NotificationType";

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('NEW_MESSAGE', 'LISTING_APPROVED', 'LISTING_REJECTED', 'LISTING_REMOVED', 'PRICE_DROPPED', 'QUESTION_RECEIVED', 'QUESTION_ANSWERED', 'ORDER_RECEIVED', 'ORDER_CANCELLED_BY_BUYER', 'RETURN_REQUESTED', 'ORDER_SHIPPED', 'ORDER_CANCELLED_BY_SELLER', 'RETURN_APPROVED', 'RETURN_REJECTED', 'REVIEW_RECEIVED', 'REVIEW_REPLIED', 'REVIEW_REMOVED', 'REPORT_RESOLVED');

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "subject" TEXT NOT NULL,
    "targetId" UUID,
    "count" INTEGER NOT NULL DEFAULT 1,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt" DESC);
CREATE INDEX "Notification_readAt_idx" ON "Notification"("readAt");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kısıtlar: şikâyet sonucunun hedefi yok, ötekilerin var; sayı en az 1; konu boş değil ve kısa
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_target" CHECK (("type" = 'REPORT_RESOLVED') = ("targetId" IS NULL));
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_count" CHECK ("count" >= 1);
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_subject" CHECK (char_length("subject") BETWEEN 1 AND 200);

-- Okunmamış sayısı (zil) için
CREATE INDEX "Notification_unread_idx" ON "Notification"("userId") WHERE "readAt" IS NULL;

-- Biriken bildirim: aynı kişide aynı konuşmanın / ilanın okunmamış tek satırı
CREATE UNIQUE INDEX "Notification_open_group_idx" ON "Notification"("userId", "type", "targetId")
  WHERE "readAt" IS NULL AND "type" IN ('NEW_MESSAGE', 'PRICE_DROPPED');

-- AlterTable: son onaylanan fiyat; yayına çıkmış ilanlarda bugünkü fiyat
ALTER TABLE "Listing" ADD COLUMN "publishedPrice" DECIMAL(12,2);
UPDATE "Listing" SET "publishedPrice" = "price" WHERE "publishedAt" IS NOT NULL;
