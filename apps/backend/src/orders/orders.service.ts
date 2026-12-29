import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  APPROVED_TEST_LAST4,
  DELIVERY_BUSINESS_DAYS,
  LEGAL_VERSION,
  TEST_CARDS,
  addBusinessDays,
  cartInstallments,
  effectiveMaxInstallments,
  packageShipping,
  shippingSchedule,
  type AddressSnapshot,
  type CardBrand,
  type OrderDetail,
  type PlaceOrderData,
  type PlaceOrderResponse,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from '../listings/listing-visibility.js';
import { PHOTO_ORDER } from '../listings/listings.service.js';
import { Mailer } from '../mail/mailer-base.js';
import { BackgroundJobs } from '../common/background-jobs.js';
import { PACKAGE_CORE_SELECT, dbDay, isoDay, packageCoreView, paidShares, sellerDisplayName } from './package-view.js';
import { OrderSweeper } from './order-sweeper.service.js';
import { cartContentKey } from '../cart/cart-key.js';
import { notify, preferenceOf } from '../notifications/notify.js';
import { packageSubject } from './package-workflow.js';

/** Sipariş anında okunan ilan alanları (kilitlendikten SONRA okunur: stok ve fiyat güncel) */
const LINE_SELECT = {
  quantity: true,
  listing: {
    select: {
      ...PUBLIC_VISIBILITY_SELECT,
      category: {
        select: {
          isActive: true,
          maxInstallments: true,
          parent: { select: { isActive: true, maxInstallments: true } },
        },
      },
      id: true,
      number: true,
      ownerId: true,
      title: true,
      price: true,
      currency: true,
      condition: true,
      stock: true,
      shippingPayer: true,
      shippingFee: true,
      photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } },
    },
  },
} satisfies Prisma.CartItemSelect;

type Line = Prisma.CartItemGetPayload<{ select: typeof LINE_SELECT }>;

async function cartSellers(tx: Prisma.TransactionClient, userId: string): Promise<string[]> {
  const rows = await tx.cartItem.findMany({ where: { userId }, select: { listing: { select: { ownerId: true } } } });
  return rows.map((r) => r.listing.ownerId);
}

const kurus = (d: Prisma.Decimal | null) => (d === null ? 0 : Math.round(d.toNumber() * 100));
const money = (k: number) => (k / 100).toFixed(2);

/**
 * Sipariş (karar #84). GERÇEK ÖDEME YOKTUR: kart numarası sunucuya gelmez; gelen son 4 hane yalnız onaylanan test
 * kartlarından biri olabilir. Sipariş tek işlemdir: kullanıcı, satıcılar ve sepetteki ilanlar kilitlenir (`FOR UPDATE`), fiyat, adet ve
 * stok kilitten SONRA okunur, toplam burada hesaplanır; istemcinin gördüğü toplamdan farklıysa sipariş oluşmaz. Aynı son ürüne
 * aynı anda gelen iki siparişten ikincisi güncel stoğu görür (toplam değişti ya da sepet boş).
 */
@Injectable()
export class OrdersService {
  private readonly jobs = new BackgroundJobs(new Logger('Orders'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly sweeper: OrderSweeper,
  ) {}

  /** Testler için: arka planda süren e-postaların bitmesini bekler */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  async place(user: AuthUser, input: PlaceOrderData): Promise<PlaceOrderResponse> {
    if (input.legalVersion !== LEGAL_VERSION) {
      throw new ApiException(409, 'LEGAL_OUTDATED', 'Sözleşme metinleri güncellendi. Sayfayı yenileyip güncel metni onaylayın.');
    }
    const testCard = TEST_CARDS.find((c) => c.result === 'APPROVED' && c.number.endsWith(input.card.last4));
    if (!APPROVED_TEST_LAST4.includes(input.card.last4) || !testCard || testCard.brand !== input.card.brand) {
      throw new ApiException(422, 'CARD_NOT_ALLOWED', 'Bu tanıtım sitesinde yalnız test kartları geçer.');
    }

    const placed = await this.prisma.$transaction(async (tx) => {
      // Alıcı ve sepetteki satıcılar kimlik sırasıyla kilitlenir (iki kişi aynı anda birbirinden alırken kilitlenme olmasın). Satıcının
      // paylaşımlı kilidi, sipariş oluşurken hesabını dondurmasını ya da askıya alınmasını bekletir: o işlem yeni paketi görür.
      const sellers = await cartSellers(tx, user.id);
      const locked = new Set([user.id, ...sellers]);
      for (const id of [...locked].sort()) {
        if (id === user.id) {
          const [me] = await tx.$queryRaw<{ status: string }[]>`SELECT "status"::text AS status FROM "User" WHERE "id" = ${id}::uuid FOR UPDATE`;
          // Oturum denetiminden sonra hesap donduruldu ya da askıya alındıysa sipariş olmaz (karar #96)
          if (me?.status !== 'ACTIVE') throw new ApiException(401, 'UNAUTHENTICATED', 'Oturum açmanız gerekiyor');
        } else await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${id}::uuid FOR SHARE`;
      }

      // Çift tıklama / yeniden deneme: aynı anahtarla verilmiş sipariş varsa o döner
      const done = await tx.order.findUnique({
        where: {
          buyerId_idempotencyKey: {
            buyerId: user.id,
            idempotencyKey: input.idempotencyKey,
          },
        },
        select: { number: true },
      });
      if (done) return { number: done.number, mail: null, sellerMails: [] };

      const shipping = await this.ownAddress(tx, user.id, input.addressId);
      const billing = input.billingAddressId ? await this.ownAddress(tx, user.id, input.billingAddressId) : shipping;

      // Sepetteki ilanları kilitle (hep aynı sırayla: iki sipariş birbirini beklerken kilitlenmesin), sonra güncel hâlini oku
      const ids = (
        await tx.cartItem.findMany({
          where: { userId: user.id },
          select: { listingId: true },
        })
      ).map((r) => r.listingId);
      if (ids.length) await tx.$queryRaw`SELECT 1 FROM "Listing" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR UPDATE`;
      const rows = await tx.cartItem.findMany({
        where: { userId: user.id },
        orderBy: [{ createdAt: 'asc' }, { listingId: 'asc' }],
        select: LINE_SELECT,
      });
      const lines = rows
        .filter((r) => buyable(r, user.id))
        .map((r) => ({
          row: r,
          l: r.listing,
          q: Math.min(r.quantity, r.listing.stock),
        }));
      if (!lines.length) throw new ApiException(409, 'CART_EMPTY', 'Sepetinizde satın alınabilecek ürün kalmadı.');

      // Kilitler alınırken sepete başka satıcının ürünü eklendiyse
      if (lines.some(({ l }) => !locked.has(l.ownerId))) {
        throw new ApiException(409, 'ORDER_TOTAL_CHANGED', 'Sepetiniz değişti. Güncel sepeti kontrol edip yeniden onaylayın.');
      }

      const bySeller = new Map<string, typeof lines>();
      for (const x of lines) bySeller.set(x.l.ownerId, [...(bySeller.get(x.l.ownerId) ?? []), x]);
      const feeOf = (l: Line['listing']) => (l.shippingPayer === 'BUYER' ? kurus(l.shippingFee) : 0);
      // Satıcının ürünleri tek pakette gider: kargo paket başına bir kez, en yüksek ücret (karar #126)
      const shipOf = new Map([...bySeller].map(([sellerId, xs]) => [sellerId, packageShipping(xs.map(({ l }) => feeOf(l)))]));
      const items = lines.reduce((sum, { l, q }) => sum + kurus(l.price) * q, 0);
      const ship = [...shipOf.values()].reduce((sum, fee) => sum + fee, 0);
      const total = items + ship;
      // Ekrandaki sepetle aynı içerik mi: toplam tutsa da ürün, adet, fiyat ya da kargo değiştiyse sipariş yok
      const key = cartContentKey(
        lines.map(({ l, q }) => ({
          listingNo: l.number,
          quantity: q,
          unitKurus: kurus(l.price),
          shippingKurus: feeOf(l),
        })),
      );
      if (key !== input.cartKey) {
        throw new ApiException(
          409,
          'ORDER_TOTAL_CHANGED',
          'Sepetiniz ödeme sayfası açıldıktan sonra değişti. Güncel sepeti kontrol edip yeniden onaylayın.',
        );
      }
      if (Math.round(input.expectedTotal * 100) !== total) {
        throw new ApiException(
          409,
          'ORDER_TOTAL_CHANGED',
          'Sepetinizdeki bir ürünün fiyatı ya da stoğu değişti. Yeni tutarı kontrol edip yeniden onaylayın.',
        );
      }

      const plan = cartInstallments(
        lines.map(({ l }) => ({
          condition: l.condition,
          maxInstallments: effectiveMaxInstallments(l.category?.maxInstallments, l.category?.parent?.maxInstallments),
        })),
        total / 100,
      ).options.find((o) => o.count === input.installments);
      if (!plan) throw new ApiException(409, 'INSTALLMENT_NOT_AVAILABLE', 'Bu taksit seçeneği sepetiniz için kullanılamıyor.');

      // Stok: kilitli satırda koşullu düşüm (ham SQL: ilanın içerik sürümü ve updatedAt değişmez, karar #73)
      for (const { l, q } of lines) {
        const n = await tx.$executeRaw`UPDATE "Listing" SET "stock" = "stock" - ${q} WHERE "id" = ${l.id}::uuid AND "stock" >= ${q}`;
        if (n !== 1) throw new ApiException(409, 'ORDER_TOTAL_CHANGED', 'Bir ürünün stoğu değişti. Sepetinizi kontrol edin.');
      }

      const now = new Date();
      const { shipBy } = shippingSchedule(now);

      const order = await tx.order.create({
        data: {
          number: await uniqueNumber(tx),
          buyerId: user.id,
          itemsTotal: money(items),
          shippingTotal: money(ship),
          total: money(total),
          installments: plan.count,
          installmentTotal: plan.total.toFixed(2),
          cardBrand: input.card.brand,
          cardBank: input.card.bank,
          cardLast4: input.card.last4,
          shippingAddress: shipping,
          billingAddress: billing,
          invoice: input.corporate ?? undefined,
          legalVersion: input.legalVersion,
          preInfoAcceptedAt: now,
          contractAcceptedAt: now,
          idempotencyKey: input.idempotencyKey,
          packages: {
            create: [...bySeller.entries()].map(([sellerId, xs]) => {
              // Paketin kargosu hangi üründen geldiyse o satıra yazılır: satırların toplamı paketinkine eşit kalır
              const feeLine = xs.find(({ l }) => feeOf(l) === shipOf.get(sellerId))?.l.id;
              return {
              sellerId,
              itemsTotal: money(xs.reduce((a, { l, q }) => a + kurus(l.price) * q, 0)),
              shippingFee: money(shipOf.get(sellerId) ?? 0),
              shipBy: new Date(Date.UTC(shipBy.year, shipBy.month - 1, shipBy.day)),
              // Paket geçmişinin ilk adımı
              events: { create: { action: 'PLACE', toStatus: 'PLACED', actor: 'BUYER', actorId: user.id, createdAt: now } },
              items: {
                create: xs.map(({ l, q }) => ({
                  listingId: l.id,
                  listingNo: l.number,
                  title: l.title,
                  condition: l.condition,
                  unitPrice: money(kurus(l.price)),
                  quantity: q,
                  shippingFee: money(l.id === feeLine ? feeOf(l) : 0),
                  coverPhotoId: l.photos[0]?.id ?? null,
                })),
              },
              };
            }),
          },
        },
        select: {
          number: true,
          packages: {
            select: {
              id: true,
              sellerId: true,
              seller: { select: { email: true, firstName: true } },
              items: { select: { title: true, quantity: true }, orderBy: { id: 'asc' } },
            },
          },
        },
      });

      // Karar #90: her satıcıya yeni sipariş bildirimi (aynı işlemde) ve e-postası (işlem bittikten sonra)
      for (const pkg of order.packages) {
        await notify(tx, { userId: pkg.sellerId, type: 'ORDER_RECEIVED', subject: packageSubject(pkg.items), targetId: pkg.id, at: now }, user.id);
      }
      // Karar #91: satıcı "Satışlarım" e-postalarını kapattıysa ayrıntılı sipariş e-postası da gitmez (bildirim yine düşer)
      const sellerMails = [];
      for (const pkg of order.packages) {
        if ((await preferenceOf(tx, pkg.sellerId, 'ORDER_RECEIVED')).email) {
          sellerMails.push({ packageId: pkg.id, mail: sellerOrderMail(pkg.seller, order.number, pkg.items) });
        }
      }

      // Satın alınan satırlar sepetten çıkar; satın alınamayanlar (tükenen, kapanan) yerinde kalır
      await tx.cartItem.deleteMany({
        where: {
          userId: user.id,
          listingId: { in: lines.map(({ l }) => l.id) },
        },
      });
      const mail = orderMail(user, order.number, {
        lines: lines.map(({ l, q }) => ({ title: l.title, quantity: q, amount: kurus(l.price) * q })),
        ship,
        total: plan.total,
        installments: plan.count,
        address: shipping,
        legalVersion: input.legalVersion,
      });
      return { number: order.number, mail, sellerMails };
    });
    // Sipariş onayı ve sözleşmelerin siparişe özel özeti e-postayla (yasal metinlerdeki söz; yalnız YENİ siparişte). Gönderim
    // siparişi bekletmez ve başarısızlığı siparişi geri almaz: arka planda, hata yalnız log'a.
    if (placed.mail) {
      const mail = placed.mail;
      this.jobs.run(() => this.mailer.send(mail), 'Sipariş e-postası gönderilemedi');
    }
    for (const { packageId, mail } of placed.sellerMails) {
      this.jobs.run(() => this.sendSellerMail(packageId, mail), 'Satıcıya sipariş e-postası gönderilemedi');
    }
    return { number: placed.number };
  }

  /** Gönderilemezse bildirimin "gitti" işareti geri alınır: `NotificationMailer` kısa e-postayla yeniden dener (karar #96) */
  private async sendSellerMail(packageId: string, mail: Parameters<Mailer['send']>[0]): Promise<void> {
    try {
      await this.mailer.send(mail);
    } catch (e) {
      await this.prisma.notification.updateMany({
        where: { type: 'ORDER_RECEIVED', targetId: packageId },
        data: { emailedAt: null, emailAttempts: 1 },
      });
      throw e;
    }
  }

  /** Yalnız alıcısı görür; başkasının siparişi ve olmayan numara aynı 404 */
  async detail(user: AuthUser, number: string): Promise<OrderDetail> {
    await this.sweeper.sweepIfDue();
    const o = await this.prisma.order.findFirst({
      where: { number, buyerId: user.id },
      select: {
        number: true,
        createdAt: true,
        itemsTotal: true,
        shippingTotal: true,
        total: true,
        installments: true,
        installmentTotal: true,
        cardBrand: true,
        cardBank: true,
        cardLast4: true,
        shippingAddress: true,
        billingAddress: true,
        invoice: true,
        packages: {
          orderBy: { createdAt: 'asc' },
          select: { ...PACKAGE_CORE_SELECT, seller: { select: { firstName: true, lastName: true, sellerHandle: true } } },
        },
      },
    });
    if (!o) throw new ApiException(404, 'ORDER_NOT_FOUND', 'Sipariş bulunamadı.');
    const shares = paidShares(o);
    return {
      number: o.number,
      createdAt: o.createdAt.toISOString(),
      itemsTotal: o.itemsTotal.toNumber(),
      shippingTotal: o.shippingTotal.toNumber(),
      total: o.total.toNumber(),
      installments: o.installments,
      installmentTotal: o.installmentTotal.toNumber(),
      card: {
        brand: (o.cardBrand as CardBrand | null) ?? null,
        bank: o.cardBank,
        last4: o.cardLast4,
      },
      shippingAddress: o.shippingAddress as unknown as AddressSnapshot,
      billingAddress: o.billingAddress as unknown as AddressSnapshot,
      invoice: (o.invoice as OrderDetail['invoice']) ?? null,
      packages: o.packages.map((p) => {
        const shipBy = dbDay(p.shipBy);
        return {
          ...packageCoreView(p, shares.get(p.id) ?? p.itemsTotal.toNumber() + p.shippingFee.toNumber(), true),
          seller: { handle: p.seller.sellerHandle, displayName: sellerDisplayName(p.seller) },
          deliveryFrom: isoDay(addBusinessDays(shipBy, DELIVERY_BUSINESS_DAYS.min)),
          deliveryTo: isoDay(addBusinessDays(shipBy, DELIVERY_BUSINESS_DAYS.max)),
        };
      }),
    };
  }

  /** Kullanıcının kendi adresinin kopyası; başkasınınki ya da olmayan: 404 */
  private async ownAddress(tx: Prisma.TransactionClient, userId: string, id: string): Promise<AddressSnapshot> {
    const a = await tx.address.findFirst({
      where: { id, userId },
      select: {
        title: true,
        fullName: true,
        phone: true,
        city: true,
        district: true,
        neighborhood: true,
        line: true,
      },
    });
    if (!a) throw new ApiException(404, 'ADDRESS_NOT_FOUND', 'Seçtiğiniz adres silinmiş. Adresinizi kontrol edip yeniden deneyin.');
    return a;
  }
}

/** Satın alınabilir: herkese açık, TL fiyatlı, stokta ve alıcının kendi ilanı değil */
function buyable(r: Line, buyerId: string): boolean {
  const l = r.listing;
  return isPubliclyVisible(l) && l.currency === 'TRY' && l.price !== null && l.stock > 0 && l.ownerId !== buyerId;
}

/** "SP-" + rastgele 8 hane (sıralı değil). Çakışma olasılığı çok düşük; yine de denetlenir. */
async function uniqueNumber(tx: Prisma.TransactionClient): Promise<string> {
  for (;;) {
    const n = `SP-${String(randomInt(10_000_000, 100_000_000))}`;
    if (
      !(await tx.order.findUnique({
        where: { number: n },
        select: { id: true },
      }))
    )
      return n;
  }
}

/** Sipariş onayı e-postası: düz metin; Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi'nin siparişe özel bilgileri ve sürümü */
/** Satıcıya yeni sipariş e-postası (karar #90): alıcının adresi ve ödeme bilgisi yazılmaz, ayrıntı Satışlarım'da */
function sellerOrderMail(seller: { email: string; firstName: string }, number: string, items: readonly { title: string; quantity: number }[]) {
  const web = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  return {
    to: seller.email,
    subject: `Yeni sipariş: ${number}`,
    text: [
      `Merhaba ${seller.firstName},`,
      '',
      `${number} numaralı yeni bir sipariş aldınız. Siparişi 3 iş günü içinde kargoya verin.`,
      '',
      ...items.map((i) => `- ${i.title} × ${i.quantity}`),
      '',
      `Satışlarım: ${web}/satislarim?sekme=tumu&q=${number}`,
      'Bu bir tanıtım sitesidir; gerçek ödeme alınmaz.',
    ].join('\n'),
  };
}

function orderMail(
  user: AuthUser,
  number: string,
  o: {
    lines: { title: string; quantity: number; amount: number }[];
    ship: number;
    total: number;
    installments: number;
    address: AddressSnapshot;
    legalVersion: string;
  },
) {
  const tlText = (k: number) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  const web = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  const a = o.address;
  return {
    to: user.email,
    subject: `Siparişiniz alındı: ${number}`,
    text: [
      `Merhaba ${user.firstName},`,
      '',
      `${number} numaralı siparişiniz alındı. Satıcılar siparişinizi 3 iş günü içinde kargoya verir.`,
      '',
      ...o.lines.map((l) => `- ${l.title} × ${l.quantity}: ${tlText(l.amount)}`),
      `Kargo: ${o.ship ? tlText(o.ship) : 'Ücretsiz'}`,
      `Toplam: ${tlText(Math.round(o.total * 100))}${o.installments > 1 ? ` (${o.installments} taksit)` : ''}`,
      '',
      `Teslimat: ${a.fullName}, ${a.neighborhood} ${a.line}, ${a.district} / ${a.city}`,
      '',
      `Onayladığınız Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi (sürüm ${o.legalVersion}) bu siparişin bilgileriyle geçerlidir:`,
      `${web}/on-bilgilendirme-formu`,
      `${web}/mesafeli-satis-sozlesmesi`,
      '',
      `Siparişiniz: ${web}/siparislerim/${number}`,
      'Bu bir tanıtım sitesidir; gerçek ödeme alınmaz.',
    ].join('\n'),
  };
}
