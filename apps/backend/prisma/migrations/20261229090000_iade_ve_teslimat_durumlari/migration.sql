-- Karar #124, #125 · iadenin adımları ve ulaşmayan paket. Yeni enum değerleri aynı işlemde kullanılamaz (PostgreSQL "unsafe use of new value"):
-- tablolar, taşıma ve CHECK'ler bir sonraki migration'da.
ALTER TYPE "NotificationType" ADD VALUE 'RETURN_WITHDRAWN';
ALTER TYPE "NotificationType" ADD VALUE 'RETURN_LAPSED';
ALTER TYPE "NotificationType" ADD VALUE 'RETURN_SENT_BACK';
ALTER TYPE "NotificationType" ADD VALUE 'RETURN_PROBLEM';
ALTER TYPE "NotificationType" ADD VALUE 'RETURN_REFUNDED';
ALTER TYPE "NotificationType" ADD VALUE 'SALE_RETURN_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE 'SALE_RETURN_REFUNDED';
ALTER TYPE "NotificationType" ADD VALUE 'PACKAGE_MISSING';
ALTER TYPE "NotificationType" ADD VALUE 'PACKAGE_RESENT';
ALTER TYPE "NotificationType" ADD VALUE 'PACKAGE_ARRIVED';
ALTER TYPE "NotificationType" ADD VALUE 'PACKAGE_REFUNDED';
ALTER TYPE "NotificationType" ADD VALUE 'PACKAGE_ESCALATED';
ALTER TYPE "PackageStatus" ADD VALUE 'NOT_DELIVERED';
ALTER TYPE "PackageStatus" ADD VALUE 'RETURN_APPROVED';
ALTER TYPE "PackageStatus" ADD VALUE 'RETURN_SHIPPED';
