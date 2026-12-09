-- CreateTable
CREATE TABLE "CartItem" (
    "userId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "priceAtAdd" DECIMAL(12,2),
    "titleAtAdd" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("userId","listingId")
);

-- CreateIndex
CREATE INDEX "CartItem_listingId_idx" ON "CartItem"("listingId");

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Adet 1–999 (karar #83; stokun üst sınırıyla aynı, #69). Prisma CHECK kısıtını yönetmez: elle eklendi, şemada yorumla yazılı.
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_quantity" CHECK ("quantity" BETWEEN 1 AND 999);
