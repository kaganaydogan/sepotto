-- CreateEnum
CREATE TYPE "ShippingPayer" AS ENUM ('SELLER', 'BUYER');

-- CreateEnum
CREATE TYPE "WarrantyStatus" AS ENUM ('NONE', 'ACTIVE', 'EXPIRED');

-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "hasInvoice" BOOLEAN,
ADD COLUMN     "shippingFee" DECIMAL(8,2),
ADD COLUMN     "shippingPayer" "ShippingPayer" NOT NULL DEFAULT 'SELLER',
ADD COLUMN     "warranty" "WarrantyStatus";

-- Kargo ücreti yalnız alıcı öderken yazılır ve 1–2.000 TL arasındadır (packages/shared: SHIPPING_FEE_MIN / MAX). Uygulama
-- kuralı da aynı; bu kısıt başka bir yoldan (elle sorgu, ileride yazılacak bir uç) tutarsız kayıt girmesin diye. Taslakta
-- alıcı öder seçilip ücret boş kalabilir (onaya gönderirken istenir). Prisma CHECK kısıtını yönetmez ve silmez.
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_shipping_fee" CHECK (
  "shippingFee" IS NULL OR ("shippingPayer" = 'BUYER' AND "shippingFee" >= 1 AND "shippingFee" <= 2000)
);
