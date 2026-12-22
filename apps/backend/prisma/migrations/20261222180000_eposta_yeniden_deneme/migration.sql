-- Karar #96 · Bildirim e-postası gönderilemezse yeniden denenir: kaç kez denendiği
ALTER TABLE "Notification" ADD COLUMN "emailAttempts" SMALLINT NOT NULL DEFAULT 0;

-- Karar #96 · İşlem geçmişinin değişmezliği: hesap silme artık tam bakım izni açmaz. 'anonymize' izniyle yalnız `metadata` değişebilir
-- (kişinin adı ve e-postası); kayıt silinemez; işlem, yapan, hedef, gerekçe ve zaman değiştirilemez.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mode text := current_setting('sepotto.audit_maintenance', true);
BEGIN
  IF mode = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF mode = 'anonymize' AND TG_OP = 'UPDATE' AND to_jsonb(NEW) - 'metadata' = to_jsonb(OLD) - 'metadata' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'İşlem geçmişi değiştirilemez' USING ERRCODE = '42501';
END;
$$;
