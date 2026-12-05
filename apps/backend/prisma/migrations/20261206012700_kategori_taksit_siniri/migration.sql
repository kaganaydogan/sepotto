-- Karar #81 düzeltmesi: "taksit yok" işareti yerine kategoride en çok kaç taksit yapılabileceği (BDDK sınırları kategoriye göre).
-- Boş = genel sınır (12); 0 = taksit yapılamaz. Alt kategoride ya da ana kategorisinde düşük olan geçerli.
ALTER TABLE "Category" ADD COLUMN "maxInstallments" INTEGER;
ALTER TABLE "Category" ADD CONSTRAINT "Category_max_installments" CHECK ("maxInstallments" BETWEEN 0 AND 12);

UPDATE "Category" SET "maxInstallments" = 0 WHERE "noInstallments";

-- Mevcut kurulumlar: tohum verisindeki alt kategoriler (yeni kurulumda seed yazar). Yönetici adını değiştirmişse sınır elle
-- verilir (kategori ayarı). Elektronik eşya 4, tablet 6, mobilya ve elektrikli eşya 9 ay.
UPDATE "Category" SET "maxInstallments" = 4 WHERE "maxInstallments" IS NULL AND "parentId" IS NOT NULL AND "name" IN ('Kulaklık ve Ses', 'Akıllı Saat');
UPDATE "Category" SET "maxInstallments" = 6 WHERE "maxInstallments" IS NULL AND "parentId" IS NOT NULL AND "name" = 'Tablet';
UPDATE "Category" SET "maxInstallments" = 9 WHERE "maxInstallments" IS NULL AND "parentId" IS NOT NULL AND "name" IN ('Mobilya', 'Beyaz Eşya');

ALTER TABLE "Category" DROP COLUMN "noInstallments";
