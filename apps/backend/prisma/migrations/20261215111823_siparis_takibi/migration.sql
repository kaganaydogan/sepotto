-- Siparişlerim ve Satışlarım (karar #86): paket durumunun ayrıntısı ve durum geçmişi.

-- CreateEnum
CREATE TYPE "PackageActor" AS ENUM ('BUYER', 'SELLER', 'SYSTEM');

-- AlterTable
ALTER TABLE "OrderPackage" ADD COLUMN     "cancelNote" TEXT,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledBy" "PackageActor",
ADD COLUMN     "carrier" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "returnNote" TEXT,
ADD COLUMN     "returnReason" TEXT,
ADD COLUMN     "returnRejectReason" TEXT,
ADD COLUMN     "returnRejectedAt" TIMESTAMP(3),
ADD COLUMN     "returnRequestedAt" TIMESTAMP(3),
ADD COLUMN     "returnedAt" TIMESTAMP(3),
ADD COLUMN     "shippedAt" TIMESTAMP(3),
ADD COLUMN     "trackingNo" TEXT;

-- CreateTable
CREATE TABLE "OrderPackageEvent" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "fromStatus" "PackageStatus",
    "toStatus" "PackageStatus" NOT NULL,
    "actor" "PackageActor" NOT NULL,
    "actorId" UUID,
    "reason" TEXT,
    "carrier" TEXT,
    "trackingNo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderPackageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderPackageEvent_packageId_createdAt_idx" ON "OrderPackageEvent"("packageId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderPackage_status_shippedAt_idx" ON "OrderPackage"("status", "shippedAt");

-- CreateIndex
CREATE INDEX "OrderPackage_status_returnRequestedAt_idx" ON "OrderPackage"("status", "returnRequestedAt");

-- AddForeignKey
ALTER TABLE "OrderPackageEvent" ADD CONSTRAINT "OrderPackageEvent_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "OrderPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Var olan paketlerin geçmişi: "Sipariş alındı" adımı (bu sürümden önceki paketler yalnız PLACED olabilir)
INSERT INTO "OrderPackageEvent" ("id", "packageId", "fromStatus", "toStatus", "actor", "actorId", "createdAt")
SELECT gen_random_uuid(), p."id", NULL, 'PLACED', 'BUYER', o."buyerId", p."createdAt"
FROM "OrderPackage" p JOIN "Order" o ON o."id" = p."orderId";

-- Karar #86 · Prisma CHECK kısıtını yönetmez: elle eklendi, şemada yorumla yazılı. Her durum kendi bilgisini taşır.
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_shipped" CHECK (
  "status" NOT IN ('SHIPPED', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED')
  OR ("carrier" IS NOT NULL AND "trackingNo" IS NOT NULL AND "shippedAt" IS NOT NULL)
);
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_delivered" CHECK (
  "status" NOT IN ('DELIVERED', 'RETURN_REQUESTED', 'RETURNED') OR "deliveredAt" IS NOT NULL
);
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_cancelled" CHECK (
  "status" <> 'CANCELLED' OR ("cancelledAt" IS NOT NULL AND "cancelledBy" IS NOT NULL AND "cancelReason" IS NOT NULL)
);
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_return" CHECK (
  ("status" NOT IN ('RETURN_REQUESTED', 'RETURNED') OR ("returnRequestedAt" IS NOT NULL AND "returnReason" IS NOT NULL))
  AND ("status" <> 'RETURNED' OR "returnedAt" IS NOT NULL)
);
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_text_lengths" CHECK (
  char_length("trackingNo") <= 40 AND char_length("cancelNote") <= 300 AND char_length("returnNote") <= 500
  AND char_length("returnRejectReason") <= 500
);
