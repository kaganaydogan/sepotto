-- Karar #127 · soran, cevaplanmamış sorusunu geri çeker: zamanı kaldırma gibi `removedAt`ta durur
ALTER TABLE "ListingQuestion" DROP CONSTRAINT "ListingQuestion_removed";
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_removed" CHECK (("status" IN ('REMOVED', 'WITHDRAWN')) = ("removedAt" IS NOT NULL));
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_withdrawn" CHECK ("status" <> 'WITHDRAWN' OR "answer" IS NULL);

-- Karar #128 · yayımlanmış soru şikâyet edilir
ALTER TABLE "Report" ADD COLUMN "questionId" UUID;

-- CreateIndex
CREATE INDEX "Report_questionId_idx" ON "Report"("questionId");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ListingQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Report" DROP CONSTRAINT "Report_target";
ALTER TABLE "Report" ADD CONSTRAINT "Report_target" CHECK (
  ("targetType" = 'LISTING' AND "reviewId" IS NULL AND "conversationId" IS NULL AND "questionId" IS NULL)
  OR ("targetType" = 'REVIEW' AND "reviewId" IS NOT NULL AND "conversationId" IS NULL AND "questionId" IS NULL)
  OR ("targetType" = 'CONVERSATION' AND "conversationId" IS NOT NULL AND "reviewId" IS NULL AND "questionId" IS NULL)
  OR ("targetType" = 'QUESTION' AND "questionId" IS NOT NULL AND "reviewId" IS NULL AND "conversationId" IS NULL)
);

-- Aynı kişinin aynı soruya tek açık şikâyeti
CREATE UNIQUE INDEX "Report_open_question_idx" ON "Report" ("questionId", "reporterId") WHERE "status" = 'OPEN' AND "targetType" = 'QUESTION';
