import { Injectable } from '@nestjs/common';
import {
  CATEGORY_FIELDS_MAX,
  FIELD_OPTIONS_MIN_COUNT,
  nameKey,
  type AdminCategoryDetail,
  type AdminCategoryField,
  type AdminCategoryNode,
  type AdminCategoryTree,
  type CategoryFieldOption,
  type CategoryOption,
  type CreateCategoryInput,
  type CreateFieldData,
  type ReorderInput,
  type UpdateFieldData,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { fieldKeyFrom } from './field-key.js';

/** İşlem geçmişinde kategori işlemlerinin hedef türü (AuditLog.targetType). */
const AUDIT_TARGET = 'category';

/** İşlem geçmişine yazılan işlem adları (karar #35). Ekrandaki karşılıkları İşlem geçmişi'nde. */
export const CATEGORY_AUDIT = {
  CREATE: 'category.create',
  RENAME: 'category.rename',
  MOVE: 'category.move',
  REORDER: 'category.reorder',
  DEACTIVATE: 'category.deactivate',
  ACTIVATE: 'category.activate',
  FIELD_CREATE: 'category.field.create',
  FIELD_UPDATE: 'category.field.update',
  FIELD_REORDER: 'category.field.reorder',
  FIELD_DEACTIVATE: 'category.field.deactivate',
  FIELD_ACTIVATE: 'category.field.activate',
  INSTALLMENTS: 'category.installments',
} as const;

/**
 * Kategori yazma işlemlerinin kilidi. Bütün kategori değişiklikleri sıraya girer: iki yönetici aynı anda
 * aynı adı ekleyemez, aynı anda sıralama yapınca sıra numaraları karışmaz. Yönetim işlemleri seyrek
 * olduğundan sıraya girmek kimseyi bekletmez. (Sayı yalnız bu kilidin kimliğidir.)
 * İlan onaya gönderilirken aynı kilit PAYLAŞIMLI alınır (listings.service.ts): gönderim sürerken kategori
 * pasife alınamaz; birçok ilan aynı anda gönderilebilir.
 */
export const CATEGORY_WRITE_LOCK = 606_001;

type Tx = Prisma.TransactionClient;

const NODE_FIELDS = {
  id: true,
  name: true,
  parentId: true,
  sortOrder: true,
  isActive: true,
  maxInstallments: true,
  _count: { select: { listings: true } },
  // Listede alt kategorinin ne sorduğu görünsün: "Kilometre · Model yılı · Yakıt" (yalnız aktif alanlar, sırayla)
  fields: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { label: true } },
} satisfies Prisma.CategorySelect;

export const SIBLING_ORDER: Prisma.CategoryOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }];
const FIELD_ORDER: Prisma.CategoryFieldOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { id: 'asc' }];

type NodeRow = Prisma.CategoryGetPayload<{ select: typeof NODE_FIELDS }>;

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────── Okuma ─────────────────────────

  /** Yönetim listesi: bütün ağaç, pasifler dahil, sıralı. */
  async tree(): Promise<AdminCategoryTree> {
    const [rows, published] = await Promise.all([
      this.prisma.category.findMany({ select: NODE_FIELDS, orderBy: SIBLING_ORDER }),
      this.publishedCounts(),
    ]);
    const children = rows.filter((r) => r.parentId !== null);
    const items = rows
      .filter((r) => r.parentId === null)
      .map((root) => {
        const kids = children.filter((c) => c.parentId === root.id).map((c) => toNode(c, [], published));
        return toNode(root, kids, published);
      });
    return { items };
  }

  /**
   * Kategori başına YAYINDAKİ ilan sayısı (karar #69): pasife alma penceresi kaç ilanın herkese kapanacağını gösterir.
   * Tek sorgu, kategori kimliğine göre gruplu.
   */
  private async publishedCounts(): Promise<Map<string | null, number>> {
    const groups = await this.prisma.listing.groupBy({
      by: ['categoryId'],
      // Kategori kapanınca gerçekten kapanacak olanlar: herkese açık kuralın kategori dışındaki kısmı (askıdaki sahibin
      // ilanı zaten görünmüyor, sayılmaz)
      where: { status: 'PUBLISHED', owner: { status: 'ACTIVE' }, publishedAt: { not: null } },
      _count: { _all: true },
    });
    return new Map(groups.map((g) => [g.categoryId, g._count._all]));
  }

  async detail(id: string): Promise<AdminCategoryDetail> {
    const published = await this.publishedCounts();
    const category = await this.prisma.category.findUnique({
      where: { id },
      select: {
        ...NODE_FIELDS,
        createdAt: true,
        updatedAt: true,
        parent: { select: { id: true, name: true, isActive: true, maxInstallments: true } },
        children: { select: NODE_FIELDS, orderBy: SIBLING_ORDER },
        fields: { orderBy: FIELD_ORDER },
      },
    });
    if (!category) throw categoryNotFound();

    const children = category.children.map((c) => toNode(c, [], published));
    // Detayda `fields` pasifler dahil bütün alanları içerir; özet yalnız aktif alanlardan hesaplanır
    const activeLabels = category.fields.filter((f) => f.isActive).map((f) => f.label);
    return {
      ...toNode(category, children, published, activeLabels),
      parent: category.parent,
      fields: category.fields.map(toField),
      createdAt: category.createdAt.toISOString(),
      updatedAt: category.updatedAt.toISOString(),
    };
  }

    /**
   * İlanda seçilebilir alt kategorinin AKTİF alanları; seçilemiyorsa null (karar #31, #32):
   * kategori yok, ana kategori (ilan ana kategoriye verilmez), kendisi pasif veya ana kategorisi pasif.
   * `tx` verilirse aynı transaction içinde okunur (onaya gönderme).
   */
  async selectableFields(id: string, tx: Tx = this.prisma): Promise<CategoryFieldOption[] | null> {
    const c = await tx.category.findUnique({
      where: { id },
      select: {
        isActive: true,
        parentId: true,
        parent: { select: { isActive: true } },
        fields: {
          where: { isActive: true },
          orderBy: FIELD_ORDER,
          select: { key: true, label: true, type: true, required: true, options: true },
        },
      },
    });
    if (!c || !c.isActive || !c.parentId || !c.parent?.isActive) return null;
    return c.fields;
  }

/**
   * İlan verirken seçilebilen kategoriler (karar #32): yalnız aktif ana kategorilerin aktif alt kategorileri
   * ve onların aktif alanları. Seçilebilir alt kategorisi olmayan ana kategori de listede yer almaz.
   */
  async activeOptions(): Promise<CategoryOption[]> {
    const roots = await this.prisma.category.findMany({
      where: { parentId: null, isActive: true },
      orderBy: SIBLING_ORDER,
      select: {
        id: true,
        name: true,
        children: {
          where: { isActive: true },
          orderBy: SIBLING_ORDER,
          select: {
            id: true,
            name: true,
            fields: {
              where: { isActive: true },
              orderBy: FIELD_ORDER,
              select: { key: true, label: true, type: true, required: true, options: true },
            },
          },
        },
      },
    });
    return roots.filter((r) => r.children.length > 0);
  }

  // ───────────────────────── Kategori işlemleri ─────────────────────────

  /** Ana kategori (parentId yok) veya bir ana kategorinin altına alt kategori ekler; liste sonuna. */
  async create(actor: AuthUser, input: CreateCategoryInput): Promise<AdminCategoryDetail> {
    const parentId = input.parentId ?? null;
    const id = await this.write(async (tx) => {
      const parent = parentId ? await requireRoot(tx, parentId) : null;
      await assertNameFree(tx, parentId, input.name);

      const created = await tx.category.create({
        data: { name: input.name, parentId, sortOrder: await nextSortOrder(tx, parentId) },
        select: { id: true },
      });
      await audit(tx, actor, CATEGORY_AUDIT.CREATE, created.id, { name: input.name, parent: parent?.name ?? null });
      return created.id;
    });
    return this.detail(id);
  }

  async rename(actor: AuthUser, id: string, name: string): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, id);
      if (category.name === name) return; // değişiklik yok: kayıt da yazılmaz
      await assertNameFree(tx, category.parentId, name, id);

      await tx.category.update({ where: { id }, data: { name } });
      await audit(tx, actor, CATEGORY_AUDIT.RENAME, id, {
        name,
        parent: category.parent?.name ?? null,
        changes: { name: { from: category.name, to: name } },
      });
    });
    return this.detail(id);
  }

  /**
   * Karar #94 · Taksit sınırı. Yalnız bundan sonraki gösterim ve siparişlere etki eder (verilmiş sipariş değişmez); değişiklik yoksa
   * hiçbir şey yazılmaz.
   */
  async setInstallments(actor: AuthUser, id: string, maxInstallments: number | null): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, id);
      if (category.maxInstallments === maxInstallments) return;
      await tx.category.update({ where: { id }, data: { maxInstallments } });
      await audit(tx, actor, CATEGORY_AUDIT.INSTALLMENTS, id, {
        name: category.name,
        parent: category.parent?.name ?? null,
        changes: { maxInstallments: { from: category.maxInstallments, to: maxInstallments } },
      });
    });
    return this.detail(id);
  }

  /** Alt kategoriyi başka bir ana kategoriye bağlar (karar #31); yeni yerinde listenin sonuna gider. */
  async move(actor: AuthUser, id: string, parentId: string): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, id);
      if (category.parentId === null) {
        throw new ApiException(400, 'ROOT_CANNOT_MOVE', 'Ana kategori başka bir kategorinin altına taşınamaz');
      }
      if (category.parentId === parentId) {
        throw new ApiException(400, 'SAME_PARENT', 'Kategori zaten bu ana kategorinin altında', {
          parentId: ['Farklı bir ana kategori seçin'],
        });
      }
      const target = await requireRoot(tx, parentId);
      await assertNameFree(tx, parentId, category.name, id);

      await tx.category.update({ where: { id }, data: { parentId, sortOrder: await nextSortOrder(tx, parentId) } });
      await renumber(tx, category.parentId); // eski yerindeki boşluk kapansın
      await audit(tx, actor, CATEGORY_AUDIT.MOVE, id, {
        name: category.name,
        parent: target.name,
        changes: { parent: { from: category.parent?.name ?? null, to: target.name } },
      });
    });
    return this.detail(id);
  }

  /** Kardeşler arasında bir sıra yukarı/aşağı (karar #34). En üstte "yukarı" → 400. */
  async reorder(actor: AuthUser, id: string, { direction }: ReorderInput): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, id);
      const siblings = await tx.category.findMany({
        where: { parentId: category.parentId },
        orderBy: SIBLING_ORDER,
        select: { id: true, sortOrder: true },
      });
      const order = moveInList(siblings, id, direction);
      if (!order) throw cannotMove(direction, 'Kategori');

      await saveOrder(
        order,
        (rowId, sortOrder) => tx.category.update({ where: { id: rowId }, data: { sortOrder } }),
        siblings,
      );
      await audit(tx, actor, CATEGORY_AUDIT.REORDER, id, {
        name: category.name,
        parent: category.parent?.name ?? null,
        changes: { direction },
      });
    });
    return this.detail(id);
  }

  /**
   * Pasife al / aktifleştir (karar #32). Kayıt silinmez; ilanlar kategorisini ve durumunu korur. Pasif kategorideki
   * yayındaki ilan herkese kapanır, kategori aktifleşince kendiliğinden geri gelir (karar #69, `PUBLIC_LISTING_WHERE`).
   * Durum bu arada başka bir yöneticinin işlemiyle değiştiyse 409.
   */
  async setActive(actor: AuthUser, id: string, active: boolean): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, id);
      const { count } = await tx.category.updateMany({ where: { id, isActive: !active }, data: { isActive: active } });
      if (count === 0) {
        throw new ApiException(409, 'STATE_CHANGED', `Kategori zaten ${active ? 'aktif' : 'pasif'}. Liste yenilendi.`);
      }
      await audit(tx, actor, active ? CATEGORY_AUDIT.ACTIVATE : CATEGORY_AUDIT.DEACTIVATE, id, {
        name: category.name,
        parent: category.parent?.name ?? null,
      });
    });
    return this.detail(id);
  }

  // ───────────────────────── Özel alanlar ─────────────────────────

  async createField(actor: AuthUser, categoryId: string, input: CreateFieldData): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, categoryId);
      if (category.parentId === null) {
        throw new ApiException(
          400,
          'FIELDS_ON_ROOT',
          'Özel alanlar alt kategorilere eklenir (ilanlar alt kategoride verilir). Önce bir alt kategori seçin.',
        );
      }
      const fields = await tx.categoryField.findMany({ where: { categoryId }, select: { key: true, label: true, sortOrder: true } });
      if (fields.length >= CATEGORY_FIELDS_MAX) {
        throw new ApiException(400, 'FIELD_LIMIT', `Bir kategoride en fazla ${CATEGORY_FIELDS_MAX} özel alan olabilir`);
      }
      assertLabelFree(fields, input.label);

      const key = fieldKeyFrom(input.label, fields.map((f) => f.key));
      const sortOrder = Math.max(-1, ...fields.map((f) => f.sortOrder)) + 1;
      await tx.categoryField.create({
        data: { categoryId, key, label: input.label, type: input.type, required: input.required, options: input.options, sortOrder },
      });
      await audit(tx, actor, CATEGORY_AUDIT.FIELD_CREATE, categoryId, {
        name: category.name,
        parent: category.parent?.name ?? null,
        field: { key, label: input.label, type: input.type, required: input.required, options: input.options },
      });
    });
    return this.detail(categoryId);
  }

  /** Alan adı, zorunluluk, seçenekler. Tür ve sistem anahtarı değişmez (karar #33). */
  async updateField(
    actor: AuthUser,
    categoryId: string,
    fieldId: string,
    input: UpdateFieldData,
  ): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, categoryId);
      const field = await requireField(tx, categoryId, fieldId);

      // Seçenek kuralı alanın KAYITLI türüne göre: tür istekle değiştirilemez
      const options = field.type === 'SELECT' ? input.options : [];
      if (field.type === 'SELECT' && options.length < FIELD_OPTIONS_MIN_COUNT) {
        const message = `Seçenek listesinde en az ${FIELD_OPTIONS_MIN_COUNT} seçenek olmalı`;
        throw new ApiException(400, 'VALIDATION_ERROR', 'Formda hatalı alanlar var', { options: [message] });
      }
      const others = await tx.categoryField.findMany({
        where: { categoryId, id: { not: fieldId } },
        select: { label: true },
      });
      assertLabelFree(others, input.label);

      const changes = diff(
        { label: field.label, required: field.required, options: field.options },
        { label: input.label, required: input.required, options },
      );
      if (Object.keys(changes).length === 0) return;

      await tx.categoryField.update({ where: { id: fieldId }, data: { label: input.label, required: input.required, options } });
      await audit(tx, actor, CATEGORY_AUDIT.FIELD_UPDATE, categoryId, {
        name: category.name,
        parent: category.parent?.name ?? null,
        field: { key: field.key, label: input.label },
        changes,
      });
    });
    return this.detail(categoryId);
  }

  async reorderField(
    actor: AuthUser,
    categoryId: string,
    fieldId: string,
    { direction }: ReorderInput,
  ): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, categoryId);
      const field = await requireField(tx, categoryId, fieldId);
      const fields = await tx.categoryField.findMany({
        where: { categoryId },
        orderBy: FIELD_ORDER,
        select: { id: true, sortOrder: true },
      });
      const order = moveInList(fields, fieldId, direction);
      if (!order) throw cannotMove(direction, 'Alan');

      await saveOrder(
        order,
        (rowId, sortOrder) => tx.categoryField.update({ where: { id: rowId }, data: { sortOrder } }),
        fields,
      );
      await audit(tx, actor, CATEGORY_AUDIT.FIELD_REORDER, categoryId, {
        name: category.name,
        parent: category.parent?.name ?? null,
        field: { key: field.key, label: field.label },
        changes: { direction },
      });
    });
    return this.detail(categoryId);
  }

  /** Alan silinmez, pasife alınır: yeni ilanda sorulmaz, eski ilanlardaki değeri korunur (karar #33). */
  async setFieldActive(
    actor: AuthUser,
    categoryId: string,
    fieldId: string,
    active: boolean,
  ): Promise<AdminCategoryDetail> {
    await this.write(async (tx) => {
      const category = await requireCategory(tx, categoryId);
      const field = await requireField(tx, categoryId, fieldId);
      const { count } = await tx.categoryField.updateMany({
        where: { id: fieldId, isActive: !active },
        data: { isActive: active },
      });
      if (count === 0) {
        throw new ApiException(409, 'STATE_CHANGED', `Alan zaten ${active ? 'aktif' : 'pasif'}. Liste yenilendi.`);
      }
      await audit(tx, actor, active ? CATEGORY_AUDIT.FIELD_ACTIVATE : CATEGORY_AUDIT.FIELD_DEACTIVATE, categoryId, {
        name: category.name,
        parent: category.parent?.name ?? null,
        field: { key: field.key, label: field.label },
      });
    });
    return this.detail(categoryId);
  }

  /** Bütün kategori yazmaları: tek transaction + kategori kilidi. Hata olursa hiçbir değişiklik kalmaz. */
  private write<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(${CATEGORY_WRITE_LOCK})`;
      return work(tx);
    });
  }
}

// ───────────────────────── Yardımcılar ─────────────────────────

/**
 * Veritabanı satırı → yanıt. `activeLabels` verilmezse satırdaki alanlar kullanılır (NODE_FIELDS yalnız
 * aktif alanları seçer).
 */
function toNode(
  row: NodeRow,
  children: AdminCategoryNode[],
  published: Map<string | null, number>,
  activeLabels = row.fields.map((f) => f.label),
): AdminCategoryNode {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parentId,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    // Ana kategoride ilanlar alt kategorilerdedir: toplam gösterilir
    listingCount: row._count.listings + children.reduce((sum, c) => sum + c.listingCount, 0),
    publishedCount: (published.get(row.id) ?? 0) + children.reduce((sum, c) => sum + c.publishedCount, 0),
    activeFieldCount: activeLabels.length,
    fieldLabels: activeLabels,
    children,
    maxInstallments: row.maxInstallments,
  };
}

function toField(f: {
  id: string;
  key: string;
  label: string;
  type: AdminCategoryField['type'];
  required: boolean;
  options: string[];
  sortOrder: number;
  isActive: boolean;
}): AdminCategoryField {
  const { id, key, label, type, required, options, sortOrder, isActive } = f;
  return { id, key, label, type, required, options, sortOrder, isActive };
}

async function requireCategory(tx: Tx, id: string) {
  const category = await tx.category.findUnique({
    where: { id },
    select: { id: true, name: true, parentId: true, isActive: true, maxInstallments: true, parent: { select: { name: true } } },
  });
  if (!category) throw categoryNotFound();
  return category;
}

/** Üst kategori olarak seçilen kayıt var mı ve ana kategori mi? (iki seviye kuralı, karar #31) */
async function requireRoot(tx: Tx, id: string) {
  const parent = await tx.category.findUnique({ where: { id }, select: { id: true, name: true, parentId: true } });
  if (!parent) {
    throw new ApiException(404, 'PARENT_NOT_FOUND', 'Seçilen ana kategori bulunamadı', {
      parentId: ['Seçilen ana kategori bulunamadı'],
    });
  }
  if (parent.parentId !== null) {
    throw new ApiException(400, 'INVALID_PARENT', 'Alt kategorinin altına kategori eklenemez (en fazla iki seviye)', {
      parentId: ['Yalnız ana kategori seçilebilir'],
    });
  }
  return parent;
}

async function requireField(tx: Tx, categoryId: string, fieldId: string) {
  const field = await tx.categoryField.findFirst({ where: { id: fieldId, categoryId } });
  if (!field) throw new ApiException(404, 'FIELD_NOT_FOUND', 'Alan bulunamadı');
  return field;
}

/** Aynı üst kategori altında aynı ad (büyük/küçük harf duyarsız, pasifler dahil) olamaz. */
async function assertNameFree(tx: Tx, parentId: string | null, name: string, exceptId?: string) {
  const siblings = await tx.category.findMany({
    where: { parentId, ...(exceptId && { id: { not: exceptId } }) },
    select: { name: true, isActive: true },
  });
  const same = siblings.find((s) => nameKey(s.name) === nameKey(name));
  if (same) {
    const where = parentId ? 'Bu ana kategoride' : 'Ana kategoriler arasında';
    const message = `${where} "${same.name}" adlı ${same.isActive ? '' : 'pasif '}bir kategori zaten var`;
    throw new ApiException(409, 'CATEGORY_NAME_TAKEN', message, { name: [message] });
  }
}

function assertLabelFree(fields: { label: string }[], label: string) {
  const same = fields.find((f) => nameKey(f.label) === nameKey(label));
  if (same) {
    const message = `Bu kategoride "${same.label}" adlı bir alan zaten var (pasif alanlar dahil)`;
    throw new ApiException(409, 'FIELD_LABEL_TAKEN', message, { label: [message] });
  }
}

async function nextSortOrder(tx: Tx, parentId: string | null): Promise<number> {
  const { _max } = await tx.category.aggregate({ where: { parentId }, _max: { sortOrder: true } });
  return (_max.sortOrder ?? -1) + 1;
}

/** Kardeşlerin sıra numaralarını 0, 1, 2… olarak yeniden yazar (taşıma sonrası boşluk kalmasın). */
async function renumber(tx: Tx, parentId: string | null) {
  const siblings = await tx.category.findMany({ where: { parentId }, orderBy: SIBLING_ORDER, select: { id: true, sortOrder: true } });
  await saveOrder(siblings.map((s) => s.id), (id, sortOrder) => tx.category.update({ where: { id }, data: { sortOrder } }), siblings);
}

/** Listede bir öğeyi bir sıra kaydırır; kaydırılamıyorsa (en üstte/altta) null. Dönüş: yeni sıradaki kimlikler. */
export function moveInList(rows: { id: string }[], id: string, direction: 'up' | 'down'): string[] | null {
  const ids = rows.map((r) => r.id);
  const from = ids.indexOf(id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return ids;
}

/** Yeni sırayı 0, 1, 2… olarak kaydeder; yalnız numarası değişen satırlar güncellenir. */
async function saveOrder(
  ids: string[],
  update: (id: string, sortOrder: number) => Promise<unknown>,
  current?: { id: string; sortOrder: number }[],
) {
  const before = new Map(current?.map((r) => [r.id, r.sortOrder]));
  for (const [index, id] of ids.entries()) {
    if (before.get(id) !== index) await update(id, index);
  }
}

function cannotMove(direction: 'up' | 'down', what: string) {
  return new ApiException(400, 'CANNOT_MOVE', `${what} zaten en ${direction === 'up' ? 'üstte' : 'altta'}`);
}

function categoryNotFound() {
  return new ApiException(404, 'CATEGORY_NOT_FOUND', 'Kategori bulunamadı');
}

/** Değişen alanlar: { label: { from, to } } (işlem geçmişi için). */
function diff<T extends Record<string, unknown>>(before: T, after: T) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changes[key] = { from: before[key], to: after[key] };
  }
  return changes;
}

/**
 * İşlem geçmişi kaydı (karar #35). Kategori adı ve yönetici bilgisi işlem anındaki hâliyle saklanır:
 * kategori sonradan yeniden adlandırılsa da kayıt "o gün ne oldu" sorusuna doğru cevap verir.
 */
async function audit(tx: Tx, actor: AuthUser, action: string, categoryId: string, details: Record<string, unknown>) {
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      action,
      targetType: AUDIT_TARGET,
      targetId: categoryId,
      metadata: {
        actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
        ...details,
      } as Prisma.InputJsonValue,
    },
  });
}
