import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AUTO_DELIVER_DAYS, autoCancelDay, istanbulDay } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { errorText, trackWork } from '../common/background-jobs.js';
import { applyDueTransition, isDisputeOpen, lockPackage, notifyParty } from './package-workflow.js';
import { dbDay, isoDay } from './package-view.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Bir taramada en çok bu kadar paket (kalanlar bir sonrakinde) */
const BATCH = 200;

/**
 * Karar #86 · kendiliğinden geçişler:
 *   - Kargoya verilip `AUTO_DELIVER_DAYS` gün içinde "Teslim aldım" denmeyen paket Teslim edildi olur (teslim anı = kargo + 14 gün).
 *   - Satıcının 3 iş günü içinde yanıtlamadığı iade isteği onaylanır.
 *   - Karar #92: kargolama son gününden 3 iş günü sonra hâlâ kargoya verilmeyen paket iptal edilir (satıcı geç kaldı, stok geri gelir).
 *   - Karar #92: yönetimin 5 iş günü içinde karara bağlamadığı iade itirazı alıcı lehine kapanır (İade edildi).
 *   - Karar #92: kendiliğinden iptal günü gelen (o gün bitince iptal edilecek) pakette satıcıya bir kez uyarı gider.
 * Kuyruk / ayrı süreç YOK (kapsam dışı): sunucu içinde 10 dakikada bir, ayrıca Siparişlerim / Satışlarım okunmadan önce (en çok
 * dakikada bir) tarar. Her paket kendi işleminde, kilitlenip durumu yeniden okunarak geçer: aynı anda gelen alıcı / satıcı
 * işlemiyle çakışırsa yalnız biri olur. Bir pakette çıkan hata günlüğe yazılır, tarama öbür paketlerle sürer.
 */
@Injectable()
export class OrderSweeper implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('OrderSweeper');
  private timer: NodeJS.Timeout | null = null;
  private lastRun = 0;
  private running: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sweepIfDue(), 10 * MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Son taramadan bu yana bir dakika geçtiyse tarar; hata isteği bozmaz (log'a yazılır) */
  async sweepIfDue(): Promise<void> {
    if (this.running) return this.running;
    if (Date.now() - this.lastRun < MINUTE) return;
    this.lastRun = Date.now();
    const run = trackWork(this.sweep())
      .then(() => undefined)
      .catch((e: unknown) => this.logger.error(`Kendiliğinden geçiş taraması başarısız: ${errorText(e)}`))
      .finally(() => {
        this.running = null;
      });
    this.running = run;
    return run;
  }

  /** Testler `now` vererek zamanı ileri alır */
  async sweep(now = new Date()): Promise<{ delivered: number; returned: number; cancelled: number; refunded: number; warned: number }> {
    let delivered = 0;
    let returned = 0;
    let cancelled = 0;
    let refunded = 0;

    const shipped = await this.prisma.orderPackage.findMany({
      where: { status: 'SHIPPED', shippedAt: { lte: new Date(now.getTime() - AUTO_DELIVER_DAYS * DAY) } },
      select: { id: true },
      orderBy: { shippedAt: 'asc' },
      take: BATCH,
    });
    for (const { id } of shipped) {
      const done = await this.each(id, async (tx) => {
        const p = await lockPackage(tx, id);
        return !!p && p.status === 'SHIPPED' && (await applyDueTransition(tx, p, now));
      });
      if (done) delivered++;
    }

    // Ön süzgeç: en az 3 gün önce istenmiş olanlar; kesin kural (3 iş günü, Türkiye günüyle) kilitten sonra
    const requested = await this.prisma.orderPackage.findMany({
      where: { status: 'RETURN_REQUESTED', returnRequestedAt: { lte: new Date(now.getTime() - 3 * DAY) } },
      select: { id: true },
      orderBy: { returnRequestedAt: 'asc' },
      take: BATCH,
    });
    for (const { id } of requested) {
      const done = await this.each(id, async (tx) => {
        const p = await lockPackage(tx, id);
        return !!p && p.status === 'RETURN_REQUESTED' && (await applyDueTransition(tx, p, now));
      });
      if (done) returned++;
    }

    // Ön süzgeç: son günü en az 3 takvim günü önce geçmiş olanlar; kesin kural (3 iş günü) kilitten sonra
    const late = await this.prisma.orderPackage.findMany({
      where: { status: { in: ['PLACED', 'PREPARING'] }, shipBy: { lte: new Date(now.getTime() - 3 * DAY) } },
      select: { id: true },
      orderBy: { shipBy: 'asc' },
      take: BATCH,
    });
    for (const { id } of late) {
      const done = await this.each(id, async (tx) => {
        const p = await lockPackage(tx, id);
        return !!p && (p.status === 'PLACED' || p.status === 'PREPARING') && (await applyDueTransition(tx, p, now));
      });
      if (done) cancelled++;
    }

    // Ön süzgeç: en az 5 gün önce açılmış itirazlar; kesin kural (5 iş günü) kilitten sonra
    const disputes = await this.prisma.orderPackage.findMany({
      where: { status: 'DELIVERED', disputeResolvedAt: null, disputedAt: { lte: new Date(now.getTime() - 5 * DAY) } },
      select: { id: true },
      orderBy: { disputedAt: 'asc' },
      take: BATCH,
    });
    for (const { id } of disputes) {
      const done = await this.each(id, async (tx) => {
        const p = await lockPackage(tx, id);
        return !!p && isDisputeOpen(p) && (await applyDueTransition(tx, p, now));
      });
      if (done) refunded++;
    }
    const warned = await this.warnSellers(now);
    return { delivered, returned, cancelled, refunded, warned };
  }

  /** Paketi kendi işleminde ilerletir; hata yalnız o paketi atlatır (bir sonraki taramada yeniden denenir) */
  private async each(id: string, work: (tx: Prisma.TransactionClient) => Promise<boolean>): Promise<boolean> {
    try {
      return await this.prisma.$transaction(work);
    } catch (e) {
      this.logger.error(`Paket ${id} kendiliğinden ilerletilemedi: ${errorText(e)}`);
      return false;
    }
  }

  /**
   * Kendiliğinden iptalden bir gün önce satıcıya uyarı (bir kez, `lateWarnedAt`). İptal günü bugün olan son günler baştan hesaplanır ve
   * yalnız o paketler okunur: henüz günü gelmeyenler taramanın sınırını doldurup uyarıyı geciktirmez (karar #96). Kilit, aynı anda gelen
   * "kargoya verdim" ile çakışmayı önler: kargoya verilmişse uyarı gitmez.
   */
  private async warnSellers(now: Date): Promise<number> {
    const today = isoDay(istanbulDay(now));
    // Son günle iptal günü arasında 3 iş günü var: hafta sonuyla en çok 5 takvim günü, 8 fazlasıyla yeter
    const midnight = new Date(`${today}T00:00:00Z`).getTime();
    const days = Array.from({ length: 8 }, (_, i) => new Date(midnight - (i + 1) * DAY)).filter((d) => isoDay(autoCancelDay(dbDay(d))) === today);
    if (!days.length) return 0;
    const due = await this.prisma.orderPackage.findMany({
      where: {
        status: { in: ['PLACED', 'PREPARING'] },
        lateWarnedAt: null,
        shipBy: { in: days },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    let warned = 0;
    for (const { id } of due) {
      const done = await this.each(id, async (tx) => {
        const p = await lockPackage(tx, id);
        if (!p || (p.status !== 'PLACED' && p.status !== 'PREPARING')) return false;
        const n = await tx.orderPackage.updateMany({ where: { id, lateWarnedAt: null }, data: { lateWarnedAt: now } });
        if (n.count !== 1) return false;
        await notifyParty(tx, p, 'SELLER', 'SALE_CANCEL_WARNING', now, null);
        return true;
      });
      if (done) warned++;
    }
    return warned;
  }
}
