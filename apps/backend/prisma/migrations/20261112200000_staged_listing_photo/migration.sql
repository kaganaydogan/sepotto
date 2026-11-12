-- Yayındaki ilanın düzenlemesinde yüklenen, henüz kaydedilmemiş fotoğraflar (karar #49)
-- CreateTable
CREATE TABLE "StagedListingPhoto" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "thumbKey" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StagedListingPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StagedListingPhoto_listingId_idx" ON "StagedListingPhoto"("listingId");

-- AddForeignKey
ALTER TABLE "StagedListingPhoto" ADD CONSTRAINT "StagedListingPhoto_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

