/**
 * Geçmişe yayılmış örnek kayıtlar (karar #94): Yönetim › Raporlar'ın aralık, karşılaştırma ve dağılımları gerçeğe yakın veriyle görülsün.
 * Son ~200 güne üye, ilan, sipariş ve şikâyet kurar.
 *
 * Çalıştır:  pnpm db:demo:history            → kurar (kuruluysa hiçbir şey yapmaz)
 *            pnpm db:demo:history --sifirla  → kendi kayıtlarını silip bugüne göre yeniden kurar
 *            pnpm db:demo:history --sil      → yalnız siler
 * Önce:      pnpm db:seed (kategoriler ve moderatör hesabı). Canlı veritabanında çalışmaz (karar #106).
 *
 * Kayıtlar `ornek-NNN@sepotto.test` hesaplarına bağlıdır: şifreleri rastgele üretilip atılır (giriş yapılamaz), `.test` adresine e-posta
 * gitmez. Var olan hesap, ilan ve siparişlere dokunulmaz. İlanların hepsi tamamlanmış ya da kapanmıştır (vitrini `pnpm db:demo` doldurur); onay kuyruğuna ve
 * kargo bekleyenlere kayıt eklenmez. Durum geçmişi, paket adımları ve yönetim kararlarının işlem kaydı gerçek akıştaki gibi yazılır.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import argon2 from 'argon2';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  CARRIERS,
  LEGAL_VERSION,
  LISTING_AUDIT_ACTIONS,
  REPORT_AUDIT_ACTIONS,
  brandKeyOf,
  isoDayOf,
  listingSearchText,
  shippingSchedule,
  type Carrier,
  type PackageAction,
} from '@sepotto/shared';
import {
  Prisma,
  PrismaClient,
  type ItemCondition,
  type ListingStatus,
  type PackageStatus,
  type ReportReason,
} from '../src/generated/prisma/client.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';
import { CATALOG, type CatalogItem } from './demo-catalog.js';
import { assertNotLive } from './not-live.js';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  // ortam değişkenleri kullanılır
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const storage = new PhotoStorage();

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const DAYS = 200;
const NOW = Date.now();
const EMAIL = { startsWith: 'ornek-', endsWith: '@sepotto.test' };

// ───────────────────────── Rastgelelik (sabit tohum: her kurulum benzer dağılımı verir) ─────────────────────────

let seed = 20261222;
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min: number, max: number) => min + random() * (max - min);
const whole = (min: number, max: number) => Math.floor(between(min, max + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
function weighted<T>(options: readonly (readonly [T, number])[]): T {
  let left = random() * options.reduce((sum, [, w]) => sum + w, 0);
  for (const [value, w] of options) if ((left -= w) < 0) return value;
  return options[0][0];
}

/** Türkiye gününün gündüz saatlerinde bir an (gece seyrek); bugünün ilerisine taşmaz */
function momentOn(daysAgo: number): number {
  const midnight = Date.parse(`${isoDayOf(new Date(NOW - daysAgo * DAY))}T00:00:00+03:00`);
  const at = midnight + (random() < 0.94 ? between(8.5, 23.5) : between(0, 8.5)) * HOUR;
  return at < NOW ? at : midnight + (NOW - midnight) * between(0.2, 0.9);
}

/** Site büyürken artan, hafta sonu biraz canlı günlük hareket: `total` kaydı günlere dağıtır (kaç gün önce, eskiden yeniye) */
function spread(total: number, from: number): number[] {
  const options = Array.from({ length: from + 1 }, (_, i) => from - i).map((d) => {
    const weekend = [0, 6].includes(new Date(NOW - d * DAY + 3 * HOUR).getUTCDay());
    return [d, (0.35 + 1.3 * (1 - d / DAYS)) * (weekend ? 1.25 : 1) * between(0.35, 1.65)] as const;
  });
  return Array.from({ length: total }, () => weighted(options)).sort((a, b) => b - a);
}

/** Aralıkları zamana çevirir; sonuncusu bugünü geçecekse hepsini aynı oranda sıkıştırır */
function steps(start: number, gaps: number[]): number[] {
  const length = gaps.reduce((a, b) => a + b, 0);
  const scale = Math.min(1, ((NOW - start) * 0.95) / length);
  let at = start;
  return gaps.map((g) => (at += g * scale));
}

// ───────────────────────── İçerik ─────────────────────────

const FIRST = 'Deniz Ece Burak Selin Emre Gizem Onur Derya Kerem Melis Tolga İrem Barış Ceren Umut Nazlı'.split(' ');
const LAST = 'Aksoy Kaplan Şahin Erdem Koç Arslan Polat Güneş Çetin Tekin Özkan Aydın Bulut'.split(' ');
const CITIES = [
  ['İstanbul', 'Kadıköy'],
  ['İstanbul', 'Beşiktaş'],
  ['Ankara', 'Çankaya'],
  ['İzmir', 'Karşıyaka'],
  ['Bursa', 'Nilüfer'],
  ['Antalya', 'Muratpaşa'],
  ['Eskişehir', 'Tepebaşı'],
  ['Adana', 'Seyhan'],
] as const;

const REJECT_REASONS = ['Fotoğraf ürünü net göstermiyor.', 'Açıklamada telefon numarası var.', 'İlan yanlış kategoride.'];
const REMOVE_REASON = 'Ürünün orijinal olduğu doğrulanamadı.';
const CLOSE_REASON = 'İlan kurallara uygun bulundu.';
const REPORT_REASONS: [ReportReason, number][] = [
  ['MISLEADING', 7],
  ['COUNTERFEIT', 5],
  ['OFF_PLATFORM', 4],
  ['FRAUD', 3],
  ['DUPLICATE', 3],
  ['INAPPROPRIATE', 1],
];

// ───────────────────────── Silme ─────────────────────────

/**
 * Yalnız örnek hesapların kayıtlarını siler. Gerçek bir hesap örnek kayda karıştıysa (sipariş, sohbet, şikâyet) o kaydı da götürmemek için
 * hiçbir şey silmeden durur.
 */
async function removeAll(): Promise<number> {
  const users = await prisma.user.findMany({ where: { email: EMAIL }, select: { id: true } });
  if (users.length === 0) return 0;
  const ids = users.map((u) => u.id);
  const mine = { in: ids };
  const other = { notIn: ids };
  const mixed =
    (await prisma.orderPackage.count({
      where: {
        OR: [
          { sellerId: mine, order: { buyerId: other } },
          { sellerId: other, order: { buyerId: mine } },
        ],
      },
    })) +
    (await prisma.conversation.count({ where: { OR: [{ sellerId: mine }, { buyerId: mine }] } })) +
    (await prisma.report.count({
      where: {
        OR: [
          { reportedUserId: mine, reporterId: other },
          { reportedUserId: other, reporterId: mine },
        ],
      },
    }));
  if (mixed > 0) throw new Error(`Silinmedi: ${mixed} sipariş, sohbet ya da şikâyette başka hesaplar da var.`);

  const listings = await prisma.listing.findMany({ where: { ownerId: mine }, select: { id: true } });
  const orders = await prisma.order.findMany({ where: { buyerId: mine }, select: { id: true } });
  await prisma.$transaction([
    // İşlem geçmişi değişmez (karar #94): bakım izni yalnız bu işlemde açılır
    prisma.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'on', true)`,
    prisma.auditLog.deleteMany({ where: { targetId: { in: [...ids, ...[...listings, ...orders].map((x) => x.id)] } } }),
    prisma.report.deleteMany({ where: { reportedUserId: mine } }),
    prisma.order.deleteMany({ where: { buyerId: mine } }),
    prisma.listing.deleteMany({ where: { ownerId: mine } }),
    prisma.user.deleteMany({ where: { id: mine } }),
  ]);
  for (const l of listings) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
  return users.length;
}

// ───────────────────────── Tasarlama (bellekte) ─────────────────────────

interface Member {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  joined: number;
  verified: boolean;
  city: readonly [string, string];
}
interface Item {
  id: string;
  owner: Member;
  product: CatalogItem;
  condition: ItemCondition;
  price: number;
  shippingFee: number;
  status: ListingStatus;
  history: { to: ListingStatus; at: number; staff: boolean }[];
  published: number | null;
  /** Satışın bittiği an (yayındaysa şimdi) */
  closed: number;
  reason: string | null;
}
interface Purchase {
  item: Item;
  at: number;
  quantity: number;
}

const money = (n: number) => new Prisma.Decimal(n.toFixed(2));
const date = (ms: number) => new Date(ms);
const person = (m: Member) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, email: m.email });

function makeMembers(): Member[] {
  return spread(96, DAYS).map((d, i) => ({
    id: randomUUID(),
    email: `ornek-${String(i + 1).padStart(3, '0')}@sepotto.test`,
    firstName: FIRST[(i * 7) % FIRST.length],
    lastName: LAST[(i * 5) % LAST.length],
    joined: momentOn(d),
    // Doğrulanmamış hesap yönetimin "doğrulama bekleyen" listesine düşer: az sayıda
    verified: i % 19 !== 11,
    city: pick(CITIES),
  }));
}

function makeItems(members: Member[]): Item[] {
  const items: Item[] = [];
  for (const d of spread(150, DAYS - 6)) {
    const created = momentOn(d);
    const owners = members.filter((m, i) => m.verified && m.joined < created && i % 5 < 2);
    if (owners.length === 0) continue;
    const product = pick(CATALOG);
    const review = weighted([
      [between(0.4, 7), 62],
      [between(14, 27), 24],
      [between(40, 60), 10],
      [between(80, 120), 4],
    ]);
    // Yayında ilan bırakılmaz (vitrin `pnpm db:demo` ile dolar): satılmış, kapanmış, reddedilmiş ya da kaldırılmıştır
    const status = weighted<ListingStatus>([
      ['COMPLETED', 66],
      ['INACTIVE', 12],
      ['REJECTED', 12],
      ['REMOVED', 6],
    ]);
    const gaps = [between(0.1, 2) * HOUR, review * HOUR];
    if (status !== 'REJECTED') gaps.push(between(5, 40) * DAY);
    const [submitted, decided, closed] = steps(created, gaps) as [number, number, number?];
    const history: Item['history'] = [
      { to: 'DRAFT', at: created, staff: false },
      { to: 'PENDING_REVIEW', at: submitted, staff: false },
      { to: status === 'REJECTED' ? 'REJECTED' : 'PUBLISHED', at: decided, staff: true },
    ];
    if (closed !== undefined) history.push({ to: status, at: closed, staff: status === 'REMOVED' });
    items.push({
      id: randomUUID(),
      owner: pick(owners),
      product,
      condition: product.condition,
      price: Math.round((product.price * between(0.8, 1.1)) / 10) * 10,
      shippingFee: random() < 0.35 ? pick([59, 79, 99, 149]) : 0,
      status,
      history,
      published: status === 'REJECTED' ? null : decided,
      closed: closed ?? NOW,
      reason: status === 'REJECTED' ? pick(REJECT_REASONS) : status === 'REMOVED' ? REMOVE_REASON : null,
    });
  }
  return items;
}

/** İkinci el ilan bir kez, sıfır ilan yayında kaldıkça birkaç kez satılır */
function makePurchases(items: Item[]): Purchase[] {
  const purchases: Purchase[] = [];
  for (const item of items) {
    if (item.published === null || item.status === 'REMOVED') continue;
    const sold = item.condition === 'NEW' ? whole(1, 4) : item.status === 'COMPLETED' ? 1 : 0;
    for (let i = 0; i < sold; i++) {
      const quantity = item.condition === 'NEW' && item.price < 1000 && random() < 0.3 ? 2 : 1;
      purchases.push({ item, at: between(item.published, item.closed), quantity });
    }
  }
  return purchases.sort((a, b) => a.at - b.at);
}

type PackageData = Omit<
  Prisma.OrderPackageCreateWithoutOrderInput,
  'seller' | 'items' | 'events' | 'itemsTotal' | 'shippingFee' | 'shipBy'
>;
type EventData = Prisma.OrderPackageEventCreateManyPackageInput;

/** Paketin yolculuğu: çoğu teslim edildi; bir kısmı iptal ya da iade. Kargo bekleyen bırakılmaz (kendiliğinden iptale düşer). */
function journey(at: number, buyer: Member, seller: Member, condition: ItemCondition): { data: PackageData; events: EventData[]; back: Prisma.OrderReturnUncheckedCreateInput | null } {
  const events: EventData[] = [{ action: 'PLACE', toStatus: 'PLACED', actor: 'BUYER', actorId: buyer.id, createdAt: date(at) }];
  const move = (
    action: PackageAction,
    from: PackageStatus,
    to: PackageStatus,
    ms: number,
    by: 'BUYER' | 'SELLER',
    extra: { reason?: string; carrier?: string; trackingNo?: string } = {},
  ) =>
    events.push({
      action,
      fromStatus: from,
      toStatus: to,
      actor: by,
      actorId: by === 'BUYER' ? buyer.id : seller.id,
      createdAt: date(ms),
      ...extra,
    });

  if (random() < 0.09) {
    const by = random() < 0.6 ? 'BUYER' : 'SELLER';
    const reason = by === 'BUYER' ? pick(['CHANGED_MIND', 'BETTER_PRICE', 'WRONG_SELECTION']) : pick(['OUT_OF_STOCK', 'DAMAGED']);
    const [cancelled] = steps(at, [between(0.5, 20) * HOUR]);
    move('CANCEL', 'PLACED', 'CANCELLED', cancelled, by, { reason });
    return {
      data: { status: 'CANCELLED', createdAt: date(at), cancelledAt: date(cancelled), cancelledBy: by, cancelReason: reason },
      events,
      back: null,
    };
  }

  const carrier = pick(Object.keys(CARRIERS) as Carrier[]);
  const trackingNo = String(whole(100_000_000_000, 999_999_999_999));
  const recent = NOW - at < 5 * DAY;
  const returned = !recent && random() < 0.07;
  const gaps = [between(1, 16) * HOUR, between(6, 40) * HOUR];
  if (!recent) gaps.push(between(1.5, 4.5) * DAY);
  // İstek, satıcının onayı, ürünün geri gönderilmesi, tutarın ödenmesi
  if (returned) gaps.push(between(0.3, 2.5) * DAY, between(4, 40) * HOUR, between(0.3, 1.5) * DAY, between(1, 3) * DAY);
  const [preparing, shipped, delivered, requested, accepted, sentBack, refunded] = steps(at, gaps) as [number, number, ...(number | undefined)[]];
  move('PREPARE', 'PLACED', 'PREPARING', preparing, 'SELLER');
  move('SHIP', 'PREPARING', 'SHIPPED', shipped, 'SELLER', { carrier, trackingNo });
  const data: PackageData = { status: 'SHIPPED', createdAt: date(at), carrier, trackingNo, shippedAt: date(shipped) };
  if (delivered !== undefined) {
    move('DELIVER', 'SHIPPED', 'DELIVERED', delivered, 'BUYER');
    Object.assign(data, { status: 'DELIVERED', deliveredAt: date(delivered) });
  }
  let back: Prisma.OrderReturnUncheckedCreateInput | null = null;
  if (requested !== undefined && accepted !== undefined && sentBack !== undefined && refunded !== undefined) {
    // "Vazgeçtim" yalnız sıfır üründe (RETURN_DAYS, returnPolicyOf)
    const reason = pick(condition === 'NEW' ? ['CHANGED_MIND', 'DEFECTIVE', 'NOT_AS_DESCRIBED'] : ['DEFECTIVE', 'NOT_AS_DESCRIBED']);
    const backNo = String(whole(100_000_000_000, 999_999_999_999));
    move('REQUEST_RETURN', 'DELIVERED', 'RETURN_REQUESTED', requested, 'BUYER', { reason });
    move('APPROVE_RETURN', 'RETURN_REQUESTED', 'RETURN_APPROVED', accepted, 'SELLER', { carrier });
    move('SHIP_RETURN', 'RETURN_APPROVED', 'RETURN_SHIPPED', sentBack, 'BUYER', { carrier, trackingNo: backNo });
    move('REFUND_RETURN', 'RETURN_SHIPPED', 'RETURNED', refunded, 'SELLER');
    data.status = 'RETURNED';
    back = {
      packageId: '',
      status: 'REFUNDED',
      reason,
      requestedAt: date(requested),
      approvedAt: date(accepted),
      carrier,
      address: {
        fullName: `${seller.firstName} ${seller.lastName}`,
        neighborhood: 'Merkez Mahallesi',
        line: 'Çınar Sokak No: 5 Daire: 3',
        district: seller.city[1],
        city: seller.city[0],
      },
      trackingNo: backNo,
      shippedAt: date(sentBack),
      closedAt: date(refunded),
    };
  }
  return { data, events, back };
}

// ───────────────────────── Yazma ─────────────────────────

/** İlanda gösterilen numara ve kapak (sipariş satırı bunları kopyalar) */
type Saved = Map<string, { number: number; coverId: string }>;
interface Staff {
  id: string;
  actor: { name: string; email: string };
}

async function saveMembers(members: Member[]) {
  // Kimsenin bilmediği rastgele şifre: hesaplara girilemez
  const passwordHash = await argon2.hash(randomBytes(32).toString('hex'));
  await prisma.user.createMany({
    data: members.map((m) => ({
      id: m.id,
      email: m.email,
      passwordHash,
      firstName: m.firstName,
      lastName: m.lastName,
      status: m.verified ? 'ACTIVE' : 'PENDING',
      emailVerifiedAt: m.verified ? date(Math.min(NOW, m.joined + 5 * 60_000)) : null,
      termsVersion: LEGAL_VERSION,
      termsAcceptedAt: date(m.joined),
      createdAt: date(m.joined),
      updatedAt: date(m.joined),
    })),
  });
}

async function saveItems(items: Item[], staff: Staff): Promise<Saved> {
  const categories = new Map(
    (await prisma.category.findMany({ where: { parentId: { not: null } }, select: { id: true, name: true } })).map((c) => [c.name, c.id]),
  );
  const saved: Saved = new Map();
  // Aynı fotoğraf bir kez işlenir, her ilana kendi dosyası yazılır
  const processed = new Map<string, Awaited<ReturnType<PhotoStorage['process']>>>();
  for (const item of items) {
    const { product, owner, history } = item;
    const categoryId = categories.get(product.category);
    if (!categoryId) throw new Error(`"${product.category}" kategorisi yok. Önce "pnpm db:seed" çalıştırın.`);
    let photo = processed.get(product.photo);
    if (!photo) {
      photo = await storage.process(await readFile(new URL(`./demo-photos/${product.photo}.jpg`, import.meta.url)), ['image/jpeg']);
      processed.set(product.photo, photo);
    }
    const coverId = randomUUID();
    const lg = storage.key(item.id, coverId, 'lg');
    const sm = storage.key(item.id, coverId, 'sm');
    await Promise.all([storage.save(lg, photo.lg), storage.save(sm, photo.sm)]);
    const { description } = product;
    const last = history.length - 1;
    const { number } = await prisma.listing.create({
      data: {
        id: item.id,
        ownerId: owner.id,
        categoryId,
        title: product.title,
        description,
        price: money(item.price),
        publishedPrice: item.published === null ? null : money(item.price),
        condition: item.condition,
        brand: product.brand ?? null,
        brandKey: product.brand ? brandKeyOf(product.brand) : null,
        attributes: product.attributes ?? {},
        city: owner.city[0],
        stock: item.status === 'COMPLETED' ? 0 : item.condition === 'NEW' ? whole(2, 9) : 1,
        shippingPayer: item.shippingFee > 0 ? 'BUYER' : 'SELLER',
        shippingFee: item.shippingFee > 0 ? money(item.shippingFee) : null,
        status: item.status,
        statusReason: item.reason,
        searchText: listingSearchText({ title: product.title, brand: product.brand ?? null, description }),
        publishedAt: item.published === null ? null : date(item.published),
        createdAt: date(history[0].at),
        updatedAt: date(history[last].at),
        photos: { create: { id: coverId, storageKey: lg, thumbKey: sm, width: photo.width, height: photo.height, isCover: true } },
        statusHistory: {
          createMany: {
            data: history.map((h, i) => ({
              fromStatus: i === 0 ? null : history[i - 1].to,
              toStatus: h.to,
              actorId: h.staff ? staff.id : owner.id,
              reason: i === last ? item.reason : null,
              createdAt: date(h.at),
            })),
          },
        },
      },
      select: { number: true },
    });
    saved.set(item.id, { number, coverId });
  }

  await prisma.auditLog.createMany({
    data: items.flatMap((item) =>
      item.history.flatMap((h, i) => {
        if (!h.staff) return [];
        const action = h.to === 'PUBLISHED' ? 'APPROVE' : h.to === 'REJECTED' ? 'REJECT' : 'REMOVE';
        return {
          actorId: staff.id,
          action: LISTING_AUDIT_ACTIONS[action],
          targetType: 'listing',
          targetId: item.id,
          reason: action === 'APPROVE' ? null : item.reason,
          createdAt: date(h.at),
          metadata: {
            demo: true,
            fromStatus: item.history[i - 1].to,
            toStatus: h.to,
            actor: staff.actor,
            listing: { number: saved.get(item.id)!.number, title: item.product.title },
            owner: person(item.owner),
          },
        };
      }),
    ),
  });
  return saved;
}

async function saveOrders(items: Item[], members: Member[], saved: Saved): Promise<{ orders: number; packages: number }> {
  const taken = new Set((await prisma.order.findMany({ select: { number: true } })).map((o) => o.number));
  const orderNumber = (): string => {
    const n = `SP-${whole(10_000_000, 99_999_999)}`;
    if (taken.has(n)) return orderNumber();
    taken.add(n);
    return n;
  };
  const purchases = makePurchases(items);
  let orders = 0;
  let packages = 0;
  while (purchases.length > 0) {
    const first = purchases.shift()!;
    const lines = [first];
    // Ara sıra, o an yayında olan başka satıcının ürünü de aynı siparişe girer (iki paket)
    if (random() < 0.12) {
      const i = purchases.findIndex((p) => p.item.owner !== first.item.owner && p.item.published! < first.at && p.at - first.at < 6 * DAY);
      if (i >= 0) lines.push(...purchases.splice(i, 1));
    }
    const buyers = members.filter((m) => m.verified && m.joined < first.at && lines.every((l) => l.item.owner !== m));
    if (buyers.length === 0) continue;
    const buyer = pick(buyers);
    const goods = lines.reduce((sum, l) => sum + l.item.price * l.quantity, 0);
    const shipping = lines.reduce((sum, l) => sum + l.item.shippingFee, 0);
    const { shipBy } = shippingSchedule(date(first.at));
    const address = {
      title: 'Ev',
      fullName: `${buyer.firstName} ${buyer.lastName}`,
      phone: '05000000000',
      city: buyer.city[0],
      district: buyer.city[1],
      neighborhood: 'Merkez Mahallesi',
      line: 'Çınar Sokak No: 5 Daire: 3',
    };
    const returns: Prisma.OrderReturnUncheckedCreateInput[] = [];
    await prisma.order.create({
      data: {
        number: orderNumber(),
        buyer: { connect: { id: buyer.id } },
        itemsTotal: money(goods),
        shippingTotal: money(shipping),
        total: money(goods + shipping),
        installments: 1,
        installmentTotal: money(goods + shipping),
        cardBrand: pick(['VISA', 'MASTERCARD', 'TROY']),
        cardLast4: '0000',
        shippingAddress: address,
        billingAddress: address,
        legalVersion: LEGAL_VERSION,
        preInfoAcceptedAt: date(first.at),
        contractAcceptedAt: date(first.at),
        idempotencyKey: randomUUID(),
        createdAt: date(first.at),
        packages: {
          create: lines.map(({ item, quantity }) => {
            const { data, events, back } = journey(first.at, buyer, item.owner, item.condition);
            const packageId = randomUUID();
            const itemId = randomUUID();
            if (back) returns.push({ ...back, packageId, items: { create: { itemId, quantity } } });
            return {
              ...data,
              id: packageId,
              seller: { connect: { id: item.owner.id } },
              itemsTotal: money(item.price * quantity),
              shippingFee: money(item.shippingFee),
              shipBy: new Date(Date.UTC(shipBy.year, shipBy.month - 1, shipBy.day)),
              events: { createMany: { data: events } },
              items: {
                create: {
                  id: itemId,
                  returnedQuantity: back ? quantity : 0,
                  listing: { connect: { id: item.id } },
                  listingNo: saved.get(item.id)!.number,
                  title: item.product.title,
                  condition: item.condition,
                  unitPrice: money(item.price),
                  quantity,
                  shippingFee: money(item.shippingFee),
                  coverPhotoId: saved.get(item.id)!.coverId,
                },
              },
            };
          }),
        },
      },
    });
    // İade satırı sipariş satırına bağlıdır: siparişten sonra yazılır
    for (const back of returns) await prisma.orderReturn.create({ data: back });
    orders++;
    packages += lines.length;
  }
  return { orders, packages };
}

/** Kaldırılan ilanların hepsinde, ötekilerin bir kısmında sonuçlanmış şikâyet (karar bekleyenleri `pnpm db:demo` kurar) */
async function saveReports(items: Item[], members: Member[], saved: Saved, staff: Staff): Promise<number> {
  const reports: Prisma.ReportCreateManyInput[] = [];
  const audits: Prisma.AuditLogCreateManyInput[] = [];
  for (const item of items) {
    if (item.published === null) continue;
    const removed = item.status === 'REMOVED';
    if (!removed && random() > 0.09) continue;
    const from = item.published;
    const others = members.filter((m) => m.verified && m.joined < from && m !== item.owner);
    const count = Math.min(others.length, whole(1, removed ? 4 : 2));
    if (count === 0) continue;

    // Kaldırılan ilanda karar kaldırma anıdır; uygun bulunanda son şikâyetten birkaç saat sonra
    const until = removed ? item.closed : from + (item.closed - from) * 0.8;
    const times = Array.from({ length: count }, () => between(Math.max(from, until - 6 * DAY), until)).sort((a, b) => a - b);
    const resolved = date(removed ? item.closed : steps(times[count - 1], [between(2, 30) * HOUR])[0]);
    const reporters = new Set<Member>();
    while (reporters.size < count) reporters.add(pick(others));
    const reason = weighted(REPORT_REASONS);
    for (const [i, reporter] of [...reporters].entries()) {
      reports.push({
        targetType: 'LISTING',
        listingId: item.id,
        reporterId: reporter.id,
        reportedUserId: item.owner.id,
        reason: random() < 0.75 ? reason : weighted(REPORT_REASONS),
        createdAt: date(times[i]),
        status: removed ? 'ACTIONED' : 'CLOSED',
        resolution: removed ? REMOVE_REASON : CLOSE_REASON,
        resolvedById: staff.id,
        resolvedAt: resolved,
      });
    }
    // Kaldırmanın işlem kaydı ilanla yazıldı
    if (removed) continue;
    audits.push({
      actorId: staff.id,
      action: REPORT_AUDIT_ACTIONS.CLOSE,
      targetType: 'report',
      targetId: item.id,
      reason: CLOSE_REASON,
      createdAt: resolved,
      metadata: {
        demo: true,
        type: 'LISTING',
        reports: count,
        actor: staff.actor,
        listing: { number: saved.get(item.id)!.number, title: item.product.title },
        person: person(item.owner),
      },
    });
  }
  await prisma.report.createMany({ data: reports });
  await prisma.auditLog.createMany({ data: audits });
  return reports.length;
}

async function build() {
  const moderator = await prisma.user.findUnique({ where: { email: 'moderator@sepotto.test' } });
  if (!moderator) throw new Error('Moderatör hesabı bulunamadı. Önce "pnpm db:seed" çalıştırın.');
  const staff: Staff = { id: moderator.id, actor: { name: `${moderator.firstName} ${moderator.lastName}`, email: moderator.email } };

  const members = makeMembers();
  const items = makeItems(members);
  await saveMembers(members);
  const saved = await saveItems(items, staff);
  const { orders, packages } = await saveOrders(items, members, saved);
  const reports = await saveReports(items, members, saved, staff);
  console.log(
    `Örnek kayıtlar kuruldu: ${members.length} üye, ${items.length} ilan, ${orders} sipariş (${packages} paket), ${reports} şikâyet.`,
  );
}

async function main() {
  await assertNotLive(prisma, 'db:demo:history');
  const onlyRemove = process.argv.includes('--sil');
  if (onlyRemove || process.argv.includes('--sifirla')) console.log(`Silinen örnek hesap: ${await removeAll()}`);
  if (onlyRemove) return;
  if ((await prisma.user.count({ where: { email: EMAIL } })) > 0) {
    console.log('Örnek kayıtlar zaten kurulu (baştan kurmak için: pnpm db:demo:history --sifirla).');
    return;
  }
  try {
    await build();
  } catch (e) {
    // Yarım kalan kurulum raporu yanıltır: yazılanlar geri alınır
    await removeAll();
    throw e;
  }
}

await main().finally(() => prisma.$disconnect());
