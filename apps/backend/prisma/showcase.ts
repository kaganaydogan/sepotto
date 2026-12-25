/**
 * Tanıtım sitesinin komutları (karar #112; hedef ve kurallar `showcase-target.ts`):
 *   pnpm db:showcase        → tanıtım veritabanını SİLİP bugüne göre baştan kurar, sonra tarar
 *   pnpm db:showcase:check  → örnek veriden başka e-posta, telefon ya da konum bilgisi var mı, tarar
 *   pnpm dev:showcase       → tarar, temizse siteyi bu veritabanıyla açar (`pnpm dev` kapalıyken)
 *
 * Silinen yalnız `sepotto_tanitim` veritabanı ve `storage-tanitim/` klasörüdür; ikisi de bu komutun koyduğu işareti taşımıyorsa
 * (aynı adla başkası açtıysa) silinmez, komut durur.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { assertNotLive } from './not-live.js';
import { SHOWCASE_DATABASE, masked, personalDataIn, planShowcase, showcaseEnv } from './showcase-target.js';

const BACKEND_ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Veritabanının açıklaması ve klasördeki dosya: "bunu tanıtım komutu kurdu" */
const DATABASE_MARK = 'Sepotto tanıtım sitesi (pnpm db:showcase siler ve yeniden kurar)';
const STORAGE_MARK = '.sepotto-tanitim';

try {
  process.loadEnvFile(path.join(BACKEND_ROOT, '.env'));
} catch {
  // ortam değişkenleri kullanılır
}

const target = planShowcase({ databaseUrl: process.env.DATABASE_URL, storageDir: process.env.STORAGE_DIR, backendRoot: BACKEND_ROOT });
const env = { ...process.env, ...showcaseEnv(target) };

async function withClient<T>(url: string, work: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}

/** null: veritabanı yok; değilse açıklaması */
async function databaseMark(server: PrismaClient): Promise<string | null> {
  const [row] = await server.$queryRaw<{ mark: string | null }[]>`
    SELECT shobj_description(oid, 'pg_database') AS mark FROM pg_database WHERE datname = ${SHOWCASE_DATABASE}`;
  return row ? (row.mark ?? '') : null;
}

function run(args: string, extra: Record<string, string> = {}, cwd = BACKEND_ROOT) {
  const r = spawnSync(`pnpm ${args}`, { cwd, env: { ...env, ...extra }, stdio: 'inherit', shell: true });
  if (r.status !== 0) throw new Error(`Tanıtım sitesi kurulamadı: "pnpm ${args}" tamamlanmadı.`);
}

async function recreate() {
  await withClient(target.adminUrl, async (server) => {
    await assertNotLive(server, 'db:showcase');
    const mark = await databaseMark(server);
    if (mark !== null && mark !== DATABASE_MARK) {
      throw new Error(`Durduruldu: "${SHOWCASE_DATABASE}" veritabanını bu komut kurmamış, silinmedi. Hiçbir şey değişmedi.`);
    }
    if (existsSync(target.storageDir) && !existsSync(path.join(target.storageDir, STORAGE_MARK))) {
      throw new Error(`Durduruldu: ${target.storageDir} klasörünü bu komut kurmamış, silinmedi. Hiçbir şey değişmedi.`);
    }
    // Ad ve açıklama bu dosyalardaki sabitlerdir; bu komutlar parametre almaz
    if (mark !== null) {
      try {
        await server.$executeRawUnsafe(`DROP DATABASE "${SHOWCASE_DATABASE}"`);
      } catch (e) {
        if (/55006|being accessed/.test(String(e))) throw new Error('Durduruldu: tanıtım sitesi şu an açık. Kapatıp yeniden deneyin.');
        throw e;
      }
    }
    await server.$executeRawUnsafe(`CREATE DATABASE "${SHOWCASE_DATABASE}"`);
    await server.$executeRawUnsafe(`COMMENT ON DATABASE "${SHOWCASE_DATABASE}" IS '${DATABASE_MARK}'`);
  });
  rmSync(target.storageDir, { recursive: true, force: true });
  mkdirSync(target.storageDir, { recursive: true });
  writeFileSync(path.join(target.storageDir, STORAGE_MARK), 'Tanıtım sitesinin fotoğrafları. pnpm db:showcase siler ve yeniden kurar.\n');

  run('exec prisma migrate deploy');
  run('exec prisma db seed', { SEED_EXPECT_DATABASE: SHOWCASE_DATABASE });
  // Seed hesapları "bugün" açar; örnek siparişler ve geçmiş ise 200 gün öncesine uzanır: ana hesaplar onlardan eski olmalı
  await withClient(
    target.databaseUrl,
    (db) =>
      db.$executeRaw`UPDATE "User" SET "createdAt" = now() - interval '260 days', "emailVerifiedAt" = now() - interval '260 days' WHERE status = 'ACTIVE'`,
  );
  run('exec tsx prisma/demo-listings.ts');
  run('exec tsx prisma/demo-history.ts');
}

/** Bütün metin sütunları ve fotoğraflar; bulunanlar "tablo.sütun: ilk iki karakter" olarak */
async function findPersonalData(): Promise<string[]> {
  const found = await withClient(target.databaseUrl, async (db) => {
    const columns = await db.$queryRaw<{ table: string; column: string }[]>`
      SELECT c.table_name AS "table", c.column_name AS "column"
      FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name <> '_prisma_migrations'
        AND c.data_type IN ('text', 'character varying', 'json', 'jsonb', 'ARRAY')`;
    const result = new Set<string>();
    for (const { table, column } of columns) {
      const rows = await db.$queryRawUnsafe<{ value: string }[]>(
        `SELECT DISTINCT "${column}"::text AS value FROM "${table}" WHERE "${column}"::text ~ '@|[0-9]{2}'`,
      );
      for (const r of rows) for (const hit of personalDataIn(r.value)) result.add(`${table}.${column}: ${masked(hit)}`);
    }
    return [...result];
  });
  const files = readdirSync(target.storageDir, { recursive: true, withFileTypes: true }).filter(
    (f) => f.isFile() && f.name !== STORAGE_MARK,
  );
  if (files.length === 0) throw new Error('Tarama yapılamadı: tanıtım fotoğrafları yok. Önce pnpm db:showcase çalıştırın.');
  for (const f of files) {
    const { exif, xmp, iptc } = await sharp(path.join(f.parentPath, f.name)).metadata();
    if (exif || xmp || iptc) found.push(`fotoğraf ${f.name}: çekim bilgisi taşıyor`);
  }
  return found;
}

async function check() {
  const mark = await withClient(target.adminUrl, databaseMark);
  if (mark !== DATABASE_MARK) throw new Error('Tanıtım sitesi kurulu değil. Önce pnpm db:showcase çalıştırın.');
  const found = await findPersonalData();
  if (found.length > 0) {
    const list = found.slice(0, 20).map((f) => `  ${f}`);
    throw new Error(
      `Tanıtım sitesinde örnek veriden başka bilgi var (${found.length}):\n${list.join('\n')}\nGörüntü ya da yedek almayın; pnpm db:showcase ile yeniden kurun.`,
    );
  }
  console.log('Tarama temiz: örnek veriden başka e-posta, telefon ya da konum bilgisi yok.');
}

async function main() {
  const command = process.argv[2];
  if (command === 'kur') await recreate();
  else if (command !== 'tara' && command !== 'ac') throw new Error('Kullanım: showcase.ts kur | tara | ac');
  await check();
  if (command === 'ac') run('dev', {}, path.resolve(BACKEND_ROOT, '../..'));
}

try {
  await main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
