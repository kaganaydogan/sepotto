import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { RawReader } from './live.js';

/**
 * Sitenin veritabanı kullanıcısı (karar #113). Canlıda iki ayrı kullanıcı vardır:
 *   - sahip (`DATABASE_OWNER_URL`, `apps/backend/.env.owner`): tabloları kurar ve günceller. Çalışan site bu dosyayı okumaz.
 *   - site (`DATABASE_URL`, `apps/backend/.env`): yalnız kayıt okur ve yazar.
 * Siteye sızan biri tablo silemez, kuralları (tetikleyici) kapatamaz, işlem geçmişini silemez. Geçmişin tetikleyicisi tek başına yetmez:
 * bakım izni (`sepotto.audit_maintenance`) bir oturum ayarıdır, bağlanan herkes açabilir. O yüzden hak da verilmez.
 */
export class SiteRoleError extends Error {}

export interface SiteRole {
  name: string;
  password: string;
  database: string;
}

const MIN_PASSWORD = 20;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const databaseKey = (u: URL) => `${LOCAL_HOSTS.includes(u.hostname) ? 'local' : u.hostname.toLowerCase()}:${u.port || '5432'}${u.pathname}`;

function parse(value: string | undefined, what: string): URL {
  if (!value) throw new SiteRoleError(`${what} tanımlı değil.`);
  if (!URL.canParse(value)) throw new SiteRoleError(`${what} okunamadı.`);
  return new URL(value);
}

/**
 * Tablo komutlarının (`prisma migrate …`) bağlanacağı adres: sahip tanımlıysa o, değilse sitenin adresi (geliştirmede tek kullanıcı var).
 * İkisi aynı veritabanını göstermiyorsa durur: adres başka bir komut için değiştirildiyse sahip eski veritabanına yazmasın.
 */
export function migrationUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!env.DATABASE_OWNER_URL) return env.DATABASE_URL;
  const owner = parse(env.DATABASE_OWNER_URL, 'DATABASE_OWNER_URL');
  if (databaseKey(owner) !== databaseKey(parse(env.DATABASE_URL, 'DATABASE_URL'))) {
    throw new SiteRoleError('Durduruldu: DATABASE_OWNER_URL ile DATABASE_URL aynı veritabanını göstermiyor. Hiçbir şey değişmedi.');
  }
  return env.DATABASE_OWNER_URL;
}

/** Kurulacak kullanıcı, sitenin adresindeki ad ve paroladır: parola ayrıca sorulmaz, ekrana yazılmaz. */
export function siteRoleFrom(env: NodeJS.ProcessEnv): SiteRole {
  const site = parse(env.DATABASE_URL, 'DATABASE_URL');
  const owner = parse(env.DATABASE_OWNER_URL, 'DATABASE_OWNER_URL (apps/backend/.env.owner)');
  migrationUrl(env);
  const name = decodeURIComponent(site.username);
  const password = decodeURIComponent(site.password);
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name))
    throw new SiteRoleError('DATABASE_URL içindeki kullanıcı adı küçük harf, rakam ve alt çizgiden oluşmalı.');
  if (name === decodeURIComponent(owner.username))
    throw new SiteRoleError('Site ile sahip aynı kullanıcı olamaz: DATABASE_URL içine yeni bir ad yazın (ör. sepotto_site).');
  if (password.length < MIN_PASSWORD || !/^[\x21-\x7e]+$/.test(password) || new Set(password).size < 10) {
    throw new SiteRoleError(
      `DATABASE_URL içindeki parola rastgele ve en az ${MIN_PASSWORD} karakter olmalı (Türkçe karakter ve boşluk olmadan).`,
    );
  }
  return { name, password, database: decodeURIComponent(site.pathname.slice(1)) };
}

/** Parolanın PostgreSQL'deki özeti (RFC 5802). Sunucuya bu gider: parolanın kendisi veritabanı günlüğüne düşmez. */
export function scramVerifier(password: string, salt = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const hmac = (text: string) => createHmac('sha256', salted).update(text).digest();
  const stored = createHash('sha256').update(hmac('Client Key')).digest('base64');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${stored}:${hmac('Server Key').toString('base64')}`;
}

/** Kullanıcıyı açar ya da parolasını yeniler, haklarını baştan verir. Sahip bağlantısıyla çalışır; tekrar çalıştırmak güvenlidir. */
export async function applySiteRole(owner: PrismaClient, role: SiteRole): Promise<void> {
  await owner.$transaction(async (tx) => {
    // Bu komutlar parametre almaz: adları ve özeti PostgreSQL'in kendisi tırnaklar (`format`)
    const run = async (template: string, ...args: string[]) => {
      const [{ sql }] = await tx.$queryRaw<{ sql: string }[]>`SELECT format(${template}, VARIADIC ${args}::text[]) AS sql`;
      await tx.$executeRawUnsafe(sql);
    };
    const [at] = await tx.$queryRaw<{ name: string; ready: boolean }[]>`
      SELECT current_database() AS name, to_regclass('"AuditLog"') IS NOT NULL AS ready`;
    if (at.name !== role.database) throw new SiteRoleError(`Bağlanılan veritabanı "${at.name}", beklenen "${role.database}".`);
    if (!at.ready) throw new SiteRoleError('Tablolar kurulmamış. Önce "pnpm db:deploy" çalıştırın.');

    const [existing] = await tx.$queryRaw<{ powerful: boolean }[]>`
      SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls
        OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS powerful
      FROM pg_roles r WHERE rolname = ${role.name}`;
    if (existing?.powerful) throw new SiteRoleError(`"${role.name}" kullanıcısı zaten var ve geniş yetkili; başka bir ad seçin.`);
    await run(`${existing ? 'ALTER' : 'CREATE'} ROLE %I LOGIN PASSWORD %L`, role.name, scramVerifier(role.password));

    await run('REVOKE ALL ON DATABASE %I FROM PUBLIC, %I', role.database, role.name);
    await run('GRANT CONNECT ON DATABASE %I TO %I', role.database, role.name);
    await run('REVOKE CREATE ON SCHEMA public FROM PUBLIC, %I', role.name);
    await run('GRANT USAGE ON SCHEMA public TO %I', role.name);
    await run('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role.name);
    await run('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', role.name);
    await run('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO %I', role.name);
    // Sonraki güncellemelerin açacağı tablolar
    await run('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', role.name);
    await run('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO %I', role.name);

    await run('REVOKE ALL ON "_prisma_migrations" FROM %I', role.name);
    // İşlem geçmişi: yalnız eklenir. Hesap silinince kişinin adı ve e-postası `metadata`dan çıkarılır, başka sütun değişmez
    await run('REVOKE UPDATE, DELETE ON "AuditLog" FROM %I', role.name);
    await run('GRANT UPDATE ("metadata") ON "AuditLog" TO %I', role.name);
  });
}

/** Bağlanan kullanıcının fazla yetkileri; boşsa kısıtlıdır */
export async function excessPrivileges(db: RawReader): Promise<string[]> {
  const [r] = await db.$queryRaw<{ admin: boolean; owns: boolean; create: boolean; audit: boolean }[]>`
    SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls AS admin,
      EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND pg_has_role(current_user, c.relowner, 'MEMBER')) AS owns,
      has_schema_privilege('public', 'CREATE') OR has_database_privilege(current_database(), 'CREATE') AS create,
      has_table_privilege('"AuditLog"', 'DELETE, TRUNCATE') OR has_column_privilege('"AuditLog"', 'action', 'UPDATE') AS audit
    FROM pg_roles WHERE rolname = current_user`;
  return [
    r.admin && 'sunucuyu yönetebiliyor',
    r.owns && 'tabloların sahibi',
    r.create && 'tablo açabiliyor',
    r.audit && 'işlem geçmişini değiştirebiliyor',
  ].filter((x): x is string => !!x);
}

/** Canlıda sunucu ve kurulum, geniş yetkili kullanıcıyla açılmaz */
export async function assertSiteRole(db: RawReader): Promise<void> {
  const excess = await excessPrivileges(db);
  if (excess.length > 0) {
    throw new SiteRoleError(
      `DATABASE_URL içindeki veritabanı kullanıcısı geniş yetkili (${excess.join(', ')}). "pnpm live:db-user" ile kısıtlı kullanıcıyı kurun (docs/YAYIN-VE-ISLETIM.md).`,
    );
  }
}
