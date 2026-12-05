-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "noInstallments" BOOLEAN NOT NULL DEFAULT false;

-- Mevcut kurulumlar: tohum verisindeki "Telefon" alt kategorisi taksitsiz başlar (yeni kurulumda seed işaretler).
-- Yönetici sonradan adını değiştirmiş olabilir; o durumda işaret elle verilir (kategori ayarı).
UPDATE "Category" SET "noInstallments" = true WHERE "name" = 'Telefon' AND "parentId" IS NOT NULL;
