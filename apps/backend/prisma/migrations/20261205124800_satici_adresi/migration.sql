-- Karar #81 · herkese açık satıcı sayfasının adresi (/satici/<sellerHandle>).
-- Varsayılan değer rastgele (gen_random_uuid): PostgreSQL mevcut her satır için ayrı hesaplar, her hesap kendi adresini alır.
ALTER TABLE "User" ADD COLUMN "sellerHandle" TEXT NOT NULL DEFAULT substr(replace((gen_random_uuid())::text, '-'::text, ''::text), 1, 12);

-- CreateIndex
CREATE UNIQUE INDEX "User_sellerHandle_key" ON "User"("sellerHandle");
