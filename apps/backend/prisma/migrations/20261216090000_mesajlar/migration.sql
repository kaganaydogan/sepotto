-- Karar #88 · Mesajlar

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "buyerClearedAt" TIMESTAMP(3),
ADD COLUMN     "sellerClearedAt" TIMESTAMP(3);

-- Alıcı ile satıcı aynı kişi olamaz (kendi ilanına konuşma açılmaz)
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_parties" CHECK ("buyerId" <> "sellerId");

-- Mesaj boş olamaz, en çok 1000 karakter (MESSAGE_MAX)
ALTER TABLE "Message" ADD CONSTRAINT "Message_body" CHECK (char_length("body") BETWEEN 1 AND 1000 AND btrim("body") <> '');

-- Kişi kendini engelleyemez
ALTER TABLE "Block" ADD CONSTRAINT "Block_not_self" CHECK ("blockerId" <> "blockedId");

-- Okunmamış mesaj sayısı (üst menü rozeti ve liste) yalnız okunmamışlara bakar
CREATE INDEX "Message_unread_idx" ON "Message"("conversationId", "senderId") WHERE "readAt" IS NULL;
