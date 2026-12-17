-- CreateEnum
CREATE TYPE "AccountEventType" AS ENUM ('LOGIN', 'NEW_DEVICE_LOGIN', 'PASSWORD_CHANGED', 'PASSWORD_RESET', 'EMAIL_CHANGED', 'NAME_CHANGED', 'SESSION_CLOSED', 'OTHER_SESSIONS_CLOSED', 'ACCOUNT_FROZEN', 'ACCOUNT_REOPENED', 'DELETION_REQUESTED', 'DATA_EXPORTED');

-- CreateEnum
CREATE TYPE "NotificationTopic" AS ENUM ('ORDERS', 'SALES', 'MESSAGES', 'QUESTIONS', 'LISTINGS', 'REVIEWS', 'PRICE_DROPS', 'REPORTS');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserStatus" ADD VALUE 'FROZEN';
ALTER TYPE "UserStatus" ADD VALUE 'DELETED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "emailPending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailedAt" TIMESTAMP(3),
ADD COLUMN     "silent" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" DROP COLUMN "notifyListing",
DROP COLUMN "notifyMessages",
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "frozenAt" TIMESTAMP(3),
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AccountEvent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "AccountEventType" NOT NULL,
    "device" TEXT,
    "count" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnownDevice" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "deviceHash" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnownDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailChangeToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "newEmail" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sessionId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailChangeToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationSetting" (
    "userId" UUID NOT NULL,
    "topic" "NotificationTopic" NOT NULL,
    "inApp" BOOLEAN NOT NULL,
    "email" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationSetting_pkey" PRIMARY KEY ("userId","topic")
);

-- CreateIndex
CREATE INDEX "AccountEvent_userId_createdAt_idx" ON "AccountEvent"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AccountEvent_createdAt_idx" ON "AccountEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KnownDevice_userId_deviceHash_key" ON "KnownDevice"("userId", "deviceHash");

-- CreateIndex
CREATE UNIQUE INDEX "EmailChangeToken_tokenHash_key" ON "EmailChangeToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmailChangeToken_userId_idx" ON "EmailChangeToken"("userId");

-- CreateIndex
CREATE INDEX "Notification_emailPending_emailedAt_idx" ON "Notification"("emailPending", "emailedAt");

-- AddForeignKey
ALTER TABLE "AccountEvent" ADD CONSTRAINT "AccountEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnownDevice" ADD CONSTRAINT "KnownDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailChangeToken" ADD CONSTRAINT "EmailChangeToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationSetting" ADD CONSTRAINT "NotificationSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Karar #91 · elle eklenenler (schema.prisma yorumlarında da yazılı)
-- Donduruldu / silindi durumu zamanıyla birlikte
ALTER TABLE "User" ADD CONSTRAINT "User_frozen_at" CHECK ("status"::text <> 'FROZEN' OR "frozenAt" IS NOT NULL);
ALTER TABLE "User" ADD CONSTRAINT "User_deleted_at" CHECK ("status"::text <> 'DELETED' OR "deletedAt" IS NOT NULL);
-- Hesap başına en çok bir açık silme talebi
CREATE UNIQUE INDEX "AccountRequest_one_open_delete" ON "AccountRequest"("userId") WHERE "status" = 'OPEN' AND "type" = 'DELETE';
ALTER TABLE "AccountEvent" ADD CONSTRAINT "AccountEvent_device_len" CHECK ("device" IS NULL OR char_length("device") <= 60);
ALTER TABLE "AccountEvent" ADD CONSTRAINT "AccountEvent_count_nonneg" CHECK ("count" IS NULL OR "count" >= 0);
ALTER TABLE "EmailChangeToken" ADD CONSTRAINT "EmailChangeToken_email_len" CHECK (char_length("newEmail") BETWEEN 3 AND 254);
-- E-postası gitmiş satır gidecek olarak işaretlenmiş olmalı
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_emailed_pending" CHECK ("emailedAt" IS NULL OR "emailPending");
