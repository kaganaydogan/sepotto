-- CreateEnum
CREATE TYPE "DisputeOutcome" AS ENUM ('BUYER', 'SELLER');

-- AlterEnum
ALTER TYPE "PackageActor" ADD VALUE 'PLATFORM';

-- AlterTable
ALTER TABLE "OrderPackage" ADD COLUMN     "disputeDecisionNote" TEXT,
ADD COLUMN     "disputeNote" TEXT,
ADD COLUMN     "disputeOutcome" "DisputeOutcome",
ADD COLUMN     "disputeResolvedAt" TIMESTAMP(3),
ADD COLUMN     "disputeResolvedBy" "PackageActor",
ADD COLUMN     "disputedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OrderNote" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderNote_orderId_createdAt_idx" ON "OrderNote"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderPackage_status_shipBy_idx" ON "OrderPackage"("status", "shipBy");

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Karar #92 · Prisma CHECK kısıtını yönetmez: elle eklendi, şemada yorumla yazılı. Enum'a yeni eklenen değer aynı işlemde enum olarak
-- kullanılamaz: karşılaştırmalar metne çevrilerek yapılır.
-- İtiraz yalnız reddedilmiş iadeye; karar alanları birlikte dolar; alıcı lehine karar paketi İade edildi yapar.
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_dispute" CHECK (
  ("disputedAt" IS NULL OR "returnRejectedAt" IS NOT NULL)
  AND (
    ("disputeResolvedAt" IS NULL AND "disputeOutcome" IS NULL AND "disputeResolvedBy" IS NULL AND "disputeDecisionNote" IS NULL)
    OR ("disputedAt" IS NOT NULL AND "disputeResolvedAt" IS NOT NULL AND "disputeOutcome" IS NOT NULL
        AND "disputeResolvedBy"::text IN ('PLATFORM', 'SYSTEM'))
  )
  AND ("disputeOutcome" IS NULL OR "disputeOutcome"::text <> 'BUYER' OR "status"::text = 'RETURNED')
  AND char_length("disputeNote") <= 1000 AND char_length("disputeDecisionNote") <= 500
);

-- Açık itirazlar: yönetim süzgeci, sayaç ve kendiliğinden karar taraması
CREATE INDEX "OrderPackage_open_dispute_idx" ON "OrderPackage"("disputedAt") WHERE "disputedAt" IS NOT NULL AND "disputeResolvedAt" IS NULL;

ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_text_len" CHECK (char_length("text") BETWEEN 1 AND 1000);
