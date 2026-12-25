-- Karar #110 · ekip hesaplarında iki adımlı giriş
-- AlterEnum

ALTER TYPE "AccountEventType" ADD VALUE 'TWO_FACTOR_ENABLED';
ALTER TYPE "AccountEventType" ADD VALUE 'TWO_FACTOR_RESET';
ALTER TYPE "AccountEventType" ADD VALUE 'TWO_FACTOR_LOCKED';
ALTER TYPE "AccountEventType" ADD VALUE 'BACKUP_CODE_USED';
ALTER TYPE "AccountEventType" ADD VALUE 'BACKUP_CODES_RENEWED';

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "twoFactorAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "TwoFactor" (
    "userId" UUID NOT NULL,
    "secret" TEXT,
    "enabledAt" TIMESTAMP(3),
    "lastStep" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lockLiftedAt" TIMESTAMP(3),
    "setupSessionId" UUID,
    "pendingSecret" TEXT,
    "emailCodeHash" TEXT,
    "emailCodeUntil" TIMESTAMP(3),
    "emailFailures" INTEGER NOT NULL DEFAULT 0,
    "emailSentAt" TIMESTAMP(3),
    "emailSends" INTEGER NOT NULL DEFAULT 0,
    "emailWindowAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TwoFactor_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "TwoFactorBackupCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TwoFactorBackupCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TwoFactorBackupCode_codeHash_key" ON "TwoFactorBackupCode"("codeHash");

-- CreateIndex
CREATE INDEX "TwoFactorBackupCode_userId_idx" ON "TwoFactorBackupCode"("userId");

-- AddForeignKey
ALTER TABLE "TwoFactor" ADD CONSTRAINT "TwoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TwoFactorBackupCode" ADD CONSTRAINT "TwoFactorBackupCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Kurulu sayılan kaydın anahtarı vardır; sayaçlar eksiye düşmez
ALTER TABLE "TwoFactor" ADD CONSTRAINT "TwoFactor_enabled_check" CHECK ("enabledAt" IS NULL OR "secret" IS NOT NULL);
ALTER TABLE "TwoFactor" ADD CONSTRAINT "TwoFactor_counts_check" CHECK ("failures" >= 0 AND "emailFailures" >= 0 AND "emailSends" >= 0 AND "lastStep" >= 0);
