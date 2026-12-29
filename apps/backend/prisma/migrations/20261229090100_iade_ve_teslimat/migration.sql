-- Karar #124 · ürün bazında iade, #125 · ulaşmayan paket, #92 · Sepotto kararı: her biri kendi tablosunda.

-- CreateEnum
CREATE TYPE "ReturnState" AS ENUM ('REQUESTED', 'APPROVED', 'SHIPPED', 'REFUNDED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "DisputeKind" AS ENUM ('RETURN_REJECTED', 'RETURN_PROBLEM', 'NOT_DELIVERED');

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "returnedQuantity" INTEGER NOT NULL DEFAULT 0;

-- Geçmişin adımı hangi işlemdi: var olan satırlar durum değişikliğinden doldurulur
ALTER TABLE "OrderPackageEvent" ADD COLUMN "action" TEXT;
UPDATE "OrderPackageEvent" SET "action" = CASE
  WHEN "fromStatus" IS NULL THEN 'PLACE'
  WHEN "toStatus" = 'PREPARING' THEN 'PREPARE'
  WHEN "toStatus" = 'SHIPPED' THEN 'SHIP'
  WHEN "toStatus" = 'CANCELLED' THEN 'CANCEL'
  WHEN "toStatus" = 'DELIVERED' AND "fromStatus" = 'RETURN_REQUESTED' THEN 'REJECT_RETURN'
  WHEN "toStatus" = 'DELIVERED' THEN 'DELIVER'
  WHEN "toStatus" = 'RETURN_REQUESTED' THEN 'REQUEST_RETURN'
  WHEN "toStatus" = 'RETURNED' THEN 'REFUND_RETURN'
  ELSE 'PLACE' END;
ALTER TABLE "OrderPackageEvent" ALTER COLUMN "action" SET NOT NULL;

-- CreateTable
CREATE TABLE "OrderReturn" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "status" "ReturnState" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rejectedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "approvedAt" TIMESTAMP(3),
    "carrier" TEXT,
    "address" JSONB,
    "trackingNo" TEXT,
    "shippedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "restocked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "OrderReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderReturnItem" (
    "returnId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "OrderReturnItem_pkey" PRIMARY KEY ("returnId","itemId")
);

-- CreateTable
CREATE TABLE "DeliveryIssue" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "DeliveryIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "returnId" UUID,
    "issueId" UUID,
    "kind" "DisputeKind" NOT NULL,
    "openedBy" "PackageActor" NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "note" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "outcome" "DisputeOutcome",
    "resolvedBy" "PackageActor",
    "decisionNote" TEXT,

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderReturn_packageId_requestedAt_idx" ON "OrderReturn"("packageId", "requestedAt");

-- CreateIndex
CREATE INDEX "OrderReturn_status_requestedAt_idx" ON "OrderReturn"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "OrderReturnItem_itemId_idx" ON "OrderReturnItem"("itemId");

-- CreateIndex
CREATE INDEX "DeliveryIssue_packageId_openedAt_idx" ON "DeliveryIssue"("packageId", "openedAt");

-- CreateIndex
CREATE INDEX "Dispute_packageId_openedAt_idx" ON "Dispute"("packageId", "openedAt");

-- CreateIndex
CREATE INDEX "Dispute_returnId_idx" ON "Dispute"("returnId");

-- CreateIndex
CREATE INDEX "Dispute_issueId_idx" ON "Dispute"("issueId");

-- AddForeignKey
ALTER TABLE "OrderReturn" ADD CONSTRAINT "OrderReturn_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "OrderPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReturnItem" ADD CONSTRAINT "OrderReturnItem_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "OrderReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReturnItem" ADD CONSTRAINT "OrderReturnItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryIssue" ADD CONSTRAINT "DeliveryIssue_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "OrderPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "OrderPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "OrderReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "DeliveryIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Var olan iadeler: paket bütünüyle istenmişti, bütün ürünler taşınır
INSERT INTO "OrderReturn" ("id", "packageId", "status", "reason", "note", "requestedAt", "rejectedAt", "rejectReason", "closedAt")
SELECT gen_random_uuid(), p."id",
  (CASE WHEN p."status" = 'RETURNED' THEN 'REFUNDED' WHEN p."status" = 'RETURN_REQUESTED' THEN 'REQUESTED' ELSE 'REJECTED' END)::"ReturnState",
  COALESCE(p."returnReason", 'DEFECTIVE'), p."returnNote", p."returnRequestedAt", p."returnRejectedAt", p."returnRejectReason", p."returnedAt"
FROM "OrderPackage" p WHERE p."returnRequestedAt" IS NOT NULL;

INSERT INTO "OrderReturnItem" ("returnId", "itemId", "quantity")
SELECT r."id", i."id", i."quantity" FROM "OrderReturn" r JOIN "OrderItem" i ON i."packageId" = r."packageId";

UPDATE "OrderItem" i SET "returnedQuantity" = i."quantity" FROM "OrderPackage" p WHERE p."id" = i."packageId" AND p."status" = 'RETURNED';

INSERT INTO "Dispute" ("id", "packageId", "returnId", "kind", "openedBy", "openedAt", "note", "resolvedAt", "outcome", "resolvedBy", "decisionNote")
SELECT gen_random_uuid(), p."id", r."id", 'RETURN_REJECTED', 'BUYER', p."disputedAt", p."disputeNote", p."disputeResolvedAt", p."disputeOutcome",
  p."disputeResolvedBy", p."disputeDecisionNote"
FROM "OrderPackage" p JOIN "OrderReturn" r ON r."packageId" = p."id" WHERE p."disputedAt" IS NOT NULL;

-- Taşınan sütunlar ve onlara bağlı kısıtlar kalkar
ALTER TABLE "OrderPackage" DROP CONSTRAINT "OrderPackage_dispute", DROP CONSTRAINT "OrderPackage_return", DROP CONSTRAINT "OrderPackage_text_lengths",
  DROP CONSTRAINT "OrderPackage_shipped", DROP CONSTRAINT "OrderPackage_delivered";
DROP INDEX "OrderPackage_open_dispute_idx";
-- DropIndex
DROP INDEX "OrderPackage_status_returnRequestedAt_idx";

-- AlterTable
ALTER TABLE "OrderPackage" DROP COLUMN "disputeDecisionNote",
DROP COLUMN "disputeNote",
DROP COLUMN "disputeOutcome",
DROP COLUMN "disputeResolvedAt",
DROP COLUMN "disputeResolvedBy",
DROP COLUMN "disputedAt",
DROP COLUMN "returnNote",
DROP COLUMN "returnReason",
DROP COLUMN "returnRejectReason",
DROP COLUMN "returnRejectedAt",
DROP COLUMN "returnRequestedAt",
DROP COLUMN "returnedAt";

-- Prisma CHECK ve kısmi indeks yönetmez: elle eklendi, şemada yorumla yazılı. Her durum kendi bilgisini taşır.
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_shipped" CHECK (
  "status" IN ('PLACED', 'PREPARING', 'CANCELLED') OR ("carrier" IS NOT NULL AND "trackingNo" IS NOT NULL AND "shippedAt" IS NOT NULL)
);
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_delivered" CHECK (
  "status" NOT IN ('DELIVERED', 'RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'RETURNED') OR "deliveredAt" IS NOT NULL
);
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_text_lengths" CHECK (char_length("trackingNo") <= 40 AND char_length("cancelNote") <= 300);

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_returned" CHECK ("returnedQuantity" BETWEEN 0 AND "quantity");

ALTER TABLE "OrderReturn" ADD CONSTRAINT "OrderReturn_state" CHECK (
  ("status" <> 'REJECTED' OR "rejectedAt" IS NOT NULL)
  AND ("status" NOT IN ('APPROVED', 'SHIPPED') OR ("approvedAt" IS NOT NULL AND "carrier" IS NOT NULL AND "address" IS NOT NULL))
  AND ("status" <> 'SHIPPED' OR ("trackingNo" IS NOT NULL AND "shippedAt" IS NOT NULL))
  AND ("status" NOT IN ('REFUNDED', 'WITHDRAWN') OR "closedAt" IS NOT NULL)
);
ALTER TABLE "OrderReturn" ADD CONSTRAINT "OrderReturn_text_lengths" CHECK (
  char_length("note") <= 500 AND char_length("rejectReason") <= 500 AND char_length("trackingNo") <= 40
);
ALTER TABLE "OrderReturnItem" ADD CONSTRAINT "OrderReturnItem_quantity" CHECK ("quantity" > 0);
ALTER TABLE "DeliveryIssue" ADD CONSTRAINT "DeliveryIssue_note_len" CHECK (char_length("note") <= 500);

ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_subject" CHECK (
  ("kind" = 'NOT_DELIVERED' AND "issueId" IS NOT NULL AND "returnId" IS NULL)
  OR ("kind" <> 'NOT_DELIVERED' AND "returnId" IS NOT NULL AND "issueId" IS NULL)
);
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_decision" CHECK (
  ("resolvedAt" IS NULL AND "outcome" IS NULL AND "resolvedBy" IS NULL AND "decisionNote" IS NULL)
  OR ("resolvedAt" IS NOT NULL AND "outcome" IS NOT NULL AND "resolvedBy" IS NOT NULL)
);
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_text_lengths" CHECK (char_length("note") <= 1000 AND char_length("decisionNote") <= 500);

-- Aynı anda tek iade, tek açık bildirim, tek açık anlaşmazlık; aynı iade aynı konuda iki kez incelenmez
CREATE UNIQUE INDEX "OrderReturn_one_active" ON "OrderReturn"("packageId") WHERE "status" IN ('REQUESTED', 'APPROVED', 'SHIPPED');
CREATE UNIQUE INDEX "DeliveryIssue_one_open" ON "DeliveryIssue"("packageId") WHERE "resolvedAt" IS NULL;
CREATE UNIQUE INDEX "Dispute_one_open" ON "Dispute"("packageId") WHERE "resolvedAt" IS NULL;
CREATE UNIQUE INDEX "Dispute_once_per_return" ON "Dispute"("returnId", "kind") WHERE "returnId" IS NOT NULL;
-- Açık anlaşmazlıklar: yönetim süzgeci, sayaç ve kendiliğinden karar taraması
CREATE INDEX "Dispute_open_idx" ON "Dispute"("openedAt") WHERE "resolvedAt" IS NULL;
