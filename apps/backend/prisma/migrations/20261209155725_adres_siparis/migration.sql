-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('PLACED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Address" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "neighborhood" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Address_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "buyerId" UUID NOT NULL,
    "itemsTotal" DECIMAL(12,2) NOT NULL,
    "shippingTotal" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "installments" INTEGER NOT NULL,
    "installmentTotal" DECIMAL(12,2) NOT NULL,
    "cardBrand" TEXT,
    "cardBank" TEXT,
    "cardLast4" TEXT NOT NULL,
    "shippingAddress" JSONB NOT NULL,
    "billingAddress" JSONB NOT NULL,
    "invoice" JSONB,
    "legalVersion" TEXT NOT NULL,
    "preInfoAcceptedAt" TIMESTAMP(3) NOT NULL,
    "contractAcceptedAt" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderPackage" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "sellerId" UUID NOT NULL,
    "status" "PackageStatus" NOT NULL DEFAULT 'PLACED',
    "itemsTotal" DECIMAL(12,2) NOT NULL,
    "shippingFee" DECIMAL(12,2) NOT NULL,
    "shipBy" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "listingNo" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "condition" "ItemCondition",
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "shippingFee" DECIMAL(8,2) NOT NULL,
    "coverPhotoId" UUID,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Address_userId_createdAt_idx" ON "Address"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Order_number_key" ON "Order"("number");

-- CreateIndex
CREATE INDEX "Order_buyerId_createdAt_idx" ON "Order"("buyerId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Order_buyerId_idempotencyKey_key" ON "Order"("buyerId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "OrderPackage_orderId_idx" ON "OrderPackage"("orderId");

-- CreateIndex
CREATE INDEX "OrderPackage_sellerId_createdAt_idx" ON "OrderPackage"("sellerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "OrderItem_packageId_idx" ON "OrderItem"("packageId");

-- CreateIndex
CREATE INDEX "OrderItem_listingId_idx" ON "OrderItem"("listingId");

-- AddForeignKey
ALTER TABLE "Address" ADD CONSTRAINT "Address_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "OrderPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Karar #84 · Prisma CHECK kısıtını ve kısmi indeksi yönetmez: elle eklendi, şemada yorumla yazılı.
-- Kişi başına en çok bir varsayılan adres
CREATE UNIQUE INDEX "Address_one_default" ON "Address"("userId") WHERE "isDefault";
ALTER TABLE "Address" ADD CONSTRAINT "Address_lengths" CHECK (
  char_length("title") BETWEEN 1 AND 30 AND char_length("fullName") BETWEEN 3 AND 80 AND char_length("city") BETWEEN 2 AND 40
  AND char_length("district") BETWEEN 2 AND 40 AND char_length("neighborhood") BETWEEN 2 AND 80 AND char_length("line") BETWEEN 5 AND 250
);
ALTER TABLE "Address" ADD CONSTRAINT "Address_phone" CHECK ("phone" ~ '^05[0-9]{9}$');

-- Sipariş tutarları: eksi olamaz; toplam = ürünler + kargo; taksit 1–12; taksitli toplam peşinden az olamaz
ALTER TABLE "Order" ADD CONSTRAINT "Order_totals" CHECK (
  "itemsTotal" > 0 AND "shippingTotal" >= 0 AND "total" = "itemsTotal" + "shippingTotal" AND "installmentTotal" >= "total"
);
ALTER TABLE "Order" ADD CONSTRAINT "Order_installments" CHECK ("installments" BETWEEN 1 AND 12);
ALTER TABLE "Order" ADD CONSTRAINT "Order_card_last4" CHECK ("cardLast4" ~ '^[0-9]{4}$');
ALTER TABLE "OrderPackage" ADD CONSTRAINT "OrderPackage_totals" CHECK ("itemsTotal" > 0 AND "shippingFee" >= 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity" CHECK ("quantity" BETWEEN 1 AND 999);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_amounts" CHECK ("unitPrice" > 0 AND "shippingFee" >= 0);
