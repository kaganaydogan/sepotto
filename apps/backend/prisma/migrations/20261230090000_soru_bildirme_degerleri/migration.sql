-- Karar #127, #128 · geri çekilen soru ve soru şikâyeti. Yeni enum değerleri aynı işlemde kullanılamaz (PostgreSQL "unsafe use of new
-- value"): kısıtlar bir sonraki migration'da.
ALTER TYPE "QuestionStatus" ADD VALUE 'WITHDRAWN';
ALTER TYPE "ReportTarget" ADD VALUE 'QUESTION';
