-- Karar #103 · Sıfırdan kurulumda eksik kalan bildirim sütunları.
-- `20261216153150_hesap_ayarlari` bu sütunları ekler; adı ondan SONRA gelen `20261216210000_bildirimler` tabloyu silip onlarsız yeniden
-- kurar. Geliştirme veritabanında ters sırayla uygulandıkları için görülmedi. Uygulanmış migration'ın adı değiştirilmez (var olan
-- veritabanı onu yeni sanıp tabloyu silerdi); burada yalnız eksik olan eklenir, tam olan veritabanında hiçbir şey değişmez.

ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "emailPending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "emailedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "silent" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Notification_emailPending_emailedAt_idx" ON "Notification"("emailPending", "emailedAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Notification_emailed_pending' AND conrelid = '"Notification"'::regclass) THEN
    ALTER TABLE "Notification" ADD CONSTRAINT "Notification_emailed_pending" CHECK ("emailedAt" IS NULL OR "emailPending");
  END IF;
END $$;
