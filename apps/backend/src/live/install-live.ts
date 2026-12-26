import { randomBytes } from 'node:crypto';
import { newPasswordSchema } from '@sepotto/shared';
import { hashPassword } from '../auth/password.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { installBaseData } from './base-data.js';
import { LIVE_KEY, readLiveStamp, type RawReader } from './live.js';

/** Kurulumu durduran, kullanıcıya olduğu gibi gösterilen hata */
export class LiveSetupError extends Error {}

export interface FirstAdmin {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
}

const MIN_LENGTH = 12;
const MIN_DISTINCT = 6;
/** Tahmin listelerinin ilk denedikleri; büyük/küçük harf ve Türkçe karakter farkı gözetilmez */
const GUESSABLE = ['test1234', '12345', 'qwerty', 'sifre', 'parola', 'password', 'admin', 'yonetici', 'sepotto'];

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

/** İlk yöneticinin şifresi uygun mu? Değilse nedeni. Kural üyelerinkinden (`newPasswordSchema`) sıkıdır: her yetki bu hesapta. */
export function adminPasswordProblem({ password, email, firstName, lastName }: FirstAdmin): string | null {
  if (password.length < MIN_LENGTH) return `Şifre en az ${MIN_LENGTH} karakter olmalı`;
  const rule = newPasswordSchema.safeParse(password);
  if (!rule.success) return rule.error.issues[0].message;
  if (new Set(password).size < MIN_DISTINCT) return 'Şifre çok az farklı karakter içeriyor';
  const p = plain(password);
  if (GUESSABLE.some((g) => p.includes(g))) return 'Şifre çok bilinen bir kalıp içeriyor';
  const own = [email.split('@')[0], ...firstName.split(' '), ...lastName.split(' ')].map(plain).filter((s) => s.length >= 3);
  if (own.some((s) => p.includes(s))) return 'Şifre adınızı ya da e-postanızı içermemeli';
  return null;
}

/** Örnek hesapların adresi: `.test` gerçek dünyada e-posta alamaz (RFC 2606), şifre yenilemeyle de ele geçirilemez */
const SAMPLE_EMAIL = '%@sepotto.test';

/**
 * Yalnız tabloları kurulmuş ve hesabı olmayan veritabanına kurulur. Tek istisna: bütün hesapları örnek olan veritabanı (tanıtım sitesinin
 * yedeğinden, `pnpm live:restore`). Dönen sayı örnek hesaplardır; kurulum hepsinin girişini kapatır.
 */
export async function assertInstallable(db: RawReader): Promise<number> {
  const [table] = await db.$queryRaw<{ ready: boolean }[]>`SELECT to_regclass('"User"') IS NOT NULL AS ready`;
  if (!table?.ready) throw new LiveSetupError('Tablolar kurulmamış. Önce "pnpm db:deploy" çalıştırın.');
  const stamp = await readLiveStamp(db);
  if (stamp) throw new LiveSetupError(`Bu veritabanı zaten canlı olarak kurulmuş (${stamp}).`);
  const [users] = await db.$queryRaw<{ count: number; real: number }[]>`
    SELECT count(*)::int AS count, (count(*) FILTER (WHERE email NOT LIKE ${SAMPLE_EMAIL}))::int AS real FROM "User"`;
  if (users.real > 0) {
    throw new LiveSetupError(`Veritabanında ${users.real} hesap var. Canlı kurulum yalnız boş veritabanına yapılır (deneme hesapları yayına çıkmasın).`);
  }
  return users.count;
}

/**
 * Canlı ilk kurulum: kategoriler, ayarlar, ilk Sistem Yöneticisi ve canlı damgası tek işlemde yazılır; hata olursa hiçbiri kalmaz.
 * Aynı anda iki kurulum sıraya girer, ikincisi damgayı görüp durur. E-posta doğrulanmış sayılmaz: şifre yenileme bağlantısı ya da
 * doğrulama ile kanıtlanır.
 */
export async function installLive(db: PrismaClient, admin: FirstAdmin, now = new Date()): Promise<void> {
  const problem = adminPasswordProblem(admin);
  if (problem) throw new LiveSetupError(problem);
  await assertInstallable(db);
  const passwordHash = await hashPassword(admin.password);
  // Kimsenin bilmediği, hiçbir yere yazılmayan bir şifrenin özeti
  const lockedHash = await hashPassword(randomBytes(32).toString('base64url'));
  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('live-setup'))`;
      if ((await assertInstallable(tx)) > 0) {
        // Ekipte yalnız ilk yönetici kalır: örnek yönetici ve moderatörler üye olur (karar #120)
        await tx.user.updateMany({ data: { passwordHash: lockedHash, role: 'MEMBER' } });
        await tx.userPermission.deleteMany();
        await tx.permissionRequest.deleteMany();
        await tx.session.deleteMany();
        await tx.passwordResetToken.deleteMany();
        await tx.emailVerificationToken.deleteMany();
        await tx.emailChangeToken.deleteMany();
      }
      await installBaseData(tx);
      const { id } = await tx.user.create({
        data: { email: admin.email, firstName: admin.firstName, lastName: admin.lastName, passwordHash, role: 'ADMIN', status: 'ACTIVE' },
        select: { id: true },
      });
      await tx.systemSetting.create({ data: { key: LIVE_KEY, value: now.toISOString(), updatedById: id } });
    },
    { timeout: 30_000 },
  );
}
