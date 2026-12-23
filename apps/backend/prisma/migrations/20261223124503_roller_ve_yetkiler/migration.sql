-- Karar #104 · roller ve kişiye özel yetkiler. Yetki anahtarları: packages/shared/src/permissions.ts

-- CreateEnum
CREATE TYPE "PermissionRequestStatus" AS ENUM ('OPEN', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "AccountEventType" ADD VALUE 'PERMISSIONS_CHANGED';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "staffRoleId" UUID;

-- CreateTable
CREATE TABLE "StaffRole" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "permissions" TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPermission" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "grantedById" UUID NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endedById" UUID,

    CONSTRAINT "UserPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermissionRequest" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "permissions" TEXT[],
    "reason" TEXT NOT NULL,
    "status" "PermissionRequestStatus" NOT NULL DEFAULT 'OPEN',
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PermissionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffRole_nameKey_key" ON "StaffRole"("nameKey");

-- CreateIndex
CREATE INDEX "UserPermission_userId_idx" ON "UserPermission"("userId");

-- CreateIndex
CREATE INDEX "PermissionRequest_userId_idx" ON "PermissionRequest"("userId");

-- CreateIndex
CREATE INDEX "PermissionRequest_status_createdAt_idx" ON "PermissionRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "User_staffRoleId_idx" ON "User"("staffRoleId");

-- Tek yerleşik rol, tek açık ek yetki (kişi + yetki), kişi başına tek açık istek
CREATE UNIQUE INDEX "StaffRole_builtIn_key" ON "StaffRole" ("builtIn") WHERE "builtIn";
CREATE UNIQUE INDEX "UserPermission_open_key" ON "UserPermission" ("userId", "permission") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX "PermissionRequest_open_key" ON "PermissionRequest" ("userId") WHERE "status" = 'OPEN';

-- Yerleşik Moderatör rolü: moderatörün bugüne kadarki yetkilerinin aynısı (kimsenin yetkisi değişmez)
INSERT INTO "StaffRole" ("id", "name", "nameKey", "description", "builtIn", "permissions", "updatedAt")
VALUES ('019b4a00-0000-7000-8000-000000000001', 'Moderatör', 'moderatör', 'İlan inceleme ve şikâyetler', true,
  ARRAY['listing.view', 'listing.review', 'listing.remove', 'report.view', 'report.decide', 'question.remove', 'review.remove'],
  CURRENT_TIMESTAMP);

-- Ekip üyesinin (MODERATOR) rolü her zaman dolu, ötekilerin her zaman boş: hesap hangi yoldan açılırsa ya da değişirse değişsin
-- (kayıt, yönetim, deneme verisi). Rol belirtilmemişse yerleşik Moderatör rolü verilir.
CREATE FUNCTION user_staff_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."role" <> 'MODERATOR' THEN
    NEW."staffRoleId" := NULL;
  ELSIF NEW."staffRoleId" IS NULL THEN
    SELECT "id" INTO STRICT NEW."staffRoleId" FROM "StaffRole" WHERE "builtIn";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "User_staff_role"
  BEFORE INSERT OR UPDATE OF "role", "staffRoleId" ON "User"
  FOR EACH ROW EXECUTE FUNCTION user_staff_role();

UPDATE "User" SET "role" = "role" WHERE "role" = 'MODERATOR';
ALTER TABLE "User" ADD CONSTRAINT "User_staffRole_check" CHECK (("role" = 'MODERATOR') = ("staffRoleId" IS NOT NULL));

-- Yerleşik rol silinemez ve sıradan role çevrilemez (tetikleyici ona dayanır)
CREATE FUNCTION staff_role_protect_built_in() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."builtIn" AND (TG_OP = 'DELETE' OR NOT NEW."builtIn") THEN
    RAISE EXCEPTION 'Yerleşik rol silinemez' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER "StaffRole_protect_built_in"
  BEFORE UPDATE OR DELETE ON "StaffRole"
  FOR EACH ROW EXECUTE FUNCTION staff_role_protect_built_in();

ALTER TABLE "UserPermission" ADD CONSTRAINT "UserPermission_dates_check"
  CHECK (("expiresAt" IS NULL OR "expiresAt" > "grantedAt") AND ("endedAt" IS NOT NULL OR "endedById" IS NULL));
ALTER TABLE "PermissionRequest" ADD CONSTRAINT "PermissionRequest_decision_check"
  CHECK (("status" = 'OPEN') = ("decidedAt" IS NULL));

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_staffRoleId_fkey" FOREIGN KEY ("staffRoleId") REFERENCES "StaffRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPermission" ADD CONSTRAINT "UserPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PermissionRequest" ADD CONSTRAINT "PermissionRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
