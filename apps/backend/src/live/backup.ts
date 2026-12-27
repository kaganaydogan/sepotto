import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';

/**
 * Yedek ve geri dönüş (karar #114). Yedek bir klasördür:
 *   veritabani.dump   pg_dump (sıkıştırılmış)
 *   fotograflar/      STORAGE_DIR'in kopyası
 *   ozet.json         her tablonun satır sayısı ve parmak izi, her dosyanın özeti
 * Geri dönüş yalnız BOŞ veritabanına ve boş klasöre yapılır (var olanın üstüne yazmaz) ve özetle satır satır, dosya dosya karşılaştırılır.
 *
 * Yedekte üyelerin kişisel verisi vardır: korunan bir yerde durur. `TWO_FACTOR_KEY` yedeğe girmez, ayrı saklanır.
 */
export class BackupError extends Error {}

const DUMP = 'veritabani.dump';
const PHOTOS = 'fotograflar';
const SUMMARY = 'ozet.json';

interface Summary {
  createdAt: string;
  dump: string;
  tables: Record<string, { rows: number; hash: string }>;
  photos: Record<string, string>;
  /** Kayıtta adı geçen ama yedekte olmayan fotoğraf dosyaları: yedek sırasında silinen birkaç dosya olağandır (eski yedeklerde alan yoktur) */
  missingPhotos?: number;
}

export interface Place {
  databaseUrl: string;
  storageDir: string;
}

const connect = (databaseUrl: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** Klasördeki bütün dosyaların göreli yolu. Noktayla başlayanlar (.gitkeep, işaretler) fotoğraf değildir. */
async function photoNames(root: string): Promise<string[]> {
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).replaceAll('\\', '/'));
}

async function photoHashes(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const name of await photoNames(root)) result[name] = await sha256(path.join(root, name));
  return result;
}

/**
 * Site açıkken yedek alınır: listelendikten sonra silinen fotoğraf atlanır, yedek bu yüzden iptal olmaz (karar #120). Geri dönüşte eksik
 * kalan dosyayı özet karşılaştırması yakalar.
 */
export async function copyPhotos(from: string, to: string, names: string[]) {
  for (const name of names) {
    const target = path.join(to, name);
    await mkdir(path.dirname(target), { recursive: true });
    try {
      await copyFile(path.join(from, name), target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
}

/** Kayıtlarda adı geçen fotoğraf dosyaları */
async function recordedPhotos(tx: Prisma.TransactionClient): Promise<string[]> {
  const rows = await tx.$queryRaw<{ key: string }[]>`
    SELECT unnest(ARRAY["storageKey", "thumbKey"]) AS key FROM "ListingPhoto"
    UNION SELECT unnest(ARRAY["storageKey", "thumbKey"]) FROM "StagedListingPhoto"
    UNION SELECT unnest(ARRAY["storageKey", "thumbKey"]) FROM "ReviewPhoto"`;
  return rows.map((r) => r.key);
}

const missingFrom = (photos: Summary['photos'], recorded: string[]) => recorded.filter((key) => !(key in photos)).length;

/** Her tablonun satır sayısı ve satırlarının sıradan bağımsız parmak izi */
async function tableHashes(tx: Prisma.TransactionClient): Promise<Summary['tables']> {
  // Zaman damgalarının metni oturumun saat dilimine bağlıdır
  await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  const tables = await tx.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;
  const result: Summary['tables'] = {};
  for (const { name } of tables) {
    // Ad veritabanının kendi listesinden gelir
    const [r] = await tx.$queryRawUnsafe<{ rows: number; hash: string }[]>(
      `SELECT count(*)::int AS rows, md5(coalesce(string_agg(h, '' ORDER BY h), '')) AS hash FROM (SELECT md5(t::text) AS h FROM "${name}" t) x`,
    );
    result[name] = r;
  }
  return result;
}

/** PostgreSQL aracını çalıştırır. Parola ortamdan geçer: komut satırında (süreç listesinde) görünmez. */
function pgTool(tool: 'pg_dump' | 'pg_restore', databaseUrl: string, serverMajor: number, args: string[]) {
  const url = new URL(databaseUrl);
  const file = process.platform === 'win32' ? `${tool}.exe` : tool;
  const installed = path.join(process.env.ProgramFiles ?? '', 'PostgreSQL', String(serverMajor), 'bin', file);
  const command = process.env.PG_BIN
    ? path.join(process.env.PG_BIN, file)
    : process.platform === 'win32' && existsSync(installed)
      ? installed
      : tool;
  const r = spawnSync(command, args, {
    encoding: 'utf8',
    env: {
      ...process.env,
      PGHOST: url.hostname.replace(/^\[|\]$/g, ''),
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      ...(url.searchParams.get('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode')! } : {}),
    },
  });
  if (r.error) throw new BackupError(`${tool} bulunamadı: PostgreSQL ${serverMajor} araçlarının klasörünü PG_BIN ile verin.`);
  if (r.status !== 0) throw new BackupError(`${tool} tamamlanmadı: ${r.stderr.trim().split('\n').slice(0, 5).join('\n')}`);
}

const serverMajor = async (db: Prisma.TransactionClient) => {
  const [{ v }] = await db.$queryRaw<{ v: number }[]>`SELECT current_setting('server_version_num')::int AS v`;
  return Math.floor(v / 10_000);
};

/** `parent` içinde tarihli yeni bir yedek klasörü açar ve yolunu döner. Yarıda kalan yedek `.yarim` ekiyle kalmaz, silinir. */
export async function createBackup(from: Place, parent: string, now = new Date()): Promise<{ dir: string; summary: Summary }> {
  const dir = path.join(path.resolve(parent), `sepotto-${now.toISOString().replace(/[:.]/g, '-')}`);
  const partial = `${dir}.yarim`;
  if (existsSync(dir) || existsSync(partial)) throw new BackupError(`${dir} zaten var.`);
  await mkdir(partial, { recursive: true, mode: 0o700 });
  const db = connect(from.databaseUrl);
  try {
    const { summary, recorded } = await db.$transaction(
      async (tx) => {
        // Özet ile pg_dump aynı anı görür: yedek alınırken gelen sipariş ikisinde de yoktur
        const [{ id }] = await tx.$queryRaw<{ id: string }[]>`SELECT pg_export_snapshot() AS id`;
        const file = path.join(partial, DUMP);
        pgTool('pg_dump', from.databaseUrl, await serverMajor(tx), [
          '--format=custom',
          '--no-owner',
          '--no-privileges',
          `--snapshot=${id}`,
          `--file=${file}`,
        ]);
        const summary: Summary = { createdAt: now.toISOString(), dump: await sha256(file), tables: await tableHashes(tx), photos: {} };
        return { summary, recorded: await recordedPhotos(tx) };
      },
      { isolationLevel: 'RepeatableRead', timeout: 30 * 60_000 },
    );
    // Fotoğraflar veritabanından SONRA: arada eklenen fazladan kopyalanır, eksik kalan yalnız arada silinendir
    await copyPhotos(from.storageDir, path.join(partial, PHOTOS), await photoNames(from.storageDir));
    summary.photos = await photoHashes(path.join(partial, PHOTOS));
    summary.missingPhotos = missingFrom(summary.photos, recorded);
    if (recorded.length > 0 && summary.missingPhotos === recorded.length) {
      throw new BackupError(`Kayıtlardaki fotoğrafların hiçbiri ${from.storageDir} içinde yok. STORAGE_DIR'i denetleyin.`);
    }
    await writeFile(path.join(partial, SUMMARY), JSON.stringify(summary, null, 1));
    await rename(partial, dir);
    return { dir, summary };
  } catch (e) {
    await rm(partial, { recursive: true, force: true });
    throw e;
  } finally {
    await db.$disconnect();
  }
}

const differences = <T>(a: Record<string, T>, b: Record<string, T>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

/**
 * Yedeği boş veritabanına ve boş klasöre kurar, özetle karşılaştırır. Sonra eski oturumları ve bağlantıları geçersiz kılar.
 * `missingPhotos` dönen kayıtlardan yeniden sayılır: yedek alınırken zaten eksik olan dosyayı özet karşılaştırması göstermez.
 */
export async function restoreBackup(dir: string, to: Place): Promise<Summary> {
  let summary: Summary;
  try {
    summary = JSON.parse(await readFile(path.join(dir, SUMMARY), 'utf8')) as Summary;
  } catch {
    throw new BackupError(`${dir} bir yedek klasörü değil (${SUMMARY} okunamadı).`);
  }
  // Önce yedeğin kendisi sağlam mı: bozuksa hiçbir şey yazılmaz
  if ((await sha256(path.join(dir, DUMP))) !== summary.dump) throw new BackupError('Yedek bozuk: veritabanı dosyası özetiyle aynı değil.');
  const damaged = differences(summary.photos, await photoHashes(path.join(dir, PHOTOS)));
  if (damaged.length > 0) throw new BackupError(`Yedek bozuk: ${damaged.length} fotoğraf eksik ya da değişmiş.`);
  if (Object.keys(await photoHashes(to.storageDir)).length > 0)
    throw new BackupError(`${to.storageDir} boş değil. Geri dönüş yalnız boş klasöre yapılır.`);

  const db = connect(to.databaseUrl);
  try {
    const [{ count }] = await db.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM pg_tables WHERE schemaname = 'public'`;
    if (count > 0) throw new BackupError(`Veritabanında ${count} tablo var. Geri dönüş yalnız boş veritabanına yapılır.`);
    pgTool('pg_restore', to.databaseUrl, await serverMajor(db), [
      '--no-owner',
      '--no-privileges',
      '--exit-on-error',
      '--single-transaction',
      `--dbname=${decodeURIComponent(new URL(to.databaseUrl).pathname.slice(1))}`,
      path.join(dir, DUMP),
    ]);
    await copyPhotos(path.join(dir, PHOTOS), to.storageDir, Object.keys(summary.photos));

    const tables = differences(summary.tables, await db.$transaction((tx) => tableHashes(tx), { timeout: 30 * 60_000 }));
    const photos = differences(summary.photos, await photoHashes(to.storageDir));
    if (tables.length > 0 || photos.length > 0) {
      throw new BackupError(
        `Geri dönen veri yedekle aynı değil (tablo: ${tables.join(', ') || 'yok'}; fotoğraf: ${photos.length}). Bu veritabanını kullanmayın.`,
      );
    }
    // Yedekten sonra kapatılmış bir oturum ya da kullanılmış bir bağlantı geri gelmesin; eski bildirimler yeniden postalanmasın
    await db.$transaction([
      db.session.deleteMany(),
      db.passwordResetToken.deleteMany(),
      db.emailVerificationToken.deleteMany(),
      db.emailChangeToken.deleteMany(),
      db.notification.updateMany({ where: { emailPending: true }, data: { emailPending: false } }),
    ]);
    return { ...summary, missingPhotos: missingFrom(summary.photos, await recordedPhotos(db)) };
  } finally {
    await db.$disconnect();
  }
}
