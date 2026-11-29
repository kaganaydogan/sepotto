-- DropIndex
DROP INDEX "StagedListingPhoto_listingId_idx";

-- AlterTable
ALTER TABLE "StagedListingPhoto" ADD COLUMN     "editSession" UUID;

-- CreateIndex
CREATE INDEX "StagedListingPhoto_listingId_editSession_idx" ON "StagedListingPhoto"("listingId", "editSession");
