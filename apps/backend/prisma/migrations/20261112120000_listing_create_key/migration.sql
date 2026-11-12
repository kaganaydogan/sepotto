-- Çift tıklamada ikinci ilan açılmasın (aynı sahip + aynı createKey tek kayıt)
ALTER TABLE "Listing" ADD COLUMN "createKey" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Listing_ownerId_createKey_key" ON "Listing"("ownerId", "createKey");
