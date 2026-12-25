/**
 * Canlı ilk kurulum komutu (karar #106). Boş veritabanında bir kez çalışır:
 *   pnpm db:deploy   → tablolar
 *   pnpm live:db-user → sitenin kısıtlı veritabanı kullanıcısı
 *   pnpm live:setup  → kategoriler, ayarlar, ilk Sistem Yöneticisi, canlı damgası
 *
 * Şifre yalnız klavyeden, ekranda görünmeden alınır: komut satırı değişkeni ya da yönlendirilmiş girdi kabul edilmez (komut geçmişinde
 * ve süreç listesinde kalırdı). Hiçbir yere yazılmaz; veritabanına yalnız özeti gider.
 */
import { createInterface } from 'node:readline/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { emailSchema, personName } from '@sepotto/shared';
import { safeErrorLog } from '../common/log-redaction.js';
import { loadEnv } from '../env.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { LiveSetupError, adminPasswordProblem, assertInstallable, installLive } from './install-live.js';
import { assertLiveConfig } from './live-config.js';
import { liveEnvReason } from './live.js';
import { SiteRoleError, assertSiteRole } from './site-role.js';

const { stdin, stdout } = process;

async function ask(label: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return (await rl.question(label)).trim();
  } finally {
    rl.close();
  }
}

/** Kurala uyana kadar sorar */
async function askValid(label: string, schema: { safeParse(v: string): { success: true; data: string } | { success: false; error: { issues: { message: string }[] } } }) {
  for (;;) {
    const r = schema.safeParse(await ask(label));
    if (r.success) return r.data;
    stdout.write(`  ${r.error.issues[0].message}\n`);
  }
}

/** Yazılan görünmez; yıldız da basılmaz (uzunluğu ele vermesin) */
function askSecret(label: string): Promise<string> {
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (end: () => void) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      end();
    };
    const onData = (chunk: string | Buffer) => {
      const text = String(chunk);
      if (text.startsWith('\u001b')) return; // ok tuşları vb.
      for (const ch of text) {
        if (ch === '\r' || ch === '\n') return finish(() => resolve(value));
        if (ch === '\u0003') return finish(() => reject(new LiveSetupError('Vazgeçildi.')));
        if (ch === '\u007f' || ch === '\b') value = Array.from(value).slice(0, -1).join('');
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  loadEnv();
  if (!liveEnvReason()) {
    throw new LiveSetupError('Ayarlar yerel siteyi gösteriyor. Bu komut yalnız canlı sunucuda çalışır; geliştirme için "pnpm db:seed" kullanın.');
  }
  assertLiveConfig();
  if (!stdin.isTTY || !stdout.isTTY) throw new LiveSetupError('Şifre klavyeden girilir: komutu doğrudan bir terminalde çalıştırın.');

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const samples = await assertInstallable(db);
    await assertSiteRole(db);
    const [target] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    stdout.write(`Canlı kurulum\n  Site:       ${process.env.WEB_URL}\n  Veritabanı: ${target.name}\n${samples ? `  Örnek hesap: ${samples} (hepsinin girişi kapatılacak)\n` : ''}\nİlk Sistem Yöneticisi\n`);

    const firstName = await askValid('  Ad: ', personName('Ad'));
    const lastName = await askValid('  Soyad: ', personName('Soyad'));
    let email: string;
    for (;;) {
      email = await askValid('  E-posta: ', emailSchema);
      // Yanlış yazılan adresin sahibi şifre yenileme bağlantısıyla yönetici olabilirdi
      if ((await ask('  E-posta (yeniden): ')).toLowerCase() === email) break;
      stdout.write('  E-postalar aynı değil, baştan yazın.\n');
    }
    let password: string;
    for (;;) {
      password = await askSecret('  Şifre (yazarken görünmez): ');
      const problem = adminPasswordProblem({ email, firstName, lastName, password });
      if (problem) stdout.write(`  ${problem}\n`);
      else if ((await askSecret('  Şifre (yeniden): ')) === password) break;
      else stdout.write('  Şifreler aynı değil, baştan yazın.\n');
    }
    if ((await ask(`\n${email} yönetici olarak kurulsun mu? Onaylamak için "evet" yazın: `)).toLowerCase() !== 'evet') {
      throw new LiveSetupError('Vazgeçildi.');
    }
    await installLive(db, { email, firstName, lastName, password });
    stdout.write('Kurulum tamam. Şimdi sunucuyu açabilirsiniz.\n');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  const known = e instanceof LiveSetupError || e instanceof SiteRoleError || (e instanceof Error && e.message.startsWith('Ayarlar canlı siteyi'));
  console.error(known ? `\n${(e as Error).message}` : `\nKurulum tamamlanamadı, hiçbir şey yazılmadı.\n${safeErrorLog(e)}`);
  process.exitCode = 1;
});
