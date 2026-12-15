-- Karar #86 · iade durumları. Yeni enum değerleri aynı işlemde kullanılamaz (PostgreSQL "unsafe use of new value"):
-- CHECK'ler ve geçmiş tablosu bir sonraki migration'da.
ALTER TYPE "PackageStatus" ADD VALUE 'RETURN_REQUESTED';
ALTER TYPE "PackageStatus" ADD VALUE 'RETURNED';
