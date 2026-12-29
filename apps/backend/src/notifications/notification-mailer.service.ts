import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { NotificationType } from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { errorText, trackWork } from '../common/background-jobs.js';
import { Mailer } from '../mail/mailer.js';
import { webUrl } from '../account/account-mail.js';

const MINUTE = 60_000;
/** Bir turda en çok bu kadar e-posta (kalanı bir sonrakinde) */
const BATCH = 100;
/** Bundan eski, gitmemiş e-posta gönderilmez (sunucu uzun süre kapalı kaldıysa eski haber yağmasın) */
const MAX_AGE_MS = 48 * 60 * MINUTE;
/** Gönderilemeyen e-posta, olaydan bu kadar dakika sonra yeniden denenir (2.–5. deneme); beşincisi de olmazsa bırakılır */
const RETRY_AFTER_MINUTES = [5, 30, 120, 720];
const MAX_ATTEMPTS = RETRY_AFTER_MINUTES.length + 1;

/** E-postanın konusu ve gideceği sayfa. Özel içerik (mesaj metni, gerekçe) yok; yalnız ilan / ürün adı. */
const MAIL: Record<NotificationType, { subject: (count: number) => string; path: string }> = {
  NEW_MESSAGE: { subject: () => 'Yeni mesajınız var', path: '/mesajlar' },
  LISTING_APPROVED: { subject: () => 'İlanınız yayında', path: '/ilanlarim' },
  LISTING_REJECTED: { subject: () => 'İlanınız için düzeltme istendi', path: '/ilanlarim' },
  LISTING_REMOVED: { subject: () => 'İlanınız yayından kaldırıldı', path: '/ilanlarim' },
  PRICE_DROPPED: { subject: () => 'Favorinizdeki ürünün fiyatı düştü', path: '/favorilerim' },
  QUESTION_RECEIVED: { subject: () => 'İlanınıza soru geldi', path: '/bildirimler' },
  QUESTION_ANSWERED: { subject: () => 'Sorunuz cevaplandı', path: '/bildirimler' },
  ORDER_RECEIVED: { subject: () => 'Yeni sipariş aldınız', path: '/satislarim' },
  ORDER_CANCELLED_BY_BUYER: { subject: () => 'Alıcı siparişi iptal etti', path: '/satislarim' },
  RETURN_REQUESTED: { subject: () => 'İade talebi geldi', path: '/satislarim' },
  ORDER_SHIPPED: { subject: () => 'Siparişiniz kargoda', path: '/siparislerim' },
  ORDER_CANCELLED_BY_SELLER: { subject: () => 'Satıcı siparişinizi iptal etti', path: '/siparislerim' },
  RETURN_APPROVED: { subject: () => 'İadeniz onaylandı', path: '/siparislerim' },
  RETURN_REJECTED: { subject: () => 'İade talebiniz reddedildi', path: '/siparislerim' },
  REVIEW_RECEIVED: { subject: () => 'Ürününüze değerlendirme yapıldı', path: '/bildirimler' },
  REVIEW_REPLIED: { subject: () => 'Satıcı değerlendirmenizi yanıtladı', path: '/bildirimler' },
  REVIEW_REMOVED: { subject: () => 'Değerlendirmeniz yayından kaldırıldı', path: '/bildirimler' },
  REPORT_RESOLVED: { subject: () => 'Şikâyetiniz incelendi', path: '/bildirimler' },
  ORDER_CANCELLED_BY_SEPOTTO: { subject: () => 'Siparişiniz iptal edildi, ödemeniz iade edildi', path: '/siparislerim' },
  SALE_CANCELLED_BY_SEPOTTO: { subject: () => 'Bir satışınız iptal edildi', path: '/satislarim' },
  ORDER_MARKED_DELIVERED: { subject: () => 'Siparişiniz teslim edildi sayıldı', path: '/siparislerim' },
  DISPUTE_OPENED: { subject: () => 'Alıcı iade reddinize itiraz etti', path: '/satislarim' },
  DISPUTE_DECIDED: { subject: () => 'Sepotto kararını verdi', path: '/siparislerim' },
  SALE_DISPUTE_DECIDED: { subject: () => 'Sepotto kararını verdi', path: '/satislarim' },
  SALE_CANCEL_WARNING: { subject: () => 'Kargoya vermezseniz siparişiniz yarın iptal edilecek', path: '/satislarim' },
  RETURN_WITHDRAWN: { subject: () => 'İade isteği kapandı, ürün alıcıda kaldı', path: '/satislarim' },
  RETURN_LAPSED: { subject: () => 'İadenizin gönderim süresi doldu', path: '/siparislerim' },
  RETURN_SENT_BACK: { subject: () => 'İade edilen ürün kargoya verildi', path: '/satislarim' },
  RETURN_PROBLEM: { subject: () => 'Satıcı iade ettiğiniz üründe sorun bildirdi', path: '/siparislerim' },
  RETURN_REFUNDED: { subject: () => 'İade tutarınız ödendi', path: '/siparislerim' },
  SALE_RETURN_APPROVED: { subject: () => 'İade kendiliğinden onaylandı', path: '/satislarim' },
  SALE_RETURN_REFUNDED: { subject: () => 'İade tutarı alıcıya ödendi', path: '/satislarim' },
  PACKAGE_MISSING: { subject: () => 'Alıcı paketin ulaşmadığını bildirdi', path: '/satislarim' },
  PACKAGE_RESENT: { subject: () => 'Siparişiniz yeniden gönderildi', path: '/siparislerim' },
  PACKAGE_ARRIVED: { subject: () => 'Alıcı paketi teslim aldı', path: '/satislarim' },
  PACKAGE_REFUNDED: { subject: () => 'Ulaşmayan siparişinizin tutarı iade edildi', path: '/siparislerim' },
  PACKAGE_ESCALATED: { subject: () => 'Ulaşmayan paketinizi Sepotto inceliyor', path: '/siparislerim' },
};

interface DueRow {
  id: string;
  attempts: number;
  type: NotificationType;
  subject: string;
  email: string;
  firstName: string;
  status: string;
}

/**
 * Karar #91 · Bildirim e-postaları. Bildirim satırı olayın işleminde "e-postası gidecek" diye yazılır (tercih o anki hâliyle); bu iş
 * dakikada bir işlenmiş (commit edilmiş) satırları alır, önce "gitti" diye işaretler (iki tur aynısını göndermesin), sonra gönderir.
 * Gönderilemezse işaret geri alınır ve artan aralıklarla yeniden denenir (karar #96). Sunucu tam gönderim anında ÇÖKERSE e-posta
 * yeniden gönderilmez (düzgün kapanışta kalanlar kuyruğa döner): bildirim sitede durur, aynı e-posta iki kez gitmez. Kuyruk yok
 * (sipariş taramasındaki gibi sunucu içinde zamanlayıcı). Etkin olmayan hesaba gitmez; bu arada sitede okunan bildirimin e-postası da
 * gitmez. Yalnız e-postayla istenen fiyat düşüşü sitede hiç okunamaz: gönderilince okundu sayılır ki sonraki düşüş yeni e-posta olsun
 * (mesajda konuşma açılınca okunur).
 */
@Injectable()
export class NotificationMailer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('NotificationMail');
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<number> | null = null;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sendDue().catch((e: unknown) => this.logger.error(`Bildirim e-postaları gönderilemedi: ${errorText(e)}`)), MINUTE);
    this.timer.unref();
  }

  /** Kapanış: süren turda sıradaki e-posta tamamlanır, kalanlar kuyruğa geri döner (hiç denenmemiş gibi) */
  onModuleDestroy(): void {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
  }

  /** Gidecek e-postaları gönderir; gönderilen sayısını döner. Aynı anda iki tur çalışmaz. Testler `now` verir. */
  sendDue(now = new Date()): Promise<number> {
    this.running ??= trackWork(this.run(now)).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(now: Date): Promise<number> {
    const [r1, r2, r3, r4] = RETRY_AFTER_MINUTES.map((minutes) => new Date(now.getTime() - minutes * MINUTE));
    const rows = await this.prisma.$queryRaw<DueRow[]>`
      UPDATE "Notification" n SET "emailedAt" = ${now}, "emailAttempts" = n."emailAttempts" + 1,
        "readAt" = CASE WHEN n."silent" AND n."type" = 'PRICE_DROPPED' THEN ${now} ELSE n."readAt" END
      FROM "User" u
      WHERE u."id" = n."userId" AND n."id" IN (
        SELECT "id" FROM "Notification"
        WHERE "emailPending" AND "emailedAt" IS NULL AND "readAt" IS NULL AND "createdAt" > ${new Date(now.getTime() - MAX_AGE_MS)}
          AND CASE "emailAttempts" WHEN 0 THEN TRUE WHEN 1 THEN "createdAt" <= ${r1} WHEN 2 THEN "createdAt" <= ${r2}
            WHEN 3 THEN "createdAt" <= ${r3} WHEN 4 THEN "createdAt" <= ${r4} ELSE FALSE END
        ORDER BY "createdAt" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
      RETURNING n."id", n."emailAttempts" AS attempts, n."type"::text AS type, n."subject", u."email", u."firstName", u."status"::text AS status`;
    let sent = 0;
    for (const r of rows) {
      if (this.stopping) {
        await this.notSent(r, true, true);
        continue;
      }
      if (r.status !== 'ACTIVE') {
        await this.notSent(r, false);
        continue;
      }
      const m = MAIL[r.type];
      try {
        await this.mailer.send({
          to: r.email,
          subject: m.subject(1),
          text: [
            `Merhaba ${r.firstName},`,
            '',
            `${m.subject(1)}: "${r.subject}"`,
            webUrl(m.path),
            '',
            'Bu e-postaları Hesabım › Bildirimler’den kapatabilirsiniz:',
            webUrl('/hesabim/bildirimler'),
            '',
            'Sepotto',
          ].join('\n'),
        });
        sent++;
      } catch (e) {
        this.logger.error(`Bildirim e-postası gönderilemedi (${r.attempts}. deneme): ${errorText(e)}`);
        await this.notSent(r, r.attempts < MAX_ATTEMPTS);
      }
    }
    return sent;
  }

  /**
   * E-posta gitmedi: "gitti" işareti geri alınır; `retry` yoksa bir daha denenmez. Gönderilirken okundu sayılan fiyat düşüşü yeniden
   * okunmamış olur (arada yeni düşüş geldiyse onun satırı geçerlidir). `untried`: hiç denenmedi, deneme hakkından düşmez.
   */
  private async notSent(r: DueRow, retry: boolean, untried = false): Promise<void> {
    try {
      await this.prisma.$executeRaw`
        UPDATE "Notification" n SET "emailedAt" = NULL, "emailPending" = n."emailPending" AND ${retry},
          "emailAttempts" = n."emailAttempts" - ${untried ? 1 : 0},
          "readAt" = CASE WHEN n."silent" AND n."type" = 'PRICE_DROPPED' AND NOT EXISTS (
            SELECT 1 FROM "Notification" o WHERE o."userId" = n."userId" AND o."type" = n."type" AND o."targetId" = n."targetId"
              AND o."readAt" IS NULL AND o."id" <> n."id") THEN NULL ELSE n."readAt" END
        WHERE n."id" = ${r.id}::uuid`;
    } catch (e) {
      this.logger.error(`Bildirim e-postasının durumu yazılamadı: ${errorText(e)}`);
    }
  }
}
