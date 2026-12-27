/**
 * Yedek komutları (karar #114, kurallar `backup.ts`):
 *   pnpm live:backup <klasör>          → klasörün içine tarihli yeni bir yedek
 *   pnpm live:restore <yedek klasörü>  → boş veritabanına ve boş fotoğraf klasörüne geri dönüş, karşılaştırmalı
 * İkisi de sahip kullanıcıyla bağlanır (`.env.owner`). Geri dönüşten sonra canlıda `pnpm live:db-user` çalıştırılır.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeErrorLog } from '../common/log-redaction.js';
import { loadEnv, loadOwnerEnv } from '../env.js';
import { BackupError, createBackup, restoreBackup, type Place } from './backup.js';
import { SiteRoleError, migrationUrl } from './site-role.js';

const BACKEND_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REPO_ROOT = path.resolve(BACKEND_ROOT, '../..');

async function main() {
  loadEnv();
  loadOwnerEnv();
  const [command, folder] = process.argv.slice(2).filter((a) => a !== '--');
  if (!folder || !path.isAbsolute(folder)) throw new BackupError('Klasörün tam yolunu yazın, ör. pnpm live:backup /yedek/sepotto');
  const place: Place = { databaseUrl: migrationUrl()!, storageDir: path.resolve(BACKEND_ROOT, process.env.STORAGE_DIR ?? '../../storage') };
  const size = (s: { tables: Record<string, { rows: number }>; photos: object }) =>
    `${Object.values(s.tables).reduce((n, t) => n + t.rows, 0)} kayıt (${Object.keys(s.tables).length} tablo), ${Object.keys(s.photos).length} fotoğraf dosyası`;

  if (command === 'al') {
    const inside = [REPO_ROOT, place.storageDir].some(
      (root) => !path.relative(root, folder).startsWith('..') && !path.isAbsolute(path.relative(root, folder)),
    );
    if (inside) throw new BackupError('Yedek proje klasörünün dışında durmalı: içinde üyelerin kişisel verisi var.');
    const { dir, summary } = await createBackup(place, folder);
    console.log(`Yedek hazır: ${dir}\n${size(summary)}`);
    if (summary.missingPhotos) console.warn(`Uyarı: kayıtlarda adı geçen ${summary.missingPhotos} fotoğraf dosyası klasörde yok (yedek sırasında silinmiş olabilir).`);
  } else if (command === 'don') {
    const summary = await restoreBackup(folder, place);
    console.log(`Geri dönüldü, yedekle bire bir aynı: ${size(summary)}. Bütün oturumlar kapatıldı.`);
    if (summary.missingPhotos) {
      console.warn(
        `Uyarı: kayıtlarda adı geçen ${summary.missingPhotos} fotoğraf dosyası bu yedekte yok, sitede görünmeyecek. Varsa daha eski bir yedekten tamamlayın.`,
      );
    }
  } else throw new BackupError('Kullanım: backup-cli.js al | don <klasör>');
}

main().catch((e: unknown) => {
  console.error(e instanceof BackupError || e instanceof SiteRoleError ? e.message : `Tamamlanamadı.\n${safeErrorLog(e)}`);
  process.exitCode = 1;
});
