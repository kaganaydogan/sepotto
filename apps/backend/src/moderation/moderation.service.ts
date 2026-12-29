import { Injectable } from '@nestjs/common';
import {
  can,
  defaultListingSort,
  type AdminListingSort,
  ADMIN_LISTINGS_PAGE_SIZE,
  LISTING_AUDIT_ACTIONS,
  LISTING_STATUS_LABELS,
  LISTING_TRANSITIONS,
  MODERATION_ACTIONS,
  MODERATION_STATUSES,
  canTransition,
  cityByName,
  foldForSearch,
  type AdminListingDetail,
  type AdminListingListItem,
  type AdminListingListQuery,
  type AdminListingListResponse,
  type AdminListingSummary,
  type AdminNextPendingResponse,
  type BulkListingsInput,
  type BulkResult,
  type AttributeValue,
  type Currency,
  type ListingHistoryEntry,
  type ListingStatus,
  type ModerationAction,
  type NotificationType,
  type ModerationStatus,
  type OwnerPast,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { caseVariants, escapeLike, searchTerms } from '../common/like.js';
import { runBulk } from '../common/run-bulk.js';
import { betweenDays, dayStart } from '../common/istanbul-day.js';
import type { AuthUser } from '../auth/decorators.js';
import { CATEGORY_WRITE_LOCK } from '../categories/categories.service.js';
import { photoUrl } from '../listings/listings.service.js';
import { photoCounts } from '../listings/photo-counts.js';
import { isCategoryOpen } from '../listings/listing-visibility.js';
import { AUTO_RESOLUTIONS, resolveOpenReports } from '../reports/report-closing.js';
import { notify, notifyPriceDrop } from '../notifications/notify.js';

/** Moderatör kararında ilan sahibine giden bildirim */
const OWNER_NOTIFICATION = {
  APPROVE: 'LISTING_APPROVED',
  REJECT: 'LISTING_REJECTED',
  REMOVE: 'LISTING_REMOVED',
} as const satisfies Record<ModerationAction, NotificationType>;

/** İşlem geçmişinde ilan işlemlerinin hedef türü (AuditLog.targetType). */
const AUDIT_TARGET = 'listing';

/** Yönetimde yalnız bu durumlar görünür: taslak sahibinin özel çalışması (karar #40), silinen görünümden kalkmış. */
const VISIBLE: Prisma.ListingWhereInput = { status: { in: [...MODERATION_STATUSES] } };

/** Bu günlerde İLK kez onaya gelen ilanlar: Raporlar'daki "Yeni ilan" ile aynı kural (`StatisticsService`, karar #94) */
function submittedWhere(from: string | undefined, to: string | undefined): Prisma.ListingWhereInput {
  const createdAt = betweenDays(from, to);
  if (!createdAt) return {};
  return {
    statusHistory: {
      some: { toStatus: 'PENDING_REVIEW', createdAt },
      ...(from && { none: { toStatus: 'PENDING_REVIEW', createdAt: { lt: dayStart(from) } } }),
    },
  };
}

/** Satış koşulu (karar #69): fiyat TL, şehir 81 il listesinden. Onaya gönderme (checkListingForSubmit) ile aynı kural. */
const isSellable = (l: { currency: string; city: string | null }) => l.currency === 'TRY' && !!l.city && !!cityByName(l.city);

/** Reddi ve kaldırması olmayan satıcı */
const NO_PAST: OwnerPast = { rejected: 0, removed: 0 };

const PHOTO_ORDER: Prisma.ListingPhotoOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { id: 'asc' }];

/** Yanıta giren alanlar AÇIKÇA seçilir: sahibin parolası, oturumları, telefonu hiçbir zaman seçilmez. */
const OWNER_SELECT = { id: true, firstName: true, lastName: true, email: true, status: true, sellerHandle: true } satisfies Prisma.UserSelect;

const LIST_SELECT = {
  id: true,
  number: true,
  title: true,
  status: true,
  price: true,
  currency: true,
  condition: true,
  brand: true,
  city: true,
  updatedAt: true,
  category: { select: { name: true, parent: { select: { name: true } } } },
  photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } },
  owner: { select: OWNER_SELECT },
} satisfies Prisma.ListingSelect;

const DETAIL_SELECT = {
  id: true,
  number: true,
  status: true,
  statusReason: true,
  title: true,
  description: true,
  price: true,
  currency: true,
  condition: true,
  brand: true,
  city: true,
  shippingPayer: true,
  shippingFee: true,
  hasInvoice: true,
  warranty: true,
  stock: true,
  attributes: true,
  ownerId: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      isActive: true,
      parent: { select: { name: true, isActive: true } },
      // Pasife alınmış alanlar da: ilanda değeri varsa moderatör etiketini görebilsin
      fields: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { key: true, label: true } },
    },
  },
  photos: { orderBy: PHOTO_ORDER, select: { id: true, width: true, height: true, isCover: true } },
  owner: { select: { ...OWNER_SELECT, createdAt: true } },
  statusHistory: {
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, fromStatus: true, toStatus: true, actorId: true, reason: true, createdAt: true },
  },
} satisfies Prisma.ListingSelect;

/**
 * İşlem geçmişine (AuditLog) yazılan ek bilgi. Kişi adları ve ilan başlığı işlem anındaki hâliyle saklanır:
 * sonradan değişseler de kayıt "o gün kim, hangi ilana, ne yaptı" sorusuna doğru cevap verir.
 */
interface ListingAuditMetadata {
  fromStatus: ListingStatus;
  toStatus: ListingStatus;
  actor: { name: string; email: string };
  listing: { number: number; title: string };
  owner: { id: string; name: string; email: string };
}

/**
 * Yönetim › İlanlar ve İlan İnceleme (karar #41–#44). Yetki uçta (`listing.*`, karar #104).
 *
 * Güvenlik kuralları:
 * - Taslak ve silinmiş ilan yönetimde yoktur: liste, detay ve karar uçları 404 döner.
 * - Yetkili KENDİ ilanına karar veremez (çıkar çatışması) → 403.
 * - Karar, moderatörün incelediği SÜRÜME verilir (`version` = detaydaki updatedAt). İlan bu arada değiştiyse 409:
 *   görülmemiş bir içerik onaylanamaz. İki moderatör aynı anda karar verirse ikincisi 409 alır.
 * - Durum değişikliği, durum geçmişi ve işlem kaydı (AuditLog) tek transaction'dadır: biri olmazsa hiçbiri olmaz.
 */
@Injectable()
export class ModerationService {
  constructor(private readonly prisma: PrismaService) {}

  /** Liste: arama + durum sekmesi + sayfalama. Onay bekleyenler sıra gibi: ilk gönderilen en üstte. */
  async list(query: AdminListingListQuery): Promise<AdminListingListResponse> {
    const base: Prisma.ListingWhereInput = {
      AND: [
        VISIBLE,
        searchWhere(query.q),
        categoryWhere(query.categoryId),
        query.ownerId ? { ownerId: query.ownerId } : {},
        submittedWhere(query.from, query.to),
      ],
    };
    const where: Prisma.ListingWhereInput = query.status ? { AND: [base, { status: query.status }] } : base;
    const pageSize = ADMIN_LISTINGS_PAGE_SIZE;

    const [groups, rows] = await Promise.all([
      this.prisma.listing.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
      this.prisma.listing.findMany({
        where,
        select: LIST_SELECT,
        orderBy: listOrder(query.sirala ?? defaultListingSort(query.status)),
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const counts = Object.fromEntries(MODERATION_STATUSES.map((s) => [s, 0])) as Record<ModerationStatus, number>;
    for (const g of groups) if (isModerationStatus(g.status)) counts[g.status] = g._count._all;
    const total = query.status ? counts[query.status] : Object.values(counts).reduce((a, b) => a + b, 0);

    // Satıcının geçmişi (karar #75): sayfadaki bütün satıcılar için tek sorguda (satır başına sorgu yok)
    const [past, photos] = await Promise.all([
      this.ownerPast([...new Set(rows.map((r) => r.owner.id))]),
      photoCounts(this.prisma, rows.map((r) => r.id)),
    ]);
    return { items: rows.map((r) => toListItem(r, past.get(r.owner.id) ?? NO_PAST, photos.get(r.id) ?? 0)), total, page: query.page, pageSize, counts };
  }

  /**
   * Satıcıların geçmişi (karar #75): durum geçmişinden HİÇ reddedilmiş ve yayından kaldırılmış FARKLI ilan sayısı. İlanın bugünkü
   * durumuna bakılmaz: reddedilip düzeltilen ve yeniden gönderilen ya da sonradan silinen ilan da sayılır (tekrarlayan ihlal
   * gizlenmesin). Aynı ilan iki kez reddedildiyse bir kez sayılır. Tek sorgu; liste sayfasında en çok ADMIN_LISTINGS_PAGE_SIZE satıcı.
   */
  private async ownerPast(ownerIds: string[]): Promise<Map<string, OwnerPast>> {
    const out = new Map<string, OwnerPast>();
    if (!ownerIds.length) return out;
    const rows = await this.prisma.listingStatusHistory.findMany({
      where: { toStatus: { in: ['REJECTED', 'REMOVED'] }, listing: { ownerId: { in: ownerIds } } },
      distinct: ['listingId', 'toStatus'],
      select: { toStatus: true, listing: { select: { ownerId: true } } },
    });
    for (const h of rows) {
      const p = out.get(h.listing.ownerId) ?? { ...NO_PAST };
      if (h.toStatus === 'REJECTED') p.rejected++;
      else p.removed++;
      out.set(h.listing.ownerId, p);
    }
    return out;
  }

  /** Yönetim paneli sayacı, yan menü rozeti, bildirim zili. Liste ucuyla aynı koşullardan hesaplanır. */
  async summary(): Promise<AdminListingSummary> {
    const [pending, oldest, published] = await Promise.all([
      this.prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.listing.findFirst({
        where: { status: 'PENDING_REVIEW' },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        select: { updatedAt: true },
      }),
      this.prisma.listing.count({ where: { status: 'PUBLISHED' } }),
    ]);
    return { pending, oldestPendingAt: oldest?.updatedAt.toISOString() ?? null, published };
  }

  /** İnceleme ekranı: fotoğraflar, metin, kategori ve özel alanlar, sahip, durum geçmişi, yapılabilecek işlemler. */
  async detail(viewer: AuthUser, id: string): Promise<AdminListingDetail> {
    const row = await this.prisma.listing.findFirst({ where: { AND: [{ id }, VISIBLE] }, select: DETAIL_SELECT });
    if (!row) throw listingNotFound();

    // Durum geçmişindeki kişilerin adları (geçmiş tablosu yalnız kimlik tutar), sahibin ilan sayıları, kuyruk yeri
    const actorIds = [...new Set(row.statusHistory.map((h) => h.actorId))];
    const [actors, ownerGroups, queue, past] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, firstName: true, lastName: true } }),
      this.prisma.listing.groupBy({
        by: ['status'],
        where: { AND: [VISIBLE, { ownerId: row.ownerId }] },
        _count: { _all: true },
      }),
      row.status === 'PENDING_REVIEW' ? this.queuePosition(viewer.id, row.id, row.updatedAt) : null,
      this.ownerPast([row.ownerId]),
    ]);
    const listingCounts = Object.fromEntries(MODERATION_STATUSES.map((s) => [s, 0])) as Record<ModerationStatus, number>;
    for (const g of ownerGroups) if (isModerationStatus(g.status)) listingCounts[g.status] = g._count._all;
    const names = new Map(actors.map((a) => [a.id, `${a.firstName} ${a.lastName}`]));

    const isOwnListing = row.ownerId === viewer.id;
    // Ana kategori pasifse alt kategori de seçilemez (karar #32); kapalı kategorideki ilan onaylanamaz (karar #69)
    const categoryActive = isCategoryOpen(row.category);
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      statusReason: row.statusReason,
      title: row.title,
      description: row.description,
      price: row.price === null ? null : row.price.toNumber(),
      currency: row.currency as Currency,
      condition: row.condition,
      brand: row.brand,
      city: row.city,
      shippingPayer: row.shippingPayer,
      shippingFee: row.shippingFee === null ? null : row.shippingFee.toNumber(),
      hasInvoice: row.hasInvoice,
      warranty: row.warranty,
      stock: row.stock,
      category: row.category && {
        id: row.category.id,
        name: row.category.name,
        parentName: row.category.parent?.name ?? null,
        isActive: categoryActive,
      },
      attributes: labelAttributes(row.attributes, row.category?.fields ?? []),
      photos: row.photos.map((p) => ({
        id: p.id,
        url: photoUrl(p.id, 'lg'),
        thumbUrl: photoUrl(p.id, 'sm'),
        width: p.width,
        height: p.height,
        isCover: p.isCover,
      })),
      owner: {
        id: row.owner.id,
        name: `${row.owner.firstName} ${row.owner.lastName}`,
        email: row.owner.email,
        handle: row.owner.sellerHandle,
        status: row.owner.status,
        memberSince: row.owner.createdAt.toISOString(),
        listingCounts,
        past: past.get(row.ownerId) ?? NO_PAST,
      },
      queue,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      history: row.statusHistory.map(
        (h): ListingHistoryEntry => ({
          id: h.id,
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          actor: {
            id: h.actorId,
            name: names.get(h.actorId) ?? 'Silinmiş kullanıcı',
            role: h.actorId === row.ownerId ? 'OWNER' : 'STAFF',
          },
          reason: h.reason,
          createdAt: h.createdAt.toISOString(),
        }),
      ),
      allowedActions: isOwnListing
        ? []
        : MODERATION_ACTIONS.filter(
            (a) =>
              can(viewer, a === 'REMOVE' ? 'listing.remove' : 'listing.review') &&
              canTransition(a, row.status) &&
              (a !== 'APPROVE' || (categoryActive && isSellable(row))),
          ),
      isOwnListing,
    };
  }

  /**
   * Karardan sonra sıradaki ilan (karar #75, #76): onay kuyruğunda, liste ile aynı sırayla (ilk gönderilen önce), moderatörün
   * kendi ilanı (karar veremez) ve az önce karar verilen ilan dışındaki ilk ilan. Tek sorgu; sayfalamaya bağlı değil.
   */
  async nextPending(viewer: AuthUser, exclude: string | undefined): Promise<AdminNextPendingResponse> {
    const row = await this.prisma.listing.findFirst({
      where: { status: 'PENDING_REVIEW', ownerId: { not: viewer.id }, ...(exclude && { id: { not: exclude } }) },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return { id: row?.id ?? null };
  }

  /**
   * Onay bekleyen ilanın kuyruktaki yeri. Sıra listeyle aynı: önce gönderilme zamanı (updatedAt), eşitse kimlik.
   * Önceki/sonraki bağlantıları moderatörün listeye dönmeden sırayla ilerlemesi içindir: "sıradaki ilan" (`nextPending`) gibi
   * moderatörün KENDİ ilanını atlar (karar veremez; telefondaki "Atla" onda durmasın). Yer ve toplam bütün kuyruğu sayar.
   */
  private async queuePosition(viewerId: string, id: string, updatedAt: Date) {
    const pending: Prisma.ListingWhereInput = { status: 'PENDING_REVIEW' };
    const others: Prisma.ListingWhereInput = { ownerId: { not: viewerId } };
    const before: Prisma.ListingWhereInput = {
      OR: [{ updatedAt: { lt: updatedAt } }, { updatedAt, id: { lt: id } }],
    };
    const after: Prisma.ListingWhereInput = {
      OR: [{ updatedAt: { gt: updatedAt } }, { updatedAt, id: { gt: id } }],
    };
    const [total, ahead, prev, next] = await Promise.all([
      this.prisma.listing.count({ where: pending }),
      this.prisma.listing.count({ where: { AND: [pending, before] } }),
      this.prisma.listing.findFirst({
        where: { AND: [pending, others, before] },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      }),
      this.prisma.listing.findFirst({
        where: { AND: [pending, others, after] },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      }),
    ]);
    return { position: ahead + 1, total, prevId: prev?.id ?? null, nextId: next?.id ?? null };
  }

  /**
   * Onayla / Reddet / Yayından Kaldır. `version`: moderatörün baktığı sürüm (detaydaki updatedAt).
   * Ret ve kaldırmada gerekçe zorunludur (şema denetler; burada ikinci kez kontrol edilir).
   */
  async decide(
    viewer: AuthUser,
    id: string,
    action: ModerationAction,
    input: { version: string; reason?: string },
  ): Promise<AdminListingDetail> {
    await this.prisma.$transaction((tx) => this.decideTx(tx, viewer, id, action, input));
    return this.detail(viewer, id);
  }

  /** Karar #129 · seçilen ilanlara aynı karar. Tek tek karar vermekle aynı kural ve kayıt; her ilan kendi işleminde. */
  async decideMany(viewer: AuthUser, input: BulkListingsInput): Promise<BulkResult> {
    if (!can(viewer, input.action === 'REMOVE' ? 'listing.remove' : 'listing.review')) {
      throw new ApiException(403, 'FORBIDDEN_ACTION', 'Bu karar için yetkiniz yok');
    }
    return runBulk(input.items, (i) => i.id, (i) =>
      this.prisma.$transaction((tx) => this.decideTx(tx, viewer, i.id, input.action, { version: i.version, reason: input.reason })),
    );
  }

  /**
   * Kararın kendisi, çağıranın işleminde. Şikâyet kararı (karar #89) "Yayından kaldır"ı şikâyetleri kapatırken aynı işlemde bununla
   * yapar. Yayından kaldırılan ilanın açık şikâyetleri "işlem yapıldı" olarak kapanır (hangi ekrandan kaldırılırsa kaldırılsın).
   */
  async decideTx(
    tx: Prisma.TransactionClient,
    viewer: AuthUser,
    id: string,
    action: ModerationAction,
    input: { version: string; reason?: string },
  ): Promise<void> {
    const transition = LISTING_TRANSITIONS[action];
    const reason = input.reason?.trim() || null;
    if (transition.reasonRequired && !reason) {
      throw new ApiException(400, 'VALIDATION_ERROR', 'Gerekçe zorunlu', { reason: ['Gerekçe zorunlu'] });
    }

    // Onaylarken yönetici kategoriyi aynı anda kapatamasın (kategori yazmaları bu kilidi özel alır)
    if (action === 'APPROVE') {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(${CATEGORY_WRITE_LOCK})`;
    }
    const l = await tx.listing.findFirst({
      where: { AND: [{ id }, VISIBLE] },
      select: {
        status: true,
        number: true,
        title: true,
        ownerId: true,
        publishedAt: true,
        price: true,
        publishedPrice: true,
        updatedAt: true,
        currency: true,
        city: true,
        owner: { select: { firstName: true, lastName: true, email: true } },
        category: { select: { isActive: true, parent: { select: { isActive: true } } } },
      },
    });
    if (!l) throw listingNotFound();
    if (l.ownerId === viewer.id) {
      throw new ApiException(403, 'OWN_LISTING', 'Kendi ilanınız hakkında karar veremezsiniz; başka bir moderatör incelemeli');
    }
    if (!canTransition(action, l.status)) throw stateConflict(l.status);
    if (l.updatedAt.getTime() !== new Date(input.version).getTime()) throw listingChanged();
    // Kapalı kategorideki ilan onaylansa kimse göremezdi (karar #69): moderatör reddeder, sahibi kategori değiştirir
    const categoryActive = isCategoryOpen(l.category);
    if (action === 'APPROVE' && !categoryActive) {
      throw new ApiException(
        409,
        'CATEGORY_INACTIVE',
        'Bu ilanın kategorisi kapatılmış; onaylanırsa kimse göremez. İlanı gerekçesiyle reddedin, sahibi yeni kategori seçip yeniden göndersin.',
      );
    }
    // Satış koşulu (karar #69, #76): fiyat TL, şehir 81 il listesinden. Onaya gönderme bunu denetler; karar #69 öncesinden kuyrukta kalmış
    // ilan onaylansa "Yayında" görünür ama hiçbir listede çıkmazdı (LISTED_WHERE TL ister)
    if (action === 'APPROVE' && !isSellable(l)) {
      throw new ApiException(
        409,
        'LISTING_INCOMPLETE',
        'İlan satış koşullarını karşılamıyor: fiyat TL, şehir listeden olmalı. İlanı gerekçesiyle reddedin, sahibi düzeltip yeniden göndersin.',
      );
    }

    // İyimser kilit: yalnız okunan durum VE okunan sürüm hâlâ geçerliyse değişir. Bu arada başka bir moderatör
    // karar verdiyse veya sahibi ilanı değiştirdiyse count 0 olur → 409 (ikinci istek satır kilidini bekler).
    const now = new Date();
    const { count } = await tx.listing.updateMany({
      where: { id, status: l.status, updatedAt: l.updatedAt },
      data: {
        status: transition.to,
        // Onayda eski ret/kaldırma gerekçesi temizlenir
        statusReason: action === 'APPROVE' ? null : reason,
        // Yayın tarihi ilk onayda yazılır; düzenlenip yeniden onaylanan ilan bununla öne çıkarılamaz (karar #43)
        ...(action === 'APPROVE' && !l.publishedAt && { publishedAt: now }),
        // Son onaylanan fiyat (karar #90): bir sonraki onayda düşüş bununla kıyaslanır
        ...(action === 'APPROVE' && { publishedPrice: l.price }),
      },
    });
    if (count === 0) throw listingChanged();

    await tx.listingStatusHistory.create({
      data: { listingId: id, fromStatus: l.status, toStatus: transition.to, actorId: viewer.id, reason },
    });

    const metadata: ListingAuditMetadata = {
      fromStatus: l.status,
      toStatus: transition.to,
      actor: { name: `${viewer.firstName} ${viewer.lastName}`, email: viewer.email },
      listing: { number: l.number, title: l.title },
      owner: { id: l.ownerId, name: `${l.owner.firstName} ${l.owner.lastName}`, email: l.owner.email },
    };
    await tx.auditLog.create({
      data: {
        actorId: viewer.id,
        action: LISTING_AUDIT_ACTIONS[action],
        targetType: AUDIT_TARGET,
        targetId: id,
        reason,
        metadata: metadata as unknown as Prisma.InputJsonObject,
      },
    });

    if (action === 'REMOVE') {
      await resolveOpenReports(tx, { targetType: 'LISTING', listingId: id }, 'ACTIONED', reason ?? AUTO_RESOLUTIONS.LISTING_REMOVED, viewer.id, now);
    }

    // Karar #90: sahibine bildirim (gerekçe bildirimde yok, İlanlarım'da); yeniden onayda fiyat düştüyse favoriye ekleyenlere
    await notify(tx, { userId: l.ownerId, type: OWNER_NOTIFICATION[action], subject: l.title, targetId: id, at: now }, viewer.id);
    if (action === 'APPROVE' && l.price && l.publishedPrice && l.price.lessThan(l.publishedPrice)) {
      await notifyPriceDrop(tx, { id, ownerId: l.ownerId, title: l.title }, viewer.id, now);
    }
  }
}

/** Fiyatı yazılmamış ilan fiyat sıralamasında en sonda kalır */
function listOrder(sort: AdminListingSort): Prisma.ListingOrderByWithRelationInput[] {
  if (sort === 'ucuz' || sort === 'pahali') return [{ price: { sort: sort === 'ucuz' ? 'asc' : 'desc', nulls: 'last' } }, { id: 'asc' }];
  return [{ updatedAt: sort === 'eski' ? 'asc' : 'desc' }, { id: 'asc' }];
}

/**
 * Arama: her kelime başlıkta/açıklamada, ilan sahibinin adında, soyadında veya e-postasında geçmeli.
 * Yalnız rakamdan oluşan kelime ilan numarasıyla da eşleşir ("97" → 97 numaralı ilan).
 */
function searchWhere(q: string | undefined): Prisma.ListingWhereInput {
  return {
    AND: searchTerms(q).map((term) => {
      const number = /^\d{1,9}$/.test(term) ? Number(term) : null;
      return {
        OR: [
          { searchText: { contains: escapeLike(foldForSearch(term)) } },
          ...caseVariants(term).flatMap((v) =>
            (['firstName', 'lastName', 'email'] as const).map((field) => ({ owner: { [field]: { contains: v, mode: 'insensitive' as const } } })),
          ),
          ...(number !== null ? [{ number }] : []),
        ],
      };
    }),
  };
}

/** Kategori filtresi: verilen kimlik ana kategoriyse altındaki bütün alt kategorilerin ilanları da gelir. */
function categoryWhere(categoryId: string | undefined): Prisma.ListingWhereInput {
  if (!categoryId) return {};
  return { OR: [{ categoryId }, { category: { parentId: categoryId } }] };
}

const isModerationStatus = (s: ListingStatus): s is ModerationStatus =>
  (MODERATION_STATUSES as readonly ListingStatus[]).includes(s);

/** Özel alan değerleri etiketleriyle: önce kategorideki sırayla, tanımı bulunamayanlar sonda anahtar adıyla. */
function labelAttributes(
  raw: Prisma.JsonValue,
  fields: { key: string; label: string }[],
): AdminListingDetail['attributes'] {
  const values = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const isValue = (v: unknown): v is AttributeValue => ['string', 'number', 'boolean'].includes(typeof v);
  const known = new Set(fields.map((f) => f.key));
  return [
    ...fields.filter((f) => isValue(values[f.key])).map((f) => ({ ...f, value: values[f.key] as AttributeValue })),
    ...Object.entries(values)
      .filter(([k, v]) => !known.has(k) && isValue(v))
      .map(([key, value]) => ({ key, label: key, value: value as AttributeValue })),
  ];
}

function toListItem(
  row: Prisma.ListingGetPayload<{ select: typeof LIST_SELECT }>,
  past: AdminListingListItem['owner']['past'],
  photoCount: number,
): AdminListingListItem {
  const cover = row.photos[0];
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status,
    price: row.price === null ? null : row.price.toNumber(),
    currency: row.currency as Currency,
    condition: row.condition,
    brand: row.brand,
    city: row.city,
    categoryPath: row.category
      ? [row.category.parent?.name, row.category.name].filter(Boolean).join(' › ')
      : null,
    coverThumbUrl: cover ? photoUrl(cover.id, 'sm') : null,
    photoCount,
    owner: {
      id: row.owner.id,
      name: `${row.owner.firstName} ${row.owner.lastName}`,
      email: row.owner.email,
      handle: row.owner.sellerHandle,
      status: row.owner.status,
      past,
    },
    updatedAt: row.updatedAt.toISOString(),
  };
}

function listingNotFound() {
  return new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
}

function stateConflict(status: ListingStatus) {
  return new ApiException(
    409,
    'LISTING_STATE_CONFLICT',
    `Bu ilan "${LISTING_STATUS_LABELS[status]}" durumunda; bu işlem yapılamaz. Sayfayı yenileyin.`,
  );
}

function listingChanged() {
  return new ApiException(
    409,
    'LISTING_CHANGED',
    'İlan siz incelerken değişti (başka bir karar verilmiş veya ilan güncellenmiş olabilir). Güncel hâlini inceleyin.',
  );
}
