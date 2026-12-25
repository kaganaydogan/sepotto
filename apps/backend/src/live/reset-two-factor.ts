/**
 * Son çare (karar #110): tek Sistem Yöneticisi telefonunu da yedek kodlarını da kaybederse, sunucunun terminalinden:
 *   pnpm live:two-factor-reset
 *
 * Yalnız sunucuya ve veritabanı ayarlarına erişen çalıştırabilir. Şifre değişmez; kişi şifresiyle girip e-postasına gelen kodla yeniden
 * kurar. İşlem geçmişine ve hesap hareketlerine yazılır.
 */
import { createInterface } from 'node:readline/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { isStaff } from '@sepotto/shared';
import { recordEvent } from '../account/device.js';
import { forgetTwoFactor } from '../auth/two-factor/two-factor.service.js';
import { safeErrorLog } from '../common/log-redaction.js';
import { loadEnv } from '../env.js';
import { PrismaClient } from '../generated/prisma/client.js';

class Stop extends Error {}

async function main() {
  loadEnv();
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Stop('Bu komutu doğrudan bir terminalde çalıştırın.');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const [target] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    process.stdout.write(`İki adımlı girişi sıfırla\n  Site:       ${process.env.WEB_URL ?? '-'}\n  Veritabanı: ${target!.name}\n\n`);
    const email = (await rl.question('Ekip üyesinin e-postası: ')).trim().toLowerCase();
    const user = await db.user.findUnique({ where: { email }, select: { id: true, firstName: true, lastName: true, role: true, twoFactor: { select: { enabledAt: true } } } });
    if (!user || !isStaff(user.role)) throw new Stop('Bu adresle bir ekip hesabı yok.');
    if (!user.twoFactor?.enabledAt) throw new Stop('Bu hesapta iki adımlı giriş kurulu değil.');
    const name = `${user.firstName} ${user.lastName}`;
    if ((await rl.question(`${name} bütün cihazlardan çıkar ve yeniden kurar. Onaylamak için "evet" yazın: `)).trim().toLowerCase() !== 'evet') {
      throw new Stop('Vazgeçildi.');
    }
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      await forgetTwoFactor(tx, user.id);
      const { count } = await tx.session.deleteMany({ where: { userId: user.id } });
      await recordEvent(tx, user.id, 'TWO_FACTOR_RESET', null);
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'user.two-factor-reset',
          targetType: 'user',
          targetId: user.id,
          reason: 'Sunucudaki komutla sıfırlandı',
          metadata: { sessionsClosed: count, actor: { name: 'Sunucu komutu', email: '' }, target: { name, email } },
        },
      });
    });
    process.stdout.write('Sıfırlandı. Kişi şifresiyle girip yeniden kurabilir.\n');
  } finally {
    rl.close();
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Stop ? `\n${e.message}` : `\nSıfırlanamadı.\n${safeErrorLog(e)}`);
  process.exitCode = 1;
});
