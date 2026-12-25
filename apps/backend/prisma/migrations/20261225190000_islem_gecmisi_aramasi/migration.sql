-- İşlem geçmişinde metin araması (karar #117): indekssiz arama bütün kayıtları okuyordu
CREATE INDEX "AuditLog_reason_trgm_idx" ON "AuditLog" USING GIN ("reason" gin_trgm_ops);

-- Prisma şeması ifade indeksini tanımlayamaz; bu indeks yalnız burada durur
CREATE INDEX "AuditLog_metadata_trgm_idx" ON "AuditLog" USING GIN (("metadata"::text) gin_trgm_ops);
