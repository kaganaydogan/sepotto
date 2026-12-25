/** `pnpm db:demo` betiklerinin ortak parçaları (karar #111): sabit kimlikler, örnek kişiler, tekrarlanabilir rastgelelik. */
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { LEGAL_VERSION } from '@sepotto/shared';
import type { PrismaClient } from '../src/generated/prisma/client.js';

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const NOW = Date.now();
export const date = (ms: number) => new Date(ms);

/**
 * Örnek kayıtların kimlikleri sabittir: `dddddddd-<tür>-4000-8000-<sıra>`. Baştan kurarken yalnız bu aralıktaki kayıtlar silinir; sitede
 * elle açılan sipariş, mesaj ve ilan bu aralığa düşmez.
 */
const KINDS = {
  listing: '0000',
  user: '0001',
  order: '0002',
  package: '0003',
  item: '0004',
  review: '0005',
  question: '0006',
  conversation: '0007',
  report: '0008',
  notification: '0009',
  audit: '000a',
  misc: '000b',
} as const;
type Kind = keyof typeof KINDS;
export const demoId = (kind: Kind, n: number) => `dddddddd-${KINDS[kind]}-4000-8000-${String(n).padStart(12, '0')}`;
export const demoRange = (kind: Kind) => ({ gte: demoId(kind, 0), lte: demoId(kind, 999_999_999_999) });
export const isDemoId = (kind: Kind, id: string) => id.startsWith(`dddddddd-${KINDS[kind]}-4000-8000-`);

/** Sabit tohumlu rastgelelik: her kurulum aynı kayıtları üretir */
export function randomizer(seed: number) {
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (min: number, max: number) => min + random() * (max - min);
  const whole = (min: number, max: number) => Math.floor(between(min, max + 1));
  const shuffle = <T>(list: readonly T[]): T[] => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = whole(0, i);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  };
  return { random, between, whole, shuffle };
}

export interface Person {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}
export const personView = (p: Person) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, email: p.email });
export const actorView = (p: Person) => ({ name: `${p.firstName} ${p.lastName}`, email: p.email });

const SELLERS = [
  'Defne Karaca',
  'Kaan Öztürk',
  'Melis Aydın',
  'Tolga Şen',
  'Buse Erdoğan',
  'Serkan Toprak',
  'İpek Yalçın',
  'Onur Keskin',
  'Nehir Acar',
  'Volkan Tunç',
  'Rıza Kaplan',
];
const BUYERS = [
  'Elif Kurt',
  'Burak Yıldız',
  'Zehra Aktaş',
  'Emre Çelik',
  'Selin Koçak',
  'Hakan Bulut',
  'Gizem Uslu',
  'Cem Arıkan',
  'Derya Sönmez',
  'Murat Işık',
  'Ece Taşkın',
  'Oğuz Kara',
  'Pınar Güler',
  'Umut Bayram',
  'Nazlı Ergin',
  'Kerem Avcı',
  'Aslı Demirci',
  'Barış Özer',
  'Ceren Polat',
  'Yusuf Kılınç',
  'Damla Korkmaz',
  'Efe Sarı',
  'Gökçe Tekin',
  'Arda Çakır',
];
const TEAM = ['Berk Alkan', 'Sude Yavuz'];

export interface People {
  uye: Person;
  uye2: Person;
  moderator: Person;
  admin: Person;
  sellers: Person[];
  buyers: Person[];
  team: Person[];
}

/** Örnek kişiler silinmez, yalnız eksikse açılır (gerçek bir sipariş onlara bağlanmış olabilir). Şifreleri bilinmez: hesaplara girilemez. */
export async function ensurePeople(prisma: PrismaClient): Promise<People> {
  const seeded = async (email: string): Promise<Person> => {
    const p = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, firstName: true, lastName: true } });
    if (!p) throw new Error(`${email} bulunamadı. Önce "pnpm db:seed" çalıştırın.`);
    return p;
  };
  const passwordHash = await argon2.hash(randomBytes(32).toString('hex'));
  const group = (names: string[], prefix: string, from: number): Person[] =>
    names.map((name, i) => {
      const [firstName, lastName] = name.split(' ') as [string, string];
      return { id: demoId('user', from + i), email: `${prefix}-${String(i + 1).padStart(2, '0')}@sepotto.test`, firstName, lastName };
    });
  const sellers = group(SELLERS, 'satici', 100);
  const buyers = group(BUYERS, 'musteri', 200);
  const team = group(TEAM, 'ekip', 300);
  await prisma.user.createMany({
    data: [...sellers, ...buyers, ...team].map((p, i) => {
      const joined = date(NOW - (150 - i * 1.6) * DAY);
      return {
        ...p,
        passwordHash,
        status: 'ACTIVE' as const,
        emailVerifiedAt: joined,
        termsVersion: LEGAL_VERSION,
        termsAcceptedAt: joined,
        createdAt: joined,
      };
    }),
    skipDuplicates: true,
  });
  const [uye, uye2, moderator, admin] = await Promise.all(['uye', 'uye2', 'moderator', 'yonetici'].map((x) => seeded(`${x}@sepotto.test`)));
  return { uye: uye!, uye2: uye2!, moderator: moderator!, admin: admin!, sellers, buyers, team };
}
