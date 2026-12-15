import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AUTO_DELIVER_DAYS, autoDeliverAt, autoReturnApproveDay, dayAfter, istanbulDay } from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { errorText } from '../common/background-jobs.js';
import { lockPackage, transition } from './package-workflow.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Bir taramada en çok bu kadar paket (kalanlar bir sonrakinde) */
const BATCH = 200;

/**
 * Karar #86 · kendiliğinden geçişler:
 *   - Kargoya verilip `AUTO_DELIVER_DAYS` gün içinde "Teslim aldım" denmeyen paket Teslim edildi olur (teslim anı = kargo + 14 gün).
 *   - Satıcının 3 iş günü içinde yanıtlamadığı iade isteği onaylanır (stok geri gelir).
 * Kuyruk / ayrı süreç YOK (kapsam dışı): sunucu içinde 10 dakikada bir, ayrıca Siparişlerim / Satışlarım okunmadan önce (en çok
 * dakikada bir) tarar. Her paket kendi işleminde, kilitlenip durumu yeniden okunarak geçer: aynı anda gelen alıcı / satıcı
 * işlemiyle çakışırsa yalnız biri olur.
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
    const run = this.sweep()
      .then(() => undefined)
      .catch((e: unknown) => this.logger.error(`Kendiliğinden geçiş taraması başarısız: ${errorText(e)}`))
      .finally(() => {
        this.running = null;
      });
    this.running = run;
    return run;
  }

  /** Testler `now` vererek zamanı ileri alır */
  async sweep(now = new Date()): Promise<{ delivered: number; returned: number }> {
    let delivered = 0;
    let returned = 0;

    const shipped = await this.prisma.orderPackage.findMany({
      where: { status: 'SHIPPED', shippedAt: { lte: new Date(now.getTime() - AUTO_DELIVER_DAYS * DAY) } },
      select: { id: true },
      orderBy: { shippedAt: 'asc' },
      take: BATCH,
    });
    for (const { id } of shipped) {
      const done = await this.prisma.$transaction(async (tx) => {
        const p = await lockPackage(tx, id);
        if (!p || p.status !== 'SHIPPED' || !p.shippedAt || autoDeliverAt(p.shippedAt) > now) return false;
        const at = autoDeliverAt(p.shippedAt);
        await transition(tx, p, { action: 'DELIVER', actor: 'SYSTEM', actorId: null, at, data: { deliveredAt: at } });
        return true;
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
    const today = istanbulDay(now);
    for (const { id } of requested) {
      const done = await this.prisma.$transaction(async (tx) => {
        const p = await lockPackage(tx, id);
        if (!p || p.status !== 'RETURN_REQUESTED' || !p.returnRequestedAt) return false;
        if (!dayAfter(today, autoReturnApproveDay(p.returnRequestedAt))) return false;
        await transition(tx, p, { action: 'APPROVE_RETURN', actor: 'SYSTEM', actorId: null, at: now, data: { returnedAt: now } });
        return true;
      });
      if (done) returned++;
    }
    return { delivered, returned };
  }
}
