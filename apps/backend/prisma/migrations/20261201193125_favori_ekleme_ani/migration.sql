-- AlterTable
ALTER TABLE "Favorite" ADD COLUMN     "priceAtAdd" DECIMAL(12,2),
ADD COLUMN     "titleAtAdd" TEXT;

-- CreateIndex
CREATE INDEX "Favorite_listingId_idx" ON "Favorite"("listingId");
