-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'SALE_CANCEL_WARNING';

-- AlterTable
ALTER TABLE "OrderPackage" ADD COLUMN     "lateWarnedAt" TIMESTAMP(3);

