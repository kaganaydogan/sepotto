/**
 * Örnek sitenin hareketleri (karar #111): `pnpm db:demo` ilanlardan sonra çağırır. Siparişin her durumu, değerlendirme, soru, mesaj,
 * favori, sepet, bildirim, şikâyet, iade itirazı, hesap talebi, ekip rolleri ve işlem geçmişi. Kayıtlar gerçek akışın yazdığı biçimdedir;
 * bildirimlerin hiçbiri e-posta göndermez (`emailPending` kapalı). Tarihler kurulduğu ana göredir.
 */
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  LEGAL_VERSION,
  addBusinessDays,
  autoCancelDay,
  foldForSearch,
  istanbulDay,
  packageShipping,
  shippingSchedule,
  type CalendarDay,
  type Carrier,
  type PackageAction,
  type Permission,
} from '@sepotto/shared';
import { Prisma, type NotificationType, type PackageStatus, type PrismaClient } from '../src/generated/prisma/client.js';
import type { PhotoStorage } from '../src/listings/photo-storage.js';
import { CATALOG } from './demo-catalog.js';
import { DAY, HOUR, NOW, actorView, date, demoId, demoRange, personView, randomizer, type People, type Person } from './demo-shared.js';
import { BAD_CHAT, CHATS, FAIR, OPEN_QUESTIONS, POOR, REPLIES_GOOD, REPLIES_POOR, goodReviews, questionsFor } from './demo-texts.js';

const { random, between, whole, shuffle } = randomizer(111);
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const money = (n: number) => new Prisma.Decimal(n.toFixed(2));

/** Gece yarısından sonraki siparişi aynı günün sabahına taşır (son bir gün hariç: sıraları bozulmasın) */
function daytime(ms: number): number {
  const hour = ((ms + 3 * HOUR) % DAY) / HOUR; // Türkiye saati
  return hour < 8 && NOW - ms > 1.5 * DAY ? ms + 8 * HOUR : ms;
}

/** Tekrar etmeden sırayla verir; bitince yeniden karar */
function deck<T>(list: readonly T[]): () => T {
  let left: T[] = [];
  return () => {
    if (left.length === 0) left = shuffle(list);
    return left.pop()!;
  };
}

// ───────────────────────── Silme ─────────────────────────

export async function removeActivity(prisma: PrismaClient, storage: PhotoStorage): Promise<void> {
  const reviews = await prisma.review.findMany({ where: { id: demoRange('review') }, select: { id: true } });
  const roles = { id: demoRange('misc') };
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'on', true)`;
      await tx.auditLog.deleteMany({ where: { id: demoRange('audit') } });
      await tx.report.deleteMany({ where: { id: demoRange('report') } });
      await tx.notification.deleteMany({ where: { id: demoRange('notification') } });
      await tx.review.deleteMany({ where: { id: demoRange('review') } });
      await tx.order.deleteMany({ where: { id: demoRange('order') } }); // paket, satır ve adımlar birlikte silinir
      await tx.conversation.deleteMany({ where: { id: demoRange('conversation') } });
      await tx.listingQuestion.deleteMany({ where: { id: demoRange('question') } });
      await tx.address.deleteMany({ where: roles });
      await tx.accountEvent.deleteMany({ where: roles });
      await tx.accountRequest.deleteMany({ where: roles });
      await tx.permissionRequest.deleteMany({ where: roles });
      await tx.userPermission.deleteMany({ where: roles });
      const demoUsers = { id: demoRange('user') };
      await tx.block.deleteMany({ where: { blocked: demoUsers } });
      await tx.favorite.deleteMany({ where: { user: demoUsers } });
      await tx.user.updateMany({
        where: demoUsers,
        data: { status: 'ACTIVE', statusReason: null, frozenAt: null, role: 'MEMBER', staffRoleId: null },
      });
      // Role sonradan elle biri eklendiyse rol kalır
      await tx.staffRole.deleteMany({ where: { ...roles, users: { none: {} } } });
    },
    { timeout: 60_000 },
  );
  for (const r of reviews) await rm(path.join(storage.root, 'reviews', r.id), { recursive: true, force: true });
}

// ───────────────────────── Kurma ─────────────────────────

interface Goods {
  id: string;
  number: number;
  title: string;
  photo: string;
  category: string;
  condition: 'NEW' | 'USED';
  price: number;
  shippingFee: number;
  coverId: string;
  owner: Person;
  published: number;
}

/** Paketin gideceği son nokta */
type End =
  | 'PLACED'
  | 'PREPARING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED_BY_BUYER'
  | 'CANCELLED_BY_SELLER'
  | 'CANCELLED_BY_PLATFORM'
  | 'RETURN_REQUESTED'
  | 'RETURN_APPROVED'
  | 'RETURN_SHIPPED'
  | 'RETURN_PROBLEM'
  | 'RETURNED'
  | 'PART_RETURNED'
  | 'MISSING'
  | 'MISSING_DISPUTE'
  | 'RETURN_REJECTED'
  | 'DISPUTE_OPEN'
  | 'DISPUTE_BUYER'
  | 'DISPUTE_SELLER';

/** Sipariş anından sonra kaçıncı günde ne olur */
const STEP = {
  preparing: 0.3,
  shipped: 1,
  delivered: 3,
  requested: 4,
  answered: 5,
  disputed: 5.5,
  sentBack: 6,
  problem: 6.6,
  decided: 7,
  refunded: 8,
  missing: 7,
  contested: 7.8,
};
/** Vitrinde yeri olmayan ilanın iç adı */
const HIDDEN = '(askıdaki satıcı)';
const CARRIER = ['YURTICI', 'ARAS', 'SURAT', 'PTT'] satisfies Carrier[];

export async function buildActivity(prisma: PrismaClient, storage: PhotoStorage, people: People): Promise<string> {
  const { uye, uye2, moderator, admin, sellers, buyers, team } = people;
  const everyone = new Map([uye, uye2, ...sellers].map((p) => [p.id, p]));
  const photoAt = new Map(CATALOG.map((c, i) => [demoId('listing', 101 + i), c]));
  const rows = await prisma.listing.findMany({
    where: { createKey: demoRange('listing'), status: 'PUBLISHED' },
    include: { photos: { where: { isCover: true } } },
    orderBy: { number: 'asc' },
  });
  const goods: Goods[] = rows.map((l) => {
    const c = photoAt.get(l.createKey!) ?? { photo: HIDDEN, category: 'Kamp', condition: 'USED' as const };
    return {
      id: l.id,
      number: l.number,
      title: l.title,
      photo: c.photo,
      category: c.category,
      condition: c.condition,
      price: Number(l.price),
      shippingFee: Number(l.shippingFee ?? 0),
      coverId: l.photos[0]!.id,
      owner: everyone.get(l.ownerId)!,
      published: l.publishedAt!.getTime(),
    };
  });
  // Satıcısı askıya alınacak ilan: vitrinde görünmez, yalnız bekleyen siparişi yönetimde görünür
  const hidden = goods.splice(
    goods.findIndex((g) => g.photo === HIDDEN),
    1,
  )[0]!;
  const by = (photo: string): Goods => {
    const g = goods.find((x) => x.photo === photo);
    if (!g) throw new Error(`Örnek ilan bulunamadı: ${photo}`);
    return g;
  };

  // ── Biriktirilen kayıtlar ──
  const counters = new Map<string, number>();
  const next = (kind: Parameters<typeof demoId>[0]) => {
    const n = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, n);
    return demoId(kind, n);
  };
  const notifications: Prisma.NotificationCreateManyInput[] = [];
  const audits: Prisma.AuditLogCreateManyInput[] = [];
  /** Yalnız girilebilen iki hesaba; iki günden eski bildirim okunmuş sayılır */
  const notify = (to: Person, type: NotificationType, subject: string, targetId: string | null, at: number, count = 1) => {
    if (to !== uye && to !== uye2) return;
    notifications.push({
      id: next('notification'),
      userId: to.id,
      type,
      subject: subject.slice(0, 200),
      targetId,
      count,
      createdAt: date(at),
      readAt: NOW - at > 2 * DAY ? date(at + 5 * HOUR) : null,
    });
  };
  const audit = (
    actor: Person,
    action: string,
    targetType: string,
    targetId: string,
    reason: string | null,
    at: number,
    metadata: Prisma.InputJsonObject,
  ) =>
    audits.push({
      id: next('audit'),
      actorId: actor.id,
      action,
      targetType,
      targetId,
      reason,
      createdAt: date(at),
      metadata: { demo: true, actor: actorView(actor), ...metadata },
    });

  // ── Siparişler ──
  const taken = new Set((await prisma.order.findMany({ select: { number: true } })).map((o) => o.number));
  const orderNumber = (): string => {
    const n = `SP-${whole(10_000_000, 99_999_999)}`;
    if (taken.has(n)) return orderNumber();
    taken.add(n);
    return n;
  };
  // Aynı kişinin siparişleri hep aynı adrese gider
  const homes = new Map<string, ReturnType<typeof newHome>>();
  const newHome = (p: Person) => {
    const [city, district] =
      p === uye
        ? (['İstanbul', 'Kadıköy'] as const)
        : pick([
            ['İstanbul', 'Beşiktaş'],
            ['Ankara', 'Çankaya'],
            ['İzmir', 'Karşıyaka'],
            ['Bursa', 'Nilüfer'],
            ['Antalya', 'Muratpaşa'],
          ] as const);
    return {
      title: 'Ev',
      fullName: `${p.firstName} ${p.lastName}`,
      phone: '05000000000',
      city,
      district,
      neighborhood: p === uye ? 'Caferağa Mahallesi' : 'Merkez Mahallesi',
      line: p === uye ? 'Moda Caddesi No: 14 Daire: 6' : `Çınar Sokak No: ${whole(2, 48)} Daire: ${whole(1, 12)}`,
    };
  };
  const addressOf = (p: Person) => {
    let home = homes.get(p.id);
    if (!home) homes.set(p.id, (home = newHome(p)));
    return home;
  };
  const dbDay = (d: CalendarDay) => new Date(Date.UTC(d.year, d.month - 1, d.day));

  interface Placed {
    orderId: string;
    number: string;
    packageId: string;
    itemId: string;
    item: Goods;
    buyer: Person;
    at: number;
    delivered: number | null;
  }
  const REASONS = { NEW: ['CHANGED_MIND', 'DEFECTIVE', 'NOT_AS_DESCRIBED'], USED: ['DEFECTIVE', 'NOT_AS_DESCRIBED'] };

  /** `goods`: aynı satıcının ürünleri tek pakette; durumu ilk ürün belirler (iade de onun için istenir) */
  function packageOf(orderNo: string, orderId: string, buyer: Person, at: number, goods: Goods[], quantity: number, end: End) {
    const id = next('package');
    const item = goods[0]!;
    const itemIds = goods.map(() => next('item'));
    const itemId = itemIds[0]!;
    const seller = item.owner;
    // Paketin kargosu bir kez, en yüksek ücret; hangi üründen geldiyse o satıra yazılır
    const shippingFee = packageShipping(goods.map((g) => g.shippingFee));
    const feeLine = goods.findIndex((g) => g.shippingFee === shippingFee);
    const t = (step: keyof typeof STEP) => Math.min(NOW - 60_000, at + STEP[step] * DAY);
    const events: Prisma.OrderPackageEventCreateManyPackageInput[] = [
      { action: 'PLACE', toStatus: 'PLACED', actor: 'BUYER', actorId: buyer.id, createdAt: date(at) },
    ];
    const move = (
      action: PackageAction,
      from: PackageStatus,
      to: PackageStatus,
      actor: 'BUYER' | 'SELLER' | 'PLATFORM',
      ms: number,
      extra: { reason?: string; carrier?: string; trackingNo?: string } = {},
    ) =>
      events.push({
        action,
        fromStatus: from,
        toStatus: to,
        actor,
        actorId: actor === 'BUYER' ? buyer.id : actor === 'SELLER' ? seller.id : admin.id,
        createdAt: date(ms),
        ...extra,
      });
    const data: Omit<Prisma.OrderPackageUncheckedCreateWithoutOrderInput, 'sellerId' | 'itemsTotal' | 'shippingFee' | 'shipBy'> = {
      id,
      status: 'PLACED',
      createdAt: date(at),
    };
    notify(seller, 'ORDER_RECEIVED', item.title, id, at);
    // İade sipariş satırına, anlaşmazlık iadeye bağlıdır: ikisi de siparişten sonra yazılır
    const returns: Prisma.OrderReturnUncheckedCreateInput[] = [];
    const disputes: Prisma.DisputeCreateManyInput[] = [];
    let returned = 0;

    const cancelled = end.startsWith('CANCELLED');
    if (cancelled) {
      const cancelledAt = Math.min(NOW - 60_000, at + 0.6 * DAY);
      const who = end === 'CANCELLED_BY_BUYER' ? 'BUYER' : end === 'CANCELLED_BY_SELLER' ? 'SELLER' : 'PLATFORM';
      const reason = who === 'BUYER' ? 'CHANGED_MIND' : who === 'SELLER' ? 'OUT_OF_STOCK' : 'SELLER_UNRESPONSIVE';
      const note = who === 'PLATFORM' ? 'Satıcı uyarılara yanıt vermedi, tutar iade edildi.' : null;
      move('CANCEL', 'PLACED', 'CANCELLED', who, cancelledAt, { reason });
      Object.assign(data, {
        status: 'CANCELLED',
        cancelledAt: date(cancelledAt),
        cancelledBy: who,
        cancelReason: reason,
        cancelNote: note,
      });
      if (who === 'BUYER') notify(seller, 'ORDER_CANCELLED_BY_BUYER', item.title, id, cancelledAt);
      if (who === 'SELLER') notify(buyer, 'ORDER_CANCELLED_BY_SELLER', item.title, id, cancelledAt);
      if (who === 'PLATFORM') {
        notify(buyer, 'ORDER_CANCELLED_BY_SEPOTTO', item.title, id, cancelledAt);
        notify(seller, 'SALE_CANCELLED_BY_SEPOTTO', item.title, id, cancelledAt);
        audit(admin, 'order.cancel', 'order', orderId, note, cancelledAt, { number: orderNo, packageId: id, reason });
      }
    } else if (end !== 'PLACED') {
      move('PREPARE', 'PLACED', 'PREPARING', 'SELLER', t('preparing'));
      data.status = 'PREPARING';
      if (end !== 'PREPARING') {
        const carrier = pick(CARRIER);
        const trackingNo = String(whole(100_000_000_000, 999_999_999_999));
        move('SHIP', 'PREPARING', 'SHIPPED', 'SELLER', t('shipped'), { carrier, trackingNo });
        Object.assign(data, { status: 'SHIPPED', carrier, trackingNo, shippedAt: date(t('shipped')) });
        notify(buyer, 'ORDER_SHIPPED', item.title, id, t('shipped'));
        if (end !== 'SHIPPED' && !end.startsWith('MISSING')) {
          move('DELIVER', 'SHIPPED', 'DELIVERED', 'BUYER', t('delivered'));
          Object.assign(data, { status: 'DELIVERED', deliveredAt: date(t('delivered')) });
        }
      }
    }
    // Karar #125 · ulaşmayan paket: alıcının bildirimi, istenirse satıcının teslim bilgisi (karar bekler)
    if (end.startsWith('MISSING')) {
      const issueId = randomUUID();
      move('REPORT_MISSING', 'SHIPPED', 'NOT_DELIVERED', 'BUYER', t('missing'), { reason: 'MARKED_DELIVERED' });
      data.status = 'NOT_DELIVERED';
      data.issues = {
        create: {
          id: issueId,
          reason: 'MARKED_DELIVERED',
          note: 'Takipte teslim edildi yazıyor ama bana ya da komşularıma bırakılan bir paket yok.',
          openedAt: date(t('missing')),
        },
      };
      notify(seller, 'PACKAGE_MISSING', item.title, id, t('missing'));
      if (end === 'MISSING_DISPUTE') {
        disputes.push({
          packageId: id,
          issueId,
          kind: 'NOT_DELIVERED',
          openedBy: 'SELLER',
          openedAt: date(t('contested')),
          note: 'Kargo şubesiyle görüştüm; paket apartman görevlisine imza karşılığı bırakılmış.',
        });
        notify(buyer, 'PACKAGE_ESCALATED', item.title, id, t('contested'));
      }
    }
    // Karar #124 · iade: istek, onay, ürünün gönderilmesi, tutarın ödenmesi; ret ve anlaşmazlık
    if (end.includes('RETURN') || end.startsWith('DISPUTE')) {
      const returnId = randomUUID();
      const reason = pick(REASONS[item.condition]);
      const all = goods.length === 1 && end !== 'PART_RETURNED';
      const back = end === 'PART_RETURNED' ? 1 : quantity;
      const ret: Prisma.OrderReturnUncheckedCreateInput = {
        id: returnId,
        packageId: id,
        reason,
        note: 'Paketi açtığımda beklediğim gibi olmadığını gördüm, kutusuyla birlikte geri göndermek istiyorum.',
        requestedAt: date(t('requested')),
        items: { create: { itemId, quantity: back } },
      };
      move('REQUEST_RETURN', 'DELIVERED', 'RETURN_REQUESTED', 'BUYER', t('requested'), { reason });
      data.status = 'RETURN_REQUESTED';
      notify(seller, 'RETURN_REQUESTED', item.title, id, t('requested'));
      if (end.startsWith('DISPUTE') || end === 'RETURN_REJECTED') {
        const why = 'Ürün gönderilmeden önce kontrol edildi, fotoğraflarda anlatılan kusur görünmüyor.';
        move('REJECT_RETURN', 'RETURN_REQUESTED', 'DELIVERED', 'SELLER', t('answered'), { reason: why });
        data.status = 'DELIVERED';
        Object.assign(ret, { status: 'REJECTED', rejectedAt: date(t('answered')), rejectReason: why });
        notify(buyer, 'RETURN_REJECTED', item.title, id, t('answered'));
      } else if (end !== 'RETURN_REQUESTED') {
        const { fullName, neighborhood, line, district, city } = addressOf(seller);
        move('APPROVE_RETURN', 'RETURN_REQUESTED', 'RETURN_APPROVED', 'SELLER', t('answered'), { carrier: data.carrier! });
        data.status = 'RETURN_APPROVED';
        Object.assign(ret, {
          status: 'APPROVED',
          approvedAt: date(t('answered')),
          carrier: data.carrier,
          address: { fullName, neighborhood, line, district, city },
        });
        notify(buyer, 'RETURN_APPROVED', item.title, id, t('answered'));
        if (end !== 'RETURN_APPROVED') {
          const trackingNo = String(whole(100_000_000_000, 999_999_999_999));
          move('SHIP_RETURN', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'BUYER', t('sentBack'), { carrier: data.carrier!, trackingNo });
          data.status = 'RETURN_SHIPPED';
          Object.assign(ret, { status: 'SHIPPED', trackingNo, shippedAt: date(t('sentBack')) });
          notify(seller, 'RETURN_SENT_BACK', item.title, id, t('sentBack'));
        }
        if (end === 'RETURNED' || end === 'PART_RETURNED') {
          data.status = all ? 'RETURNED' : 'DELIVERED';
          move('REFUND_RETURN', 'RETURN_SHIPPED', data.status, 'SELLER', t('refunded'));
          Object.assign(ret, { status: 'REFUNDED', closedAt: date(t('refunded')) });
          returned = back;
          notify(buyer, 'RETURN_REFUNDED', item.title, id, t('refunded'));
        }
        if (end === 'RETURN_PROBLEM') {
          disputes.push({
            packageId: id,
            returnId,
            kind: 'RETURN_PROBLEM',
            openedBy: 'SELLER',
            openedAt: date(t('problem')),
            reason: 'USED_OR_DAMAGED',
            note: 'Ürün kullanılmış geldi, kutusu ve etiketi yok. Yeniden satılabilecek durumda değil.',
          });
          notify(buyer, 'RETURN_PROBLEM', item.title, id, t('problem'));
        }
      }
      if (end.startsWith('DISPUTE')) {
        const dispute: Prisma.DisputeCreateManyInput = {
          packageId: id,
          returnId,
          kind: 'RETURN_REJECTED',
          openedBy: 'BUYER',
          openedAt: date(t('disputed')),
          note: 'Satıcıya fotoğrafları da gönderdim ama kabul etmedi. İncelemenizi rica ediyorum.',
        };
        disputes.push(dispute);
        notify(seller, 'DISPUTE_OPENED', item.title, id, t('disputed'));
        if (end !== 'DISPUTE_OPEN') {
          const buyerWins = end === 'DISPUTE_BUYER';
          const note = buyerWins
            ? 'Gönderilen fotoğraflarda kusur açıkça görünüyor, iade kabul edildi.'
            : 'Ürün açıklamadaki gibi; iade koşulları oluşmadı.';
          Object.assign(dispute, {
            resolvedAt: date(t('decided')),
            outcome: buyerWins ? 'BUYER' : 'SELLER',
            resolvedBy: 'PLATFORM',
            decisionNote: note,
          });
          if (buyerWins) {
            // Alıcı haklı: iade onaylanır, ürün geri gider, tutar ödenir
            const { fullName, neighborhood, line, district, city } = addressOf(seller);
            const trackingNo = String(whole(100_000_000_000, 999_999_999_999));
            const sent = Math.min(NOW - 60_000, t('decided') + 1.5 * DAY);
            const paid = Math.min(NOW - 30_000, t('decided') + 4 * DAY);
            move('GRANT_RETURN', 'DELIVERED', 'RETURN_APPROVED', 'PLATFORM', t('decided'), { carrier: data.carrier! });
            move('SHIP_RETURN', 'RETURN_APPROVED', 'RETURN_SHIPPED', 'BUYER', sent, { carrier: data.carrier!, trackingNo });
            move('REFUND_RETURN', 'RETURN_SHIPPED', 'RETURNED', 'SELLER', paid);
            data.status = 'RETURNED';
            returned = back;
            Object.assign(ret, {
              status: 'REFUNDED',
              approvedAt: date(t('decided')),
              carrier: data.carrier,
              address: { fullName, neighborhood, line, district, city },
              trackingNo,
              shippedAt: date(sent),
              closedAt: date(paid),
            });
          }
          notify(buyer, 'DISPUTE_DECIDED', item.title, id, t('decided'));
          notify(seller, 'SALE_DISPUTE_DECIDED', item.title, id, t('decided'));
          audit(admin, buyerWins ? 'order.dispute-buyer' : 'order.dispute-seller', 'order', orderId, note, t('decided'), {
            number: orderNo,
            packageId: id,
            kind: 'RETURN_REJECTED',
          });
        }
      }
      returns.push(ret);
    }
    const row: Prisma.OrderPackageUncheckedCreateWithoutOrderInput = {
      ...data,
      sellerId: seller.id,
      itemsTotal: money(goods.reduce((sum, g, i) => sum + g.price * (i === 0 ? quantity : 1), 0)),
      shippingFee: money(shippingFee),
      shipBy: dbDay(shippingSchedule(date(at)).shipBy),
      events: { createMany: { data: events } },
      items: {
        create: goods.map((g, i) => ({
          id: itemIds[i]!,
          listingId: g.id,
          listingNo: g.number,
          title: g.title,
          condition: g.condition,
          unitPrice: money(g.price),
          quantity: i === 0 ? quantity : 1,
          returnedQuantity: i === 0 ? returned : 0,
          shippingFee: money(i === feeLine ? shippingFee : 0),
          coverPhotoId: g.coverId,
        })),
      },
    };
    const delivered = data.deliveredAt ? t('delivered') : null;
    return { row, returns, disputes, placed: { orderId, number: orderNo, packageId: id, itemId, item, buyer, at, delivered } satisfies Placed };
  }

  async function order(buyer: Person, daysAgo: number, ...lines: [item: Goods | Goods[], end: End, quantity?: number][]): Promise<Placed[]> {
    const at = daytime(NOW - daysAgo * DAY);
    const id = next('order');
    const number = orderNumber();
    const packages = lines.map(([item, end, quantity = 1]) => packageOf(number, id, buyer, at, [item].flat(), quantity, end));
    const itemsTotal = packages.reduce((sum, p) => sum + Number(p.row.itemsTotal), 0);
    const shippingTotal = packages.reduce((sum, p) => sum + Number(p.row.shippingFee), 0);
    const address = addressOf(buyer);
    await prisma.order.create({
      data: {
        id,
        number,
        buyerId: buyer.id,
        itemsTotal: money(itemsTotal),
        shippingTotal: money(shippingTotal),
        total: money(itemsTotal + shippingTotal),
        installments: 1,
        installmentTotal: money(itemsTotal + shippingTotal),
        cardBrand: pick(['VISA', 'MASTERCARD', 'TROY']),
        cardLast4: '0000',
        shippingAddress: address,
        billingAddress: address,
        legalVersion: LEGAL_VERSION,
        preInfoAcceptedAt: date(at),
        contractAcceptedAt: date(at),
        idempotencyKey: randomUUID(),
        createdAt: date(at),
        packages: { create: packages.map((p) => p.row) },
      },
    });
    for (const data of packages.flatMap((p) => p.returns)) await prisma.orderReturn.create({ data });
    await prisma.dispute.createMany({ data: packages.flatMap((p) => p.disputes) });
    return packages.map((p) => p.placed);
  }

  // ── Değerlendirmeler ──
  /** Aynı ilanda aynı yorum iki kez çıkmaz */
  const goodTexts = new Map<string, () => string>();
  const goodText = (item: Goods): string => {
    let next = goodTexts.get(item.id);
    if (!next) goodTexts.set(item.id, (next = deck(goodReviews(item.category))));
    return next();
  };
  const fairText = deck(FAIR);
  const poorText = deck(POOR);
  const reviewed: { id: string; placed: Placed; rating: number }[] = [];
  async function review(
    p: Placed,
    rating: number,
    options: { photo?: boolean; reply?: boolean; removed?: string; comment?: string | null } = {},
  ) {
    if (p.delivered === null) throw new Error('Teslim edilmeyen sipariş değerlendirilemez');
    const id = next('review');
    const at = Math.min(NOW - 30 * 60_000, p.delivered + between(0.4, 3) * DAY);
    const comment =
      options.comment !== undefined ? options.comment : rating >= 4 ? goodText(p.item) : rating === 3 ? fairText() : poorText();
    const repliedAt = options.reply ? Math.min(NOW - 60_000, at + between(2, 20) * HOUR) : null;
    const photos: Prisma.ReviewPhotoCreateManyReviewInput[] = [];
    if (options.photo) {
      const photo = await storage.process(await readFile(new URL(`./demo-photos/${p.item.photo}.jpg`, import.meta.url)), ['image/jpeg']);
      const photoId = randomUUID();
      const keys = { lg: `reviews/${id}/${photoId}-lg.webp`, sm: `reviews/${id}/${photoId}-sm.webp` };
      await storage.savePhoto(keys, photo);
      photos.push({ id: photoId, storageKey: keys.lg, thumbKey: keys.sm, width: photo.width, height: photo.height, sortOrder: 0 });
    }
    const removedAt = options.removed ? Math.min(NOW - 60_000, at + DAY) : null;
    await prisma.review.create({
      data: {
        id,
        orderItemId: p.itemId,
        listingId: p.item.id,
        sellerId: p.item.owner.id,
        authorId: p.buyer.id,
        itemTitle: p.item.title,
        itemCondition: p.item.condition,
        rating,
        comment,
        reply: repliedAt ? pick(rating >= 3 ? REPLIES_GOOD : REPLIES_POOR) : null,
        repliedAt: repliedAt ? date(repliedAt) : null,
        createdAt: date(at),
        ...(removedAt && {
          status: 'REMOVED' as const,
          removedAt: date(removedAt),
          removedById: moderator.id,
          removeReason: options.removed,
        }),
        photos: { createMany: { data: photos } },
      },
    });
    notify(p.item.owner, 'REVIEW_RECEIVED', p.item.title, id, at);
    if (repliedAt) notify(p.buyer, 'REVIEW_REPLIED', p.item.title, id, repliedAt);
    if (removedAt) {
      audit(moderator, 'review.remove', 'Review', id, options.removed!, removedAt, {
        listingNumber: p.item.number,
        item: p.item.title,
        author: `${p.buyer.firstName} ${p.buyer.lastName[0]}.`,
        rating,
        comment,
        reply: null,
      });
    }
    reviewed.push({ id, placed: p, rating });
    return { id, at };
  }

  // Vitrindeki sıfır ürünlerin satışları: teslim edilmiş siparişler ve çoğunda değerlendirme
  let photoReviews = 0;
  for (const item of goods.filter((g) => g.condition === 'NEW' && NOW - g.published > 12 * DAY)) {
    const age = (NOW - item.published) / DAY;
    const customers = shuffle(buyers).slice(0, whole(3, 8));
    for (const buyer of customers) {
      const [p] = await order(buyer, between(5, age - 1), [item, 'DELIVERED', random() < 0.12 ? 2 : 1]);
      if (random() < 0.12) continue; // herkes değerlendirmez
      const dice = random();
      const rating = dice < 0.62 ? 5 : dice < 0.87 ? 4 : dice < 0.95 ? 3 : dice < 0.98 ? 2 : 1;
      const photo = rating >= 4 && random() < 0.14 && photoReviews < 16;
      if (photo) photoReviews++;
      await review(p!, rating, {
        photo,
        reply: random() < (rating < 3 ? 0.8 : 0.25),
        ...(rating >= 4 && !photo && random() < 0.15 && { comment: null }),
      });
    }
  }

  // Ayşe alıcı: Siparişlerim'in her sekmesi ve her durum
  await order(uye, 0.12, [by('monitor-masa'), 'PLACED']);
  await order(uye, 1.2, [by('gozluk-altin'), 'PREPARING']);
  await order(uye, 2.4, [by('caydanlik'), 'SHIPPED'], [by('vazo-uclu'), 'PREPARING']);
  await order(uye, 4, [by('sirt-siyah'), 'DELIVERED']); // değerlendirme bekliyor
  await order(uye, 11, [by('kulaklik-siyah'), 'DELIVERED']); // değerlendirme bekliyor
  await order(uye, 4.4, [by('gomlek-mavi'), 'RETURN_REQUESTED']);
  await order(uye, 6.3, [by('kulaklik-katlanir'), 'DISPUTE_OPEN']);
  await order(uye, 15, [by('spor-beyaz'), 'RETURNED']);
  await order(uye, 19, [by('badminton'), 'CANCELLED_BY_SELLER']);
  await order(uye, 23, [by('trenckot'), 'CANCELLED_BY_BUYER']);
  await order(uye, 27, [by('dambil-mat'), 'DISPUTE_BUYER']);
  // Birden çok ürünlü paketler: ürün seçerek iade, iadenin adımları, bir kısmı iade edilen ve ulaşmayan paket
  await order(uye, 4.6, [[by('canta-gri'), by('gozluk-altin'), by('sirt-siyah')], 'DELIVERED']);
  await order(uye, 5.7, [[by('bluz-lacivert'), by('trenckot')], 'RETURN_APPROVED']);
  await order(uye, 7.5, [by('kulaklik-kirmizi'), 'RETURN_SHIPPED']);
  await order(uye, 16, [by('oyuncak-halka'), 'PART_RETURNED', 3]);
  await order(uye, 7.4, [by('saat-spor'), 'MISSING']);
  for (const [photo, days, rating, photoToo] of [
    ['moka-pot', 14, 5, true],
    ['vazo-gri', 21, 4, false],
    ['ayicik-atki', 26, 5, false],
    ['canta-gri', 30, 3, false],
  ] as const) {
    const [p] = await order(uye, days, [by(photo), 'DELIVERED']);
    await review(p!, rating, { photo: photoToo, reply: rating !== 4 });
  }

  // Ayşe satıcı: Satışlarım'ın her sekmesi
  const [b1, b2, b3, b4, b5, b6, b7, b8] = buyers as [Person, Person, Person, Person, Person, Person, Person, Person];
  await order(b1, 0.05, [by('kazak-triko'), 'PLACED', 2]);
  await order(b2, 0.4, [by('canta-deri'), 'PLACED']);
  await order(b3, 1.1, [by('gozluk-yuvarlak'), 'PREPARING']);
  await order(b4, 2.2, [by('vazo-krem'), 'SHIPPED']);
  await order(b5, 3.1, [by('oyuncak-gokkusagi'), 'SHIPPED']);
  await order(b6, 4.3, [by('kazak-triko'), 'RETURN_REQUESTED']);
  await order(b7, 9, [by('canta-deri'), 'CANCELLED_BY_BUYER']);
  await order(b8, 6.2, [by('gozluk-yuvarlak'), 'DISPUTE_OPEN']);
  await order(b3, 5.6, [by('gozluk-yuvarlak'), 'RETURN_APPROVED']);
  await order(b1, 7.2, [[by('kazak-triko'), by('canta-deri')], 'RETURN_SHIPPED']);
  await order(b5, 7.3, [by('oyuncak-gokkusagi'), 'MISSING']);
  // Mehmet: satışları ve siparişleri
  await order(b1, 0.3, [by('kettlebell'), 'PLACED']);
  await order(b2, 2.1, [by('vazo-halka'), 'SHIPPED']);
  await order(uye2, 1.4, [by('kazak-triko'), 'PREPARING']);
  const [toUye2] = await order(uye2, 12, [by('caydanlik'), 'DELIVERED']);
  await review(toUye2!, 5);

  // Yönetim › Siparişler: gecikenler, askıdaki satıcı, itirazlar, Sepotto'nun iptali
  const today = istanbulDay(new Date());
  const isBefore = (a: CalendarDay, b: CalendarDay) => dbDay(a) < dbDay(b);
  // Kargolama günü geçmiş ama kendiliğinden iptal günü en az iki iş günü sonra olan en yeni sipariş
  let late = 4;
  while (late < 12) {
    const { shipBy } = shippingSchedule(date(NOW - late * DAY));
    if (isBefore(shipBy, today) && isBefore(addBusinessDays(today, 1), autoCancelDay(shipBy))) break;
    late++;
  }
  if (late === 12) late = 5;
  const [lateOne] = await order(b3, late, [by('laptop-ahsap'), 'PLACED']).then(() => order(b5, late, [by('bluz-lacivert'), 'PLACED']));
  await order(b6, late, [by('monitor-genis'), 'PREPARING']);
  const [blocked] = await order(b4, 2, [hidden, 'PLACED']);
  const [disputed] = await order(b7, 6.4, [by('cizme-siyah'), 'DISPUTE_OPEN']);
  await order(b8, 18, [by('saat-mint'), 'DISPUTE_SELLER']);
  await order(b2, 8.4, [by('tablet-siyah'), 'MISSING_DISPUTE']);
  await order(b6, 7.6, [by('bot-kahve'), 'RETURN_PROBLEM']);
  await order(b2, 13, [by('oyuncak-blok'), 'CANCELLED_BY_PLATFORM']);
  await order(b1, 10, [by('bisiklet-renkli'), 'RETURNED']);

  await prisma.orderNote.createMany({
    data: [
      {
        orderId: lateOne!.orderId,
        authorId: moderator.id,
        text: 'Satıcıya mesajla hatırlatıldı, bugün kargoya vereceğini yazdı.',
        createdAt: date(NOW - 5 * HOUR),
      },
      {
        orderId: disputed!.orderId,
        authorId: admin.id,
        text: 'Alıcının fotoğrafları istendi. Dikişte açılma görünüyor.',
        createdAt: date(NOW - 8 * HOUR),
      },
      {
        orderId: disputed!.orderId,
        authorId: moderator.id,
        text: 'Satıcının önceki siparişlerinde benzer bir şikâyet yok.',
        createdAt: date(NOW - 3 * HOUR),
      },
      {
        orderId: blocked!.orderId,
        authorId: admin.id,
        text: 'Satıcı askıda. Süre dolmadan dönüş olmazsa paket iptal edilecek.',
        createdAt: date(NOW - 2 * HOUR),
      },
    ],
  });

  // Moderatörün kaldırdığı değerlendirme
  const [rude] = await order(b8, 17, [by('sirt-siyah'), 'DELIVERED']);
  await review(rude!, 1, {
    comment: 'Berbat bir satıcı, sakın almayın, bunlar hep böyle insanlar.',
    removed: 'Satıcıya hakaret içeriyor.',
  });

  // ── Sorular ──
  const questions: Prisma.ListingQuestionCreateManyInput[] = [];
  const ask = (item: Goods, asker: Person, [text, answer]: readonly [string, string | null], daysAgo: number) => {
    const id = next('question');
    const at = Math.max(item.published + HOUR, NOW - daysAgo * DAY);
    const answeredAt = answer ? Math.min(NOW - 60_000, at + between(0.5, 14) * HOUR) : null;
    questions.push({
      id,
      listingId: item.id,
      askerId: asker.id,
      text,
      answer,
      status: answer ? 'ANSWERED' : 'PENDING',
      createdAt: date(at),
      answeredAt: answeredAt ? date(answeredAt) : null,
    });
    notify(item.owner, 'QUESTION_RECEIVED', item.title, id, at);
    if (answeredAt) notify(asker, 'QUESTION_ANSWERED', item.title, id, answeredAt);
    return id;
  };
  for (const item of goods) {
    if (item.photo === 'kazak-triko' || random() < 0.4) continue;
    const pool = shuffle(questionsFor(item.category, item.condition));
    const askers = shuffle(buyers);
    for (let i = 0; i < whole(1, 4); i++)
      ask(item, askers[i]!, pool[i]!, between(0.3, Math.max(0.4, Math.min(40, (NOW - item.published) / DAY))));
  }
  // Ayşe'nin cevapladığı, cevaplayacağı ve sorduğu sorular
  for (const [i, qa] of questionsFor('Kadın Giyim', 'NEW').slice(0, 4).entries()) ask(by('kazak-triko'), buyers[12 + i]!, qa, 4 + i * 5);
  ask(by('kazak-triko'), b2, [OPEN_QUESTIONS[0]!, null], 0.1);
  ask(by('canta-deri'), b5, [OPEN_QUESTIONS[1]!, null], 0.5);
  ask(by('bisiklet-sepetli'), b7, [OPEN_QUESTIONS[2]!, null], 0.9);
  ask(by('kanepe-gri'), uye, questionsFor('Mobilya', 'NEW')[1]!, 3);
  ask(by('telefon-yesil'), uye, questionsFor('Telefon', 'NEW')[0]!, 6);
  ask(by('cizme-siyah'), uye, questionsFor('Ayakkabı', 'NEW')[0]!, 1.1);
  ask(by('tenis-raketi'), uye, ['Raketin ağırlığı kaç gram, sap kalınlığı nedir?', null], 0.3);
  await prisma.listingQuestion.createMany({ data: questions });
  const rudeQuestion = next('question');
  await prisma.listingQuestion.create({
    data: {
      id: rudeQuestion,
      listingId: by('camasir-makinesi').id,
      askerId: b8.id,
      text: 'Bu fiyata bunu alan gerçekten saf olmalı, utanmıyor musunuz?',
      status: 'REMOVED',
      removedAt: date(NOW - 2 * DAY),
      removedById: moderator.id,
      removeReason: 'Hakaret içeriyor.',
      createdAt: date(NOW - 2.3 * DAY),
    },
  });
  audit(moderator, 'question.remove', 'ListingQuestion', rudeQuestion, 'Hakaret içeriyor.', NOW - 2 * DAY, {
    listingNumber: by('camasir-makinesi').number,
    previousStatus: 'PENDING',
    question: 'Bu fiyata bunu alan gerçekten saf olmalı, utanmıyor musunuz?',
    answer: null,
  });

  // ── Mesajlar ──
  let conversations = 0;
  async function chat(
    item: Goods,
    buyer: Person,
    lines: readonly (readonly ['A' | 'S', string])[],
    hoursAgo: number,
    unread = 0,
  ): Promise<string> {
    const id = next('conversation');
    const last = NOW - hoursAgo * HOUR;
    const times = lines.map((_, i) => Math.max(item.published + 60_000 * (i + 1), last - (lines.length - 1 - i) * 11 * 60_000));
    await prisma.conversation.create({
      data: {
        id,
        listingId: item.id,
        buyerId: buyer.id,
        sellerId: item.owner.id,
        createdAt: date(times[0]!),
        lastMessageAt: date(times.at(-1)!),
        messages: {
          createMany: {
            data: lines.map(([who, body], i) => ({
              senderId: who === 'A' ? buyer.id : item.owner.id,
              body,
              clientMessageId: randomUUID(),
              createdAt: date(times[i]!),
              readAt: i >= lines.length - unread ? null : date(times[i]! + 5 * 60_000),
            })),
          },
        },
      },
    });
    if (unread > 0) notify(lines.at(-1)![0] === 'A' ? item.owner : buyer, 'NEW_MESSAGE', item.title, id, times.at(-1)!, unread);
    conversations++;
    return id;
  }
  const asBuyer = CHATS[0]!;
  await chat(by('monitor-masa'), uye, asBuyer, 1.5, 1);
  await chat(by('gomlek-uclu'), uye, CHATS[1]!, 26);
  await chat(by('moka-pot'), uye, CHATS[2]!, 24 * 9);
  await chat(by('telefon-renkli'), uye, CHATS[3]!, 5, 1);
  await chat(by('caydanlik'), uye, CHATS[5]!, 24 * 1.2);
  await chat(by('kazak-triko'), b1, CHATS[1]!.slice(0, 3), 0.6, 1);
  await chat(by('kaban-tuvit'), b4, CHATS[4]!, 7, 1);
  await chat(by('bisiklet-sepetli'), b7, CHATS[3]!, 24 * 2);
  await chat(by('canta-deri'), b2, CHATS[2]!, 24 * 5);
  await chat(by('laptop-ahsap'), b3, CHATS[4]!, 3, 1);
  await chat(by('cadir-yesil'), uye, CHATS[4]!.slice(0, 2), 24 * 3);
  const scam = await chat(by('tablet-stand'), b5, BAD_CHAT, 10);

  // ── Favori, sepet, engel, adres, hesap hareketleri ──
  const favorite = (p: Person, item: Goods, daysAgo: number, wasPrice = item.price) => ({
    userId: p.id,
    listingId: item.id,
    priceAtAdd: money(wasPrice),
    titleAtAdd: item.title,
    createdAt: date(Math.max(item.published + HOUR, NOW - daysAgo * DAY)),
  });
  const dropped = [by('berjer-taba'), by('saat-gumus'), by('monitor-genis')];
  const others = goods.filter((g) => g.owner !== uye && !dropped.includes(g));
  await prisma.favorite.createMany({
    data: [
      ...dropped.map((g, i) => favorite(uye, g, 9 + i, Math.round((g.price * 1.15) / 10) * 10)),
      ...shuffle(others)
        .slice(0, 11)
        .map((g, i) => favorite(uye, g, i + 0.5)),
      ...shuffle(goods.filter((g) => g.owner !== uye2))
        .slice(0, 8)
        .map((g, i) => favorite(uye2, g, i + 1)),
      ...buyers.flatMap((b) =>
        shuffle(goods)
          .slice(0, whole(2, 7))
          .map((g) => favorite(b, g, between(1, 20))),
      ),
    ],
    skipDuplicates: true,
  });
  for (const [i, g] of dropped.entries()) notify(uye, 'PRICE_DROPPED', g.title, g.id, NOW - (i * 1.4 + 0.2) * DAY);
  await prisma.cartItem.createMany({
    data: [by('vazo-gri'), by('oyuncak-halka'), by('gozluk-altin')].map((g, i) => ({
      userId: uye.id,
      listingId: g.id,
      quantity: i === 1 ? 2 : 1,
      priceAtAdd: money(g.price),
      titleAtAdd: g.title,
    })),
    skipDuplicates: true,
  });
  await prisma.block.createMany({
    data: [{ blockerId: uye.id, blockedId: buyers[20]!.id, createdAt: date(NOW - 12 * DAY) }],
    skipDuplicates: true,
  });
  const hasDefault = (await prisma.address.count({ where: { userId: uye.id, isDefault: true } })) > 0;
  const addressRow = (title: string, city: string, district: string, neighborhood: string, line: string, isDefault = false) => ({
    id: next('misc'),
    userId: uye.id,
    title,
    fullName: `${uye.firstName} ${uye.lastName}`,
    phone: '05000000000',
    city,
    district,
    neighborhood,
    line,
    isDefault,
  });
  await prisma.address.createMany({
    data: [
      addressRow('Ev', 'İstanbul', 'Kadıköy', 'Caferağa Mahallesi', 'Moda Caddesi No: 14 Daire: 6', !hasDefault),
      addressRow('İş', 'İstanbul', 'Şişli', 'Esentepe Mahallesi', 'Büyükdere Caddesi No: 102 Kat: 4'),
      addressRow('Annemler', 'Bursa', 'Nilüfer', 'Ataevler Mahallesi', 'Lale Sokak No: 9 Daire: 2'),
    ],
  });
  // Satıcılar: iade edilen ürünün gönderileceği adres
  const sellerIds = [uye2, ...sellers].map((p) => p.id);
  const hasAddress = new Set((await prisma.address.findMany({ where: { userId: { in: sellerIds } }, select: { userId: true } })).map((a) => a.userId));
  await prisma.address.createMany({
    data: [uye2, ...sellers].filter((p) => !hasAddress.has(p.id)).map((p) => ({ id: next('misc'), userId: p.id, ...addressOf(p), isDefault: true })),
  });
  await prisma.accountEvent.createMany({
    data: (
      [
        ['NEW_DEVICE_LOGIN', 'Chrome, Windows', 40],
        ['PASSWORD_CHANGED', 'Chrome, Windows', 33],
        ['LOGIN', 'Safari, iPhone', 21],
        ['OTHER_SESSIONS_CLOSED', 'Chrome, Windows', 20],
        ['DATA_EXPORTED', 'Chrome, Windows', 8],
        ['LOGIN', 'Chrome, Windows', 1.5],
      ] as const
    ).map(([type, device, days]) => ({
      id: next('misc'),
      userId: uye.id,
      type,
      device,
      count: type === 'OTHER_SESSIONS_CLOSED' ? 2 : null,
      createdAt: date(NOW - days * DAY),
    })),
  });

  // İlan kararlarının bildirimleri
  const own = await prisma.listing.findMany({
    where: { createKey: demoRange('listing'), ownerId: { in: [uye.id, uye2.id] }, status: { in: ['PUBLISHED', 'REJECTED', 'REMOVED'] } },
    select: { id: true, title: true, status: true, ownerId: true, publishedAt: true, updatedAt: true },
  });
  for (const l of own) {
    const to = l.ownerId === uye.id ? uye : uye2;
    const type = l.status === 'PUBLISHED' ? 'LISTING_APPROVED' : l.status === 'REJECTED' ? 'LISTING_REJECTED' : 'LISTING_REMOVED';
    const at = (l.status === 'PUBLISHED' ? l.publishedAt! : l.updatedAt).getTime();
    if (NOW - at < 60 * DAY) notify(to, type, l.title, l.id, at);
  }

  // ── Şikâyetler ──
  const reports: Prisma.ReportCreateManyInput[] = [];
  const report = (
    item: Goods,
    who: Person[],
    reason: Prisma.ReportCreateManyInput['reason'],
    description: string | null,
    hoursAgo: number,
    closed?: string,
  ) => {
    for (const [i, reporter] of who.entries()) {
      const at = Math.max(item.published + HOUR, NOW - (hoursAgo + i * 2.5) * HOUR);
      const resolvedAt = Math.min(NOW - 60_000, at + 9 * HOUR);
      reports.push({
        id: next('report'),
        targetType: 'LISTING',
        listingId: item.id,
        reporterId: reporter.id,
        reportedUserId: item.owner.id,
        reason,
        description: i === 0 ? description : null,
        createdAt: date(at),
        ...(closed && { status: 'CLOSED' as const, resolution: closed, resolvedById: moderator.id, resolvedAt: date(resolvedAt) }),
      });
      if (closed) {
        notify(reporter, 'REPORT_RESOLVED', item.title, null, resolvedAt);
        if (i === 0)
          audit(moderator, 'report.close', 'report', item.id, closed, resolvedAt, {
            type: 'LISTING',
            reports: who.length,
            listing: { number: item.number, title: item.title },
            person: personView(item.owner),
          });
      }
    }
  };
  report(
    by('saat-gumus'),
    [b1, b6, buyers[9]!, buyers[12]!],
    'COUNTERFEIT',
    'Kutusundaki yazı tipi farklı, orijinal olduğunu sanmıyorum.',
    3,
  );
  report(by('tablet-beyaz'), [b2, buyers[14]!], 'MISLEADING', 'Açıklamada pili iyi yazıyor ama soruma cevap vermedi.', 11);
  report(by('ceket-deri'), [buyers[10]!], 'MISLEADING', 'Hakiki deri deniyor, fotoğraftan suni deri gibi duruyor.', 20);
  report(by('kitap-antika'), [uye], 'OTHER', 'Aynı fotoğrafı başka bir ilanda da gördüm, incelenmesini isterim.', 30);
  report(by('telefon-masa'), [uye, buyers[11]!], 'DUPLICATE', null, 24 * 6, 'İlanlar farklı ürünlere ait, kurallara uygun bulundu.');
  report(by('sirt-kamp'), [buyers[13]!], 'INAPPROPRIATE', null, 24 * 9, 'İlanda kurallara aykırı bir içerik bulunmadı.');
  const angry = reviewed.find(
    (r) => r.rating <= 3 && r.placed.item.owner !== uye && r.placed.item.owner !== uye2 && r.placed.buyer !== uye,
  );
  if (angry) {
    const { item, buyer } = angry.placed;
    reports.push({
      id: next('report'),
      targetType: 'REVIEW',
      listingId: item.id,
      reviewId: angry.id,
      reporterId: item.owner.id,
      reportedUserId: buyer.id,
      reason: 'MISLEADING',
      description: 'Ürün sorunsuz teslim edildi, yorum gerçeği yansıtmıyor.',
      createdAt: date(NOW - 6 * HOUR),
    });
  }
  const scamItem = by('tablet-stand');
  reports.push({
    id: next('report'),
    targetType: 'CONVERSATION',
    listingId: scamItem.id,
    conversationId: scam,
    reporterId: b5.id,
    reportedUserId: scamItem.owner.id,
    reason: 'OFF_PLATFORM',
    description: 'Site dışından para göndermemi istedi.',
    createdAt: date(NOW - 9 * HOUR),
  });
  await prisma.report.createMany({ data: reports });

  // ── Hesaplar: askı, dondurma, silme talebi ──
  for (const [p, reason, days] of [
    [buyers[21]!, 'Birden çok üyeye hakaret içeren mesaj gönderdi.', 4],
    [hidden.owner, 'Siparişlere yanıt vermiyor, şikâyetler inceleniyor.', 1],
  ] as const) {
    await prisma.user.update({ where: { id: p.id }, data: { status: 'SUSPENDED', statusReason: reason } });
    audit(admin, 'user.suspend', 'user', p.id, reason, NOW - days * DAY, {
      fromStatus: 'ACTIVE',
      toStatus: 'SUSPENDED',
      target: actorView(p),
      sessionsClosed: 1,
    });
  }
  const frozen: [Person, number, string | null][] = [
    [buyers[22]!, 1, 'Artık kullanmıyorum, hesabımın silinmesini istiyorum.'],
    [buyers[23]!, 6, null],
  ];
  for (const [p, days, note] of frozen) {
    await prisma.user.update({ where: { id: p.id }, data: { status: 'FROZEN', frozenAt: date(NOW - days * DAY) } });
    if (note)
      await prisma.accountRequest.create({
        data: { id: next('misc'), userId: p.id, type: 'DELETE', note, createdAt: date(NOW - days * DAY) },
      });
  }

  // ── Ekip: roller, ek yetki, yetki istekleri ──
  const createRole = async (name: string, description: string, permissions: Permission[], daysAgo: number) => {
    const nameKey = foldForSearch(name);
    const same = await prisma.staffRole.findUnique({ where: { nameKey }, select: { id: true } });
    if (same) return same.id;
    const id = next('misc');
    await prisma.staffRole.create({ data: { id, name, nameKey, description, permissions, createdAt: date(NOW - daysAgo * DAY) } });
    audit(admin, 'role.create', 'role', id, null, NOW - daysAgo * DAY, { name, permissions });
    return id;
  };
  const support = await createRole(
    'Destek',
    'Siparişler, üyeler ve itirazlar',
    ['order.view', 'order.note', 'order.dispute', 'user.view', 'report.view'],
    45,
  );
  const catalogRole = await createRole(
    'Kategori Sorumlusu',
    'Kategoriler ve ilan inceleme',
    ['category.view', 'category.edit', 'listing.view', 'listing.review'],
    38,
  );
  const [t1, t2] = team as [Person, Person];
  for (const [p, roleId, roleName, days] of [
    [t1, support, 'Destek', 44],
    [t2, catalogRole, 'Kategori Sorumlusu', 37],
  ] as const) {
    await prisma.user.update({ where: { id: p.id }, data: { role: 'MODERATOR', staffRoleId: roleId } });
    audit(admin, 'user.role', 'user', p.id, 'Ekibe katıldı.', NOW - days * DAY, {
      fromRole: 'MEMBER',
      toRole: 'MODERATOR',
      toStaffRole: roleName,
      target: actorView(p),
    });
  }
  const grant = (p: Person, permission: Permission, reason: string, days: number, until: number | null, ended?: number) => {
    audit(admin, 'permission.grant', 'user', p.id, reason, NOW - days * DAY, {
      target: actorView(p),
      grants: [
        {
          permission,
          until: until
            ? date(NOW + until * DAY)
                .toISOString()
                .slice(0, 10)
            : null,
        },
      ],
    });
    if (ended)
      audit(admin, 'permission.revoke', 'user', p.id, 'İş tamamlandı.', NOW - ended * DAY, {
        target: actorView(p),
        permissions: [permission],
      });
    return {
      id: next('misc'),
      userId: p.id,
      permission,
      reason,
      grantedById: admin.id,
      grantedAt: date(NOW - days * DAY),
      expiresAt: until ? date(NOW + until * DAY) : null,
      endedAt: ended ? date(NOW - ended * DAY) : null,
      endedById: ended ? admin.id : null,
    };
  };
  await prisma.userPermission.createMany({
    data: [
      grant(moderator, 'statistics.view', 'Yıl sonu raporu hazırlanıyor.', 5, 20),
      grant(t1, 'review.remove', 'Yoğun dönemde yorumlara destek.', 3, null),
      grant(t2, 'category.installments', 'Taksit sınırları güncellendi.', 25, null, 18),
    ],
  });
  await prisma.permissionRequest.createMany({
    data: [
      {
        id: next('misc'),
        userId: t1.id,
        permissions: ['order.cancel'],
        reason: 'Geciken siparişlerde alıcı bekliyor, iptali ben yapabileyim.',
        createdAt: date(NOW - 4 * HOUR),
      },
      {
        id: next('misc'),
        userId: t2.id,
        permissions: ['statistics.view'],
        reason: 'Hangi kategoride az ilan olduğunu görmek istiyorum.',
        createdAt: date(NOW - 26 * HOUR),
      },
      {
        id: next('misc'),
        userId: t2.id,
        permissions: ['audit.view'],
        reason: 'Eski kararlara bakmak için.',
        status: 'REJECTED',
        decidedById: admin.id,
        decidedAt: date(NOW - 11 * DAY),
        decisionReason: 'Bu iş için gerekli değil.',
        createdAt: date(NOW - 12 * DAY),
      },
    ],
  });
  audit(admin, 'permission.request-reject', 'user', t2.id, 'Bu iş için gerekli değil.', NOW - 11 * DAY, {
    target: actorView(t2),
    permissions: ['audit.view'],
  });

  await prisma.notification.createMany({ data: notifications });
  await prisma.auditLog.createMany({ data: audits });
  const count = (k: string) => counters.get(k) ?? 0;
  return `Hareketler kuruldu: ${count('order')} sipariş, ${count('review')} değerlendirme, ${count('question')} soru, ${conversations} konuşma, ${count('report')} şikâyet, ${count('notification')} bildirim.`;
}
