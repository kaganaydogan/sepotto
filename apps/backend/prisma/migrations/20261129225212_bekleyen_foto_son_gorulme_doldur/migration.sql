-- Bekleyen fotoğrafların son görülmesi (karar #73): sütun eklenince var olan satırlara eklendiği an yazılmıştı; bırakılmış eski
-- oturumlar yeni görülmüş sayılıp 24 saat daha kalırdı. Var olan satırların son görülmesi yüklendikleri an olur (ileri alınmaz).
UPDATE "StagedListingPhoto" SET "lastSeenAt" = "createdAt" WHERE "createdAt" < "lastSeenAt";
