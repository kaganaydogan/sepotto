-- Karar #94 · İşlem geçmişi
-- 1) Kişiye ve işlem türüne göre süzme (Yönetim › İşlem geçmişi) büyük tabloda tarama yapmasın
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog" ("actorId", "createdAt" DESC);
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog" ("action", "createdAt" DESC);

-- 2) İşlem geçmişi değişmez: kayıt düzenlenemez, silinemez. Uygulamada böyle bir yol yok; bu kural bir hata ya da açık olsa bile
--    geçmişin değiştirilmesini engeller. Yalnız bilinçli bakım (test veritabanının temizliği, deneme verisinin baştan kurulması)
--    `sepotto.audit_maintenance = 'on'` ile yapılır: test veritabanında veritabanı ayarı, betikte yalnız kendi işleminde.
CREATE FUNCTION audit_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('sepotto.audit_maintenance', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'İşlem geçmişi değiştirilemez' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "AuditLog_immutable"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
