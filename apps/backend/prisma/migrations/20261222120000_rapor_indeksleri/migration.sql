-- Karar #94 · Yönetim › Raporlar ve listelerdeki tarih süzgeçleri. Tarih aralığı sorguları büyük tabloda tarama yapmasın.
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");
CREATE INDEX "Order_createdAt_idx" ON "Order"("createdAt");
CREATE INDEX "Report_createdAt_idx" ON "Report"("createdAt");
CREATE INDEX "ListingStatusHistory_toStatus_createdAt_idx" ON "ListingStatusHistory"("toStatus", "createdAt");
CREATE INDEX "ListingStatusHistory_fromStatus_createdAt_idx" ON "ListingStatusHistory"("fromStatus", "createdAt");
