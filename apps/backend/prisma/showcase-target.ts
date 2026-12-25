/**
 * Tanıtım sitesi (karar #112): ekran görüntüsü, tanıtım videosu ve yedekten dönme denemesi yalnız buradan yapılır. İçinde
 * örnek veriden başka bir şey yoktur; geliştirme veritabanına ve `storage/` klasörüne hiç dokunulmaz.
 *
 *   veritabanı:  `sepotto_tanitim` (sabit ad), `.env`'deki PostgreSQL sunucusunda, yalnız bu bilgisayarda
 *   fotoğraflar: depo kökünde `storage-tanitim/` (git'e girmez)
 *
 * Bu dosya bağlanmaz ve yazmaz: hedefi hesaplar, kişisel veriyi ayıklar. Kurulum ve komutlar `showcase.ts`.
 * Veritabanı adresi (içinde parola var) hiçbir mesaja yazılmaz.
 */
import path from 'node:path';

export const SHOWCASE_DATABASE = 'sepotto_tanitim';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export interface ShowcaseTarget {
  databaseUrl: string;
  /** Aynı sunucunun bakım veritabanı: tanıtım veritabanı buradan açılır ve silinir */
  adminUrl: string;
  storageDir: string;
}

export interface ShowcaseInputs {
  databaseUrl: string | undefined;
  storageDir: string | undefined;
  backendRoot: string;
}

const databaseNameOf = (url: URL) => decodeURIComponent(url.pathname.replace(/^\//, ''));
const isSameOrInside = (a: string, b: string) => {
  const rel = path.relative(b, a);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const refuse = (why: string) => new Error(`Durduruldu: ${why}. Hiçbir şey değişmedi.`);

/** Geliştirme adresinden tanıtım hedefini hesaplar; kural dışı bir şey varsa hata atar. */
export function planShowcase({ databaseUrl, storageDir, backendRoot }: ShowcaseInputs): ShowcaseTarget {
  if (!databaseUrl) throw refuse('DATABASE_URL tanımlı değil (apps/backend/.env)');
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw refuse('DATABASE_URL okunamadı');
  }
  if (!LOCAL_HOSTS.includes(url.hostname)) throw refuse('tanıtım sitesi yalnız bu bilgisayardaki PostgreSQL ile kurulur');
  if (databaseNameOf(url).toLowerCase() === SHOWCASE_DATABASE)
    throw refuse(`DATABASE_URL zaten "${SHOWCASE_DATABASE}" veritabanını gösteriyor`);

  const target = path.resolve(backendRoot, '../../storage-tanitim');
  const dev = path.resolve(backendRoot, storageDir || '../../storage');
  if (isSameOrInside(target, dev) || isSameOrInside(dev, target))
    throw refuse('tanıtım fotoğraf klasörü geliştirmeninkiyle aynı ya da iç içe');

  const admin = new URL(url);
  admin.pathname = '/postgres';
  admin.search = '';
  url.pathname = `/${SHOWCASE_DATABASE}`;
  return { databaseUrl: url.toString(), adminUrl: admin.toString(), storageDir: target };
}

/** Tanıtım hedefini gösteren ortam. SMTP boş verilir: `.env` boş değeri ezmez, tanıtım sitesi hiç e-posta göndermez. */
export function showcaseEnv(t: ShowcaseTarget): Record<string, string> {
  return { DATABASE_URL: t.databaseUrl, STORAGE_DIR: t.storageDir, SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' };
}

const EMAIL = /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu;
/** Örnek hesaplar ve sitenin kendi adresi */
const OWN_EMAIL = /(?:@sepotto\.test|^destek\.sepotto@gmail\.com)$/i;
/** Cep numarası. Kimliklerin ve uzun numaraların (sipariş, kargo takip) içindeki rakamlar sayılmaz. */
const MOBILE = /(?<![\p{L}\d-])(?:\+?90[ .-]?|0[ .-]?)?\(?5\d{2}\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}(?![\p{L}\d-])/gu;
/** Örnek verideki uydurma numaralar: 0500 000 xx xx */
const OWN_MOBILE = /^(?:90|0)?500000\d{4}$/;

/** Metindeki, örnek veriye ait olmayan e-posta ve cep numaraları */
export function personalDataIn(text: string): string[] {
  const emails = (text.match(EMAIL) ?? []).filter((e) => !OWN_EMAIL.test(e));
  const phones = (text.match(MOBILE) ?? []).filter((p) => !OWN_MOBILE.test(p.replace(/\D/g, '')));
  return [...emails, ...phones];
}

/** Raporda değerin kendisi görünmez: yalnız ilk iki karakteri */
export const masked = (value: string) => `${value.slice(0, 2)}***`;
