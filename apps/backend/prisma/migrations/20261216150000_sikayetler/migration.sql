-- Karar #89 · Şikâyetler: ilan, değerlendirme ve konuşma şikâyet edilebilir; yeni nedenler.

-- CreateEnum
CREATE TYPE "ReportTarget" AS ENUM ('LISTING', 'REVIEW', 'CONVERSATION');

-- Yeni nedenler (PostgreSQL 12+: aynı işlemde eklenebilir; bu migration onları kullanmaz)
ALTER TYPE "ReportReason" ADD VALUE 'FRAUD';
ALTER TYPE "ReportReason" ADD VALUE 'COUNTERFEIT';
ALTER TYPE "ReportReason" ADD VALUE 'OFF_PLATFORM';
ALTER TYPE "ReportReason" ADD VALUE 'HARASSMENT';
ALTER TYPE "ReportReason" ADD VALUE 'SPAM';

-- AlterTable: önceki şikâyetler (varsa) ilan şikâyetidir, şikâyet edilen ilanın sahibidir
ALTER TABLE "Report" ADD COLUMN "conversationId" UUID,
ADD COLUMN "reportedUserId" UUID,
ADD COLUMN "reviewId" UUID,
ADD COLUMN "targetType" "ReportTarget" NOT NULL DEFAULT 'LISTING';

UPDATE "Report" r SET "reportedUserId" = l."ownerId" FROM "Listing" l WHERE l."id" = r."listingId";

ALTER TABLE "Report" ALTER COLUMN "reportedUserId" SET NOT NULL,
ALTER COLUMN "targetType" DROP DEFAULT;

-- Kısıtlar
ALTER TABLE "Report" ADD CONSTRAINT "Report_target" CHECK (
  ("targetType" = 'LISTING' AND "reviewId" IS NULL AND "conversationId" IS NULL)
  OR ("targetType" = 'REVIEW' AND "reviewId" IS NOT NULL AND "conversationId" IS NULL)
  OR ("targetType" = 'CONVERSATION' AND "conversationId" IS NOT NULL AND "reviewId" IS NULL)
);
ALTER TABLE "Report" ADD CONSTRAINT "Report_resolution" CHECK (
  ("status" = 'OPEN' AND "resolvedAt" IS NULL AND "resolvedById" IS NULL AND "resolution" IS NULL)
  OR ("status" <> 'OPEN' AND "resolvedAt" IS NOT NULL)
);
ALTER TABLE "Report" ADD CONSTRAINT "Report_description" CHECK (
  "description" IS NULL OR (char_length("description") BETWEEN 1 AND 500 AND btrim("description") <> '')
);
ALTER TABLE "Report" ADD CONSTRAINT "Report_not_self" CHECK ("reporterId" <> "reportedUserId");

-- Aynı kişinin aynı hedefe tek açık şikâyeti (eski kural yalnız ilan içindi)
DROP INDEX "Report_one_open_per_reporter_idx";
CREATE UNIQUE INDEX "Report_open_listing_idx" ON "Report" ("listingId", "reporterId") WHERE "status" = 'OPEN' AND "targetType" = 'LISTING';
CREATE UNIQUE INDEX "Report_open_review_idx" ON "Report" ("reviewId", "reporterId") WHERE "status" = 'OPEN' AND "targetType" = 'REVIEW';
CREATE UNIQUE INDEX "Report_open_conversation_idx" ON "Report" ("conversationId", "reporterId") WHERE "status" = 'OPEN' AND "targetType" = 'CONVERSATION';

-- CreateIndex
CREATE INDEX "Report_listingId_status_idx" ON "Report"("listingId", "status");

-- CreateIndex
CREATE INDEX "Report_reviewId_idx" ON "Report"("reviewId");

-- CreateIndex
CREATE INDEX "Report_conversationId_idx" ON "Report"("conversationId");

-- CreateIndex
CREATE INDEX "Report_reporterId_createdAt_idx" ON "Report"("reporterId", "createdAt");

-- CreateIndex
CREATE INDEX "Report_reportedUserId_idx" ON "Report"("reportedUserId");

-- CreateIndex
CREATE INDEX "Report_resolvedById_idx" ON "Report"("resolvedById");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reportedUserId_fkey" FOREIGN KEY ("reportedUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
