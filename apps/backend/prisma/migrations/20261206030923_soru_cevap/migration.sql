-- CreateEnum
CREATE TYPE "QuestionStatus" AS ENUM ('PENDING', 'ANSWERED', 'REMOVED');

-- CreateTable
CREATE TABLE "ListingQuestion" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "askerId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "status" "QuestionStatus" NOT NULL DEFAULT 'PENDING',
    "answer" TEXT,
    "answeredAt" TIMESTAMP(3),
    "removedById" UUID,
    "removedAt" TIMESTAMP(3),
    "removeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ListingQuestion_listingId_status_answeredAt_idx" ON "ListingQuestion"("listingId", "status", "answeredAt" DESC);

-- CreateIndex
CREATE INDEX "ListingQuestion_askerId_createdAt_idx" ON "ListingQuestion"("askerId", "createdAt");

-- CreateIndex
CREATE INDEX "ListingQuestion_removedById_idx" ON "ListingQuestion"("removedById");

-- AddForeignKey
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_askerId_fkey" FOREIGN KEY ("askerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Kurallar uygulama dışından da bozulamasın (karar #82). Uzunluk üst sınırları şemadakiyle aynı; alt sınır yalnız "boş değil":
-- uygulama UTF-16 birimiyle sayar, veritabanı harfle (emoji iki birimdir), alt sınırı uygulama denetler.
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_text_length" CHECK (char_length("text") BETWEEN 1 AND 500);
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_answer_length" CHECK ("answer" IS NULL OR char_length("answer") BETWEEN 1 AND 1000);
-- Cevap ve cevap tarihi birlikte; cevaplanan soruda ikisi de dolu (kaldırılan cevaplı soru cevabını korur)
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_answer_pair" CHECK (("answer" IS NULL) = ("answeredAt" IS NULL));
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_answered" CHECK ("status" <> 'ANSWERED' OR "answer" IS NOT NULL);
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_removed" CHECK (("status" = 'REMOVED') = ("removedAt" IS NOT NULL));
