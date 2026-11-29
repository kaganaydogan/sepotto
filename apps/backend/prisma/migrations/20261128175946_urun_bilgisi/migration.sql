-- Ürün bilgisi (karar #69): ürün durumu, marka, şehir, stok.
-- "district" (ilçe) hiç kullanılmadı, bütün satırlarda boştu (2026-11-28 doğrulandı); şehir listeden seçilir.

-- CreateEnum
CREATE TYPE "ItemCondition" AS ENUM ('NEW', 'USED');

-- AlterTable
ALTER TABLE "Listing" DROP COLUMN "district",
ADD COLUMN     "brand" TEXT,
ADD COLUMN     "brandKey" TEXT,
ADD COLUMN     "condition" "ItemCondition",
ADD COLUMN     "stock" INTEGER NOT NULL DEFAULT 1;

-- Stok sınırı veritabanında da durur: uygulamadaki bir hata ya da aynı anda gelen iki sipariş stoğu
-- eksiye düşüremez. Prisma CHECK kısıtını yönetmez ve silmez; şemadaki yorumda yazılıdır.
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_stock_range" CHECK ("stock" >= 0 AND "stock" <= 999);

-- Eski "Ürün durumu" özel alanındaki değerler yeni sütuna taşınır (Telefon, Bilgisayar): "Sıfır" → Sıfır, diğerleri
-- ("Az kullanılmış", "Kullanılmış") → İkinci el. Özel alanın kendisi Yönetim › Kategoriler'den pasife alınır (işlem kaydıyla).
UPDATE "Listing" SET "condition" = 'NEW' WHERE "attributes"->>'durum' = 'Sıfır';
UPDATE "Listing" SET "condition" = 'USED' WHERE "attributes"->>'durum' IN ('Az kullanılmış', 'Kullanılmış');

-- CreateIndex
CREATE INDEX "Listing_status_city_idx" ON "Listing"("status", "city");

-- CreateIndex
CREATE INDEX "Listing_status_brandKey_idx" ON "Listing"("status", "brandKey");
