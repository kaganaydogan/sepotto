-- Arama harf katlaması (karar #69): "ı" artık "i" sayılır; "BISIKLET" yazan "bisiklet" ilanını bulur.
-- Kod yeni ve değişen ilanların arama metnini katlanmış yazar (`listingSearchText`); burada mevcut kayıtlar bir kez
-- güncellenir. Arama metni zaten Türkçe küçük harfli olduğundan noktasız "ı"yı "i" yapmak yeter. Şema değişmez.
UPDATE "Listing" SET "searchText" = replace("searchText", 'ı', 'i') WHERE strpos("searchText", 'ı') > 0;
