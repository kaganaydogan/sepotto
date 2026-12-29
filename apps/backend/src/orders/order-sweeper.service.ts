import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AUTO_DELIVER_DAYS, AUTO_RETURN_REFUND_DAYS, RETURN_SHIP_DAYS, autoCancelDay, istanbulDay } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { errorText, trackWork } from '../common/background-jobs.js';
import { applyDueTransition, lockPackage, notifyParty } from './package-workflow.js';
import { dbDay, isoDay } from './package-view.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Bir taramada en çok bu kadar paket (kalanlar bir sonrakinde) */
const BATCH = 200;

/** Bir taramada kendiliğinden ilerleyen paketler */
export type SweepResult = Record<
  /** teslim, iade onayı, gönderilmeyen iade, ödenen iade, iptal, Sepotto'ya geçen, alıcı lehine kapanan anlaşmazlık, satıcı uyarısı */
  'delivered' | 'approved' | 'lapsed' | 'returned' | 'cancelled' | 'escalated' | 'refunded' | 'warned',
  number
>;

/**
 * Karar #86 · kendiliğinden geçişler:
 *   - Kargoya verilip `AUTO_DELIVER_DAYS` gün içinde "Teslim aldım" denmeyen paket Teslim edildi olur (teslim anı = kargo + 14 gün).
 *   - Karar #92: kargolama son gününden 3 iş günü sonra hâlâ kargoya verilmeyen paket iptal edilir (satıcı geç kaldı, stok geri gelir).
 *   - Karar #124: satıcının 3 iş günü yanıtlamadığı iade onaylanır; alıcının 14 günde göndermediği iade kapanır; satıcının 10 günde
 *     sonuçlandırmadığı iadenin tutarı ödenir.
 *   - Karar #125: satıcının 3 iş günü yanıtlamadığı "ulaşmadı" bildirimi Sepotto'ya geçer.
 *   - Karar #92: yönetimin 5 iş günü içinde karara bağlamadığı anlaşmazlık alıcı lehine kapanır.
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

  /**
   * Testler `now` vererek zamanı ileri alır. Aşağıdaki sorgular ön süzgeçtir (en az o kadar takvim günü geçmiş olanlar); kesin kural (iş günü,
   * Türkiye günü) kilitten sonra `applyDueTransition`dadır.
   */
  async sweep(now = new Date()): Promise<SweepResult> {
    const ago = (days: number) => ({ lte: new Date(now.getTime() - days * DAY) });
    const done: SweepResult = { delivered: 0, approved: 0, lapsed: 0, returned: 0, cancelled: 0, escalated: 0, refunded: 0, warned: 0 };
    // Açık anlaşmazlığı olan paket yalnız son taramada ele alınır
    const quiet = { disputes: { none: { resolvedAt: null } } } satisfies Prisma.OrderPackageWhereInput;
    const scans: [keyof SweepResult, Prisma.OrderPackageWhereInput, Prisma.OrderPackageOrderByWithRelationInput][] = [
      ['delivered', { status: 'SHIPPED', shippedAt: ago(AUTO_DELIVER_DAYS) }, { shippedAt: 'asc' }],
      ['cancelled', { status: { in: ['PLACED', 'PREPARING'] }, shipBy: ago(3) }, { shipBy: 'asc' }],
      ['approved', { status: 'RETURN_REQUESTED', returns: { some: { status: 'REQUESTED', requestedAt: ago(3) } } }, { createdAt: 'asc' }],
      ['lapsed', { status: 'RETURN_APPROVED', returns: { some: { status: 'APPROVED', approvedAt: ago(RETURN_SHIP_DAYS) } } }, { createdAt: 'asc' }],
      [
        'returned',
        { status: 'RETURN_SHIPPED', returns: { some: { status: 'SHIPPED', shippedAt: ago(AUTO_RETURN_REFUND_DAYS) } }, ...quiet },
        { createdAt: 'asc' },
      ],
      ['escalated', { status: 'NOT_DELIVERED', issues: { some: { resolvedAt: null, openedAt: ago(3) } }, ...quiet }, { createdAt: 'asc' }],
      ['refunded', { disputes: { some: { resolvedAt: null, openedAt: ago(5) } } }, { createdAt: 'asc' }],
    ];
    for (const [key, where, orderBy] of scans) {
      const due = await this.prisma.orderPackage.findMany({ where, select: { id: true }, orderBy, take: BATCH });
      for (const { id } of due) {
        const moved = await this.each(id, async (tx) => {
          const p = await lockPackage(tx, id);
          return !!p && (await applyDueTransition(tx, p, now)) !== null;
        });
        if (moved) done[key]++;
      }
    }
    done.warned = await this.warnSellers(now);
    return done;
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
