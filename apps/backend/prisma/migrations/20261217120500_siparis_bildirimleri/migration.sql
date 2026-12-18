-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'ORDER_CANCELLED_BY_SEPOTTO';
ALTER TYPE "NotificationType" ADD VALUE 'SALE_CANCELLED_BY_SEPOTTO';
ALTER TYPE "NotificationType" ADD VALUE 'ORDER_MARKED_DELIVERED';
ALTER TYPE "NotificationType" ADD VALUE 'DISPUTE_OPENED';
ALTER TYPE "NotificationType" ADD VALUE 'DISPUTE_DECIDED';
ALTER TYPE "NotificationType" ADD VALUE 'SALE_DISPUTE_DECIDED';

